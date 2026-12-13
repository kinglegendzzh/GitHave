import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

test('startup preload exposes only state subscription and retry', async () => {
  const source = await fs.readFile('src/preload/startup.js', 'utf8')

  assert.match(source, /exposeInMainWorld\(\s*'githaveStartup'/)
  assert.match(source, /onStageChange/)
  assert.match(source, /retry/)
  assert.match(source, /githave-startup:state/)
  assert.match(source, /githave-startup:retry/)
  assert.doesNotMatch(source, /\b(?:fs|path|shell|webUtils|child_process)\b/)
  assert.doesNotMatch(source, /invoke:\s*\(channel/)
})
