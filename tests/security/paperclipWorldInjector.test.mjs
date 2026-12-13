import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { PaperclipWorldInjector } = require('../../src/main/security/PaperclipWorldInjector.js')
const manifest = require('../../config/paperclip-world-capabilities.json')

const IIFE_BYTES = Buffer.from(
  "(function(){if(!window.paperclipHost||window.electron||typeof require!=='undefined'||typeof process!=='undefined'){throw new Error('isolated-world-contract')}window.__paperclipFixtureMounted=true})()",
  'utf8'
)

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function hasCode(code) {
  return (error) => error?.code === code
}

async function fixture(t, options = {}) {
  const resourceRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'githave-injector-'))
  t.after(async () => {
    await fs.promises.rm(resourceRoot, { recursive: true, force: true })
  })
  const bundleDirectory = path.join(resourceRoot, 'paperclip')
  await fs.promises.mkdir(bundleDirectory)
  const bundlePath = path.join(bundleDirectory, 'core.iife.js')
  await fs.promises.writeFile(bundlePath, options.bytes || IIFE_BYTES)
  const sha256 = digest(options.bytes || IIFE_BYTES)
  const calls = []
  const browserWindow = {
    webContents: {
      async executeJavaScriptInIsolatedWorld(...args) {
        calls.push({ method: 'isolated', args })
        if (options.executeError) throw options.executeError
        return [{ mounted: true, privateValue: '/Users/private/never-return' }]
      },
      async executeJavaScript(...args) {
        calls.push({ method: 'main-world', args })
        return undefined
      }
    }
  }
  return {
    artifact: {
      resourceRoot,
      relativeFile: 'paperclip/core.iife.js',
      sha256,
      sourceUrl: `githave-paperclip://core/${sha256}`
    },
    browserWindow,
    bundlePath,
    calls,
    resourceRoot,
    sha256
  }
}

test('hashes one read buffer and injects only that buffer into isolated world 1001', async (t) => {
  const target = await fixture(t)
  let readCount = 0
  let bytesRead
  const fsPromises = {
    ...fs.promises,
    async readFile(filePath) {
      readCount += 1
      const bytes = await fs.promises.readFile(filePath)
      bytesRead = bytes
      return bytes
    }
  }
  const injector = new PaperclipWorldInjector({ manifest, fsPromises })

  const result = await injector.inject({
    browserWindow: target.browserWindow,
    generation: 1,
    artifact: target.artifact
  })

  assert.equal(readCount, 1)
  assert.equal(target.calls.length, 1)
  assert.equal(target.calls[0].method, 'isolated')
  assert.equal(target.calls[0].args[0], 1001)
  assert.equal(target.calls[0].args.length, 2)
  assert.equal(target.calls[0].args[1].length, 1)
  assert.equal(target.calls[0].args[1][0].code, bytesRead.toString('utf8'))
  assert.equal(target.calls[0].args[1][0].url, `githave-paperclip://core/${target.sha256}`)
  assert.deepEqual(result, { generation: 1, sha256: target.sha256 })
  assert.doesNotMatch(JSON.stringify(result), /Users|resourceRoot|relativeFile|private|core\.iife\.js/i)
})

test('rejects digest mismatch without executing any JavaScript', async (t) => {
  const target = await fixture(t)
  const injector = new PaperclipWorldInjector({ manifest })
  await assert.rejects(
    injector.inject({
      browserWindow: target.browserWindow,
      generation: 1,
      artifact: { ...target.artifact, sha256: '0'.repeat(64) }
    }),
    hasCode('BUNDLE_INTEGRITY_FAILED')
  )
  assert.deepEqual(target.calls, [])
})

