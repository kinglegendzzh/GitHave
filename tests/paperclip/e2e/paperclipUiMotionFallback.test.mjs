import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import test from 'node:test'

import { PAPERCLIP_MOTION_FALLBACK_CSS } from '../../../src/main/paperclip/PaperclipUiMotionFallback.js'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const RESULT_PREFIX = 'GITHAVE_PAPERCLIP_MOTION_E2E:'

function mainFixtureSource() {
  return `
const { app, BrowserWindow } = require('electron')
const RESULT_PREFIX = ${JSON.stringify(RESULT_PREFIX)}
const motionCss = ${JSON.stringify(PAPERCLIP_MOTION_FALLBACK_CSS)}

async function main() {
  await app.whenReady()
  const browserWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  const html = \`<!doctype html><html><head><style>\${motionCss}</style></head><body>
    <div id="enter" class="animate-in fade-in-0 zoom-in-95"></div>
    <div id="exit" class="data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95" data-state="closed"></div>
    <div id="side" class="data-[state=open]:animate-in data-[side=bottom]:slide-in-from-top-2" data-state="open" data-side="bottom"></div>
    <div id="collapsible" data-slot="collapsible-content" data-state="open"></div>
    <div id="safe" class="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2"></div>
  </body></html>\`
  await browserWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  const result = await browserWindow.webContents.executeJavaScript(\`(() => {
    const read = (id) => {
      const computed = getComputedStyle(document.getElementById(id))
      return {
        animationDuration: computed.animationDuration,
        animationName: computed.animationName
      }
    }
    return {
      collapsible: read('collapsible'),
      enter: read('enter'),
      exit: read('exit'),
      motionReduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      safe: read('safe'),
      side: read('side')
    }
  })()\`)
  browserWindow.destroy()
  return result
}

main().then(
  (result) => {
    process.stdout.write(RESULT_PREFIX + JSON.stringify({ ok: true, result }) + '\\n')
    app.quit()
  },
  (error) => {
    process.stdout.write(RESULT_PREFIX + JSON.stringify({ ok: false, message: error && error.message }) + '\\n')
    process.stderr.write(error && error.stack ? error.stack + '\\n' : String(error) + '\\n')
    process.exit(1)
  }
)
`
}

async function runElectron(mainPath) {
  if (process.platform === 'darwin' && process.env.CODEX_SANDBOX === 'seatbelt') {
    const error = new Error(
      'Electron motion E2E cannot launch from the Codex macOS seatbelt sandbox'
    )
    error.code = 'ELECTRON_E2E_REQUIRES_UNSANDBOXED_MACOS'
    throw error
  }
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  return await new Promise((resolve, reject) => {
    const child = spawn(electronPath, [mainPath], {
      cwd: path.dirname(mainPath),
      env: environment,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    const timeout = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`Electron motion E2E exceeded 20 seconds\n${stdout}\n${stderr}`))
    }, 20_000)
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timeout)
      resolve({ code, signal, stderr, stdout })
    })
  })
}

test('computes native Paperclip component motion in Chromium', { timeout: 30_000 }, async () => {
  const temporaryRoot = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), 'githave-paperclip-motion-e2e-')
  )
  try {
    const mainPath = path.join(temporaryRoot, 'main.cjs')
    await fs.promises.writeFile(mainPath, mainFixtureSource())
    const execution = await runElectron(mainPath)
    const resultLine = execution.stdout
      .split(/\r?\n/u)
      .find((line) => line.startsWith(RESULT_PREFIX))
    assert.equal(
      execution.code,
      0,
      `Electron exited ${execution.code}/${execution.signal}\n${execution.stdout}\n${execution.stderr}`
    )
    assert.ok(resultLine, `missing result line\n${execution.stdout}\n${execution.stderr}`)
    const payload = JSON.parse(resultLine.slice(RESULT_PREFIX.length))
    assert.equal(payload.ok, true, payload.message)
    assert.equal(payload.result.motionReduced, false)
    assert.deepEqual(payload.result.enter, {
      animationDuration: '0.16s',
      animationName: 'githave-paperclip-enter'
    })
    assert.deepEqual(payload.result.exit, {
      animationDuration: '0.11s',
      animationName: 'githave-paperclip-exit'
    })
    assert.equal(payload.result.side.animationName, 'githave-paperclip-enter')
    assert.equal(payload.result.safe.animationName, 'githave-paperclip-enter')
    assert.equal(payload.result.collapsible.animationName, 'githave-paperclip-collapsible-open')
  } finally {
    await fs.promises.rm(temporaryRoot, { force: true, recursive: true })
  }
})
