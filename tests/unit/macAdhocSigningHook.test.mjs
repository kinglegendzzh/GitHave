import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('macOS release build ad-hoc signs and strictly verifies the complete app bundle', async () => {
  const [builder, hook] = await Promise.all([
    readFile(path.join(root, 'electron-builder.yml'), 'utf8'),
    readFile(path.join(root, 'scripts/adhoc-sign-mac.cjs'), 'utf8')
  ])

  assert.match(builder, /^afterPack:\s+scripts\/adhoc-sign-mac\.cjs$/m)
  assert.match(hook, /electronPlatformName !== 'darwin'/)
  assert.match(hook, /identity:\s*'-'/)
  assert.match(hook, /identityValidation:\s*false/)
  assert.match(hook, /preAutoEntitlements:\s*false/)
  assert.match(hook, /optionsForFile:/)
  assert.match(hook, /hardenedRuntime:\s*false/)
  assert.match(hook, /timestamp:\s*'none'/)
  assert.match(hook, /--verify/)
  assert.match(hook, /--deep/)
  assert.match(hook, /--strict/)
  assert.match(hook, /ELECTRON_RUN_AS_NODE/)
  assert.match(hook, /runtime-smoke-ok/)
})
