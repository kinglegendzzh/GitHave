import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/agentToolchains/ToolchainJournal.js')
const { createToolchainJournal } = await import(pathToFileURL(implementationPath).href)

function record(overrides = {}) {
  return {
    journalSchemaVersion: 1,
    attemptId: 'attempt-1',
    toolId: 'codex',
    platformId: 'darwin-arm64',
    channelId: 'stable',
    version: '1.2.3',
    registryDigest: 'a'.repeat(64),
    artifactDigest: 'b'.repeat(64),
    manifestDigest: null,
    state: 'downloaded',
    previousVersion: null,
    failureCode: null,
    updatedAt: '2026-08-29T00:00:00.000Z',
    ...overrides
  }
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-tool-journal-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return {
    root,
    journal: createToolchainJournal({
      journalRoot: root,
      allowedToolIds: ['codex', 'claude']
    })
  }
}

test('persists each attempt with temp-write, fsync, atomic rename and no symlink pointer', (t) => {
  const value = fixture(t)
  assert.deepEqual(value.journal.write(record()), record())
  assert.deepEqual(value.journal.read('codex'), record())
  const journalPath = value.journal.journalPath('codex')
  assert.equal(fs.lstatSync(journalPath).isSymbolicLink(), false)
  assert.equal(fs.existsSync(`${journalPath}.tmp`), false)
})

test('returns deterministic recovery plans for partial, failed and promoted attempts', (t) => {
  const value = fixture(t)
  assert.deepEqual(value.journal.recoveryPlan('codex'), { action: 'none', state: 'absent' })
  value.journal.write(record({ state: 'staged', manifestDigest: 'c'.repeat(64) }))
  assert.deepEqual(value.journal.recoveryPlan('codex'), {
    action: 'resume_or_cleanup',
    attemptId: 'attempt-1',
    state: 'recovery_required',
    lastState: 'staged'
  })
  value.journal.write(
    record({ state: 'failed', manifestDigest: 'c'.repeat(64), failureCode: 'probe_failed' })
  )
  assert.deepEqual(value.journal.recoveryPlan('codex'), {
    action: 'cleanup_failed_attempt',
    attemptId: 'attempt-1',
    state: 'failed',
    failureCode: 'probe_failed'
  })
  value.journal.write(
    record({ state: 'promoted', manifestDigest: 'c'.repeat(64), previousVersion: '1.0.0' })
  )
  assert.deepEqual(value.journal.recoveryPlan('codex'), {
    action: 'none',
    attemptId: 'attempt-1',
    state: 'promoted'
  })
})

test('rejects corrupt, symlinked, state-inconsistent and unknown records', (t) => {
  const value = fixture(t)
  const invalid = [
    record({ extra: true }),
    record({ toolId: 'unknown' }),
    record({ state: 'staged', manifestDigest: null }),
    record({ state: 'downloaded', manifestDigest: 'c'.repeat(64) }),
    record({ state: 'failed', failureCode: null }),
    record({ version: 'latest' })
  ]
  for (const candidate of invalid) {
    assert.throws(
      () => value.journal.write(candidate),
      (error) => error?.code === 'TOOLCHAIN_JOURNAL_INVALID'
    )
  }
  const journalPath = value.journal.journalPath('codex')
  fs.writeFileSync(journalPath, '{bad json')
  assert.throws(
    () => value.journal.read('codex'),
    (error) => error?.code === 'TOOLCHAIN_JOURNAL_CORRUPT'
  )
  fs.rmSync(journalPath)
  fs.symlinkSync('/dev/null', journalPath)
  assert.throws(
    () => value.journal.read('codex'),
    (error) => error?.code === 'TOOLCHAIN_JOURNAL_CORRUPT'
  )
})