test('rejects root escape, absolute paths, symlinks, and non-regular files', async (t) => {
  const target = await fixture(t)
  const outsidePath = path.join(path.dirname(target.resourceRoot), `${path.basename(target.resourceRoot)}-outside.js`)
  await fs.promises.writeFile(outsidePath, IIFE_BYTES)
  t.after(async () => {
    await fs.promises.rm(outsidePath, { force: true })
  })
  const symlinkPath = path.join(target.resourceRoot, 'paperclip', 'linked.iife.js')
  await fs.promises.symlink(outsidePath, symlinkPath)
  const injector = new PaperclipWorldInjector({ manifest })

  for (const [index, relativeFile] of [
    '../outside.js',
    outsidePath,
    'paperclip/linked.iife.js',
    'paperclip'
  ].entries()) {
    await assert.rejects(
      injector.inject({
        browserWindow: target.browserWindow,
        generation: index + 1,
        artifact: { ...target.artifact, relativeFile }
      }),
      hasCode('BUNDLE_INTEGRITY_FAILED')
    )
  }
  assert.deepEqual(target.calls, [])
})

test('rejects non-IIFE manifest metadata and protocol mismatch', async (t) => {
  const target = await fixture(t)
  const badManifests = [
    { ...manifest, bundle: { ...manifest.bundle, kind: 'esm' } },
    { ...manifest, bundle: { ...manifest.bundle, runtimeScriptLoading: true } },
    { ...manifest, protocolVersion: 2 },
    { ...manifest, worldId: 0 }
  ]

  for (const badManifest of badManifests) {
    assert.throws(
      () => new PaperclipWorldInjector({ manifest: badManifest }),
      hasCode('BUNDLE_INTEGRITY_FAILED')
    )
  }
  assert.deepEqual(target.calls, [])
})

test('requires exact internal injection and artifact descriptors', async (t) => {
  const target = await fixture(t)
  const injector = new PaperclipWorldInjector({ manifest })

  await assert.rejects(
    injector.inject({
      browserWindow: target.browserWindow,
      generation: 1,
      artifact: { ...target.artifact, url: 'https://attacker.invalid' }
    }),
    hasCode('BUNDLE_INTEGRITY_FAILED')
  )
  await assert.rejects(
    injector.inject({
      browserWindow: target.browserWindow,
      webContentsId: 41,
      generation: 2,
      artifact: target.artifact
    }),
    hasCode('BUNDLE_INTEGRITY_FAILED')
  )
  assert.deepEqual(target.calls, [])
})

test('rejects duplicate generation without rereading or reinjecting', async (t) => {
  const target = await fixture(t)
  let readCount = 0
  const injector = new PaperclipWorldInjector({
    manifest,
    fsPromises: {
      ...fs.promises,
      async readFile(filePath) {
        readCount += 1
        return fs.promises.readFile(filePath)
      }
    }
  })
  const input = {
    browserWindow: target.browserWindow,
    generation: 7,
    artifact: target.artifact
  }

  await injector.inject(input)
  await assert.rejects(injector.inject(input), hasCode('BUNDLE_INTEGRITY_FAILED'))
  assert.equal(readCount, 1)
  assert.equal(target.calls.length, 1)
})

test('does not fall back, reread, or leak bytes and paths when isolated execution fails', async (t) => {
  const target = await fixture(t, {
    executeError: new Error(`execution failed at ${os.homedir()}/private/core.iife.js`)
  })
  let readCount = 0
  const injector = new PaperclipWorldInjector({
    manifest,
    fsPromises: {
      ...fs.promises,
      async readFile(filePath) {
        readCount += 1
        return fs.promises.readFile(filePath)
      }
    }
  })

  let caught
  try {
    await injector.inject({
      browserWindow: target.browserWindow,
      generation: 9,
      artifact: target.artifact
    })
  } catch (error) {
    caught = error
  }

  assert.equal(caught.code, 'BUNDLE_INTEGRITY_FAILED')
  assert.doesNotMatch(JSON.stringify({ code: caught.code, message: caught.message }), /Users|private|core\.iife|execution/i)
  assert.equal(readCount, 1)
  assert.deepEqual(target.calls.map((entry) => entry.method), ['isolated'])
})
