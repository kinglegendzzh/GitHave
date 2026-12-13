import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const electronE2ePath = path.join(repositoryRoot, 'tests/e2e/paperclipWorldIsolation.test.mjs')

test('fails before spawning Electron from the Codex macOS seatbelt sandbox', () => {
  const source = fs.readFileSync(electronE2ePath, 'utf8')
  const guard = "process.platform === 'darwin' && process.env.CODEX_SANDBOX === 'seatbelt'"
  const guardIndex = source.indexOf(guard)
  const spawnIndex = source.indexOf('spawn(electronPath')

  assert.notEqual(guardIndex, -1, 'Electron E2E must detect the Codex macOS seatbelt sandbox')
  assert.notEqual(spawnIndex, -1, 'Electron E2E spawn anchor must remain explicit')
  assert.ok(guardIndex < spawnIndex, 'sandbox guard must run before Electron is spawned')
  assert.match(source, /ELECTRON_E2E_REQUIRES_UNSANDBOXED_MACOS/)
})
