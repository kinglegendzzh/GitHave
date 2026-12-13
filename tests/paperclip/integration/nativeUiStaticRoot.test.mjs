import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PaperclipManager } from '../../../src/main/paperclip/PaperclipManager.js'
import { createPackagedRuntimeAuthority } from '../../../src/main/paperclip/PackagedRuntimeComposition.js'
import { createPackagedRuntimeManagerDriver } from '../../../src/main/paperclip/PackagedRuntimeManagerDriver.js'
import {
  createDarwinRuntimeInspector,
  reverifyPackagedRuntimeReceipt
} from '../../../src/main/paperclip/runtimeManifest.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8'))
}

function createInspector() {
  return createDarwinRuntimeInspector(({ command, args }) => {
    const child = spawnSync(command, args, {
      cwd: runtimeRoot,
      encoding: 'utf8',
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      maxBuffer: 64 * 1024 * 1024,
      shell: false
    })
    if (child.error !== undefined || child.status !== 0) {
      throw new Error('Paperclip executable identity inspection failed')
    }
    return Object.freeze({ stdout: child.stdout ?? '', stderr: child.stderr ?? '' })
  }, process.arch)
}

function bindHeaders(driver) {
  let listener = null
  const managedSession = {
    webRequest: {
      onBeforeSendHeaders(_filter, nextListener) {
        listener = nextListener
      }
    }
  }
  const binding = driver.bindNativeUiSession(managedSession)
  return {
    binding,
    requestHeaders() {
      let result = null
      listener(
        { requestHeaders: { Accept: 'text/html' }, url: binding.startUrl },
        (value) => {
          result = value
        }
      )
      assert.equal(result?.cancel, undefined)
      return result.requestHeaders
    }
  }
}

test(
  'actual production supervisor serves the pristine Paperclip UI root',
  { skip: process.platform !== 'darwin', timeout: 180_000 },
  async () => {
    const temporaryBase = process.env.GITHAVE_PAPERCLIP_TEST_ROOT ?? os.tmpdir()
    fs.mkdirSync(temporaryBase, { recursive: true })
    const userDataRoot = fs.mkdtempSync(path.join(temporaryBase, 'githave-native-ui-root-'))
    const sourceLock = readJson('vendor/paperclip/source-locks/epoch-30.json')
    const catalog = readJson('config/paperclip-transport-operations.json')
    const authority = await createPackagedRuntimeAuthority({
      arch: process.arch,
      catalog,
      inspectExecutable: createInspector(),
      platform: process.platform,
      registry: readJson('config/paperclip-transport-schemas.json'),
      runtimeRoot,
      sourceLock,
      worldManifest: readJson('config/paperclip-world-capabilities.json')
    })
    const driver = createPackagedRuntimeManagerDriver({
      catalog,
      receipt: authority.managerReceipt,
      reverifyRuntime: async () =>
        reverifyPackagedRuntimeReceipt({ receipt: authority.managerReceipt, runtimeRoot }),
      runtimeManifest: authority.runtimeManifest,
      runtimeRoot,
      sourceLock,
      userDataRoot
    })
    const manager = PaperclipManager.create(authority.managerReceipt, driver)
    let binding = null

    try {
      assert.equal((await manager.ensureReady()).state, 'ready')
      const bound = bindHeaders(driver)
      binding = bound.binding
      const response = await fetch(binding.startUrl, { headers: bound.requestHeaders() })
      const body = await response.text()

      assert.equal(response.status, 200)
      assert.match(response.headers.get('content-type') ?? '', /^text\/html\b/u)
      assert.match(body, /<div id="root"><\/div>/u)
      assert.doesNotMatch(body, /Cannot GET/u)
    } finally {
      binding?.dispose()
      await manager.stop().catch(() => undefined)
      fs.rmSync(userDataRoot, { force: true, recursive: true })
    }
  }
)
