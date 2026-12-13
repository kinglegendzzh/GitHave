import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('macOS release build requires official hardened signing and notarization', async () => {
  const builder = await readFile(path.join(root, 'electron-builder.yml'), 'utf8')

  assert.doesNotMatch(builder, /^afterPack:/m)
  assert.doesNotMatch(builder, /^\s*identity:\s*['"]?-['"]?\s*$/m)
  assert.match(builder, /^\s*hardenedRuntime:\s*true\s*$/m)
  assert.match(builder, /^\s*notarize:\s*true\s*$/m)
  assert.match(builder, /^\s*entitlementsInherit:\s*build\/entitlements\.mac\.plist\s*$/m)
})
