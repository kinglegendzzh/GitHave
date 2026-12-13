import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/UpgradeJournal.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-02 must provide src/main/paperclip/UpgradeJournal.js'
)

const { createUpgradeJournal } = await import(pathToFileURL(implementationPath).href)
const digest = (character) => character.repeat(64)

function identity(overrides = {}) {
  return {
    device: '16777231',
    fileId: null,
    inode: '9283746',
    mtimeMs: 1_786_944_000_000,
    platform: 'darwin',
    size: 4096,
    ...overrides
  }
}

function record(overrides = {}) {
  return {
    arch: 'x64',
    artifactDigest: digest('a'),
    attemptId: 'attempt-1',
    backupDigest: digest('c'),
    fromManifestDigest: digest('d'),
    fromSchemaVersion: 1,
    fromVersion: '1.0.0',
    installerAdapterId: 'darwin-installer-v1',
    journalSchemaVersion: 2,
    manifestDigest: digest('b'),
    migrationState: 'not_started',
    platform: 'darwin',
    stagedFileIdentity: identity(),
    state: 'staged',
    toSchemaVersion: 2,
    toVersion: '2.0.0',
    updatedAt: '2026-08-17T08:00:00.000Z',
    userDataIdentity: digest('e'),
    writeFenceEpoch: 13,
    ...overrides
  }
}

function createRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-upgrade-journal-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

function recordingFs(events) {
  const descriptors = new Map()
  return {
    closeSync(fd) {
      events.push(`close:${descriptors.get(fd)}`)
      descriptors.delete(fd)
      return fs.closeSync(fd)
    },
    existsSync: fs.existsSync,
    fsyncSync(fd) {
      events.push(`fsync:${descriptors.get(fd)}`)
      return fs.fsyncSync(fd)
    },
    lstatSync: fs.lstatSync,
    openSync(target, flags, mode) {
      const kind = flags === 'r' ? 'dir' : 'file'
      const fd = fs.openSync(target, flags, mode)
      descriptors.set(fd, kind)
      events.push(`open:${kind}`)
      return fd
    },
    readFileSync: fs.readFileSync,
    renameSync(from, to) {
      events.push('rename')
      return fs.renameSync(from, to)
    },
    rmSync: fs.rmSync,
    writeFileSync(fd, bytes) {
      events.push(`write:${descriptors.get(fd)}`)
      return fs.writeFileSync(fd, bytes)
    }
  }
}

test('persists a closed journal with temp write, file fsync, rename, then directory fsync', (t) => {
  const root = createRoot(t)
  const journalPath = path.join(root, 'upgrade-journal.json')
  const events = []
  const journal = createUpgradeJournal({
    fsImpl: recordingFs(events),
    journalPath
  })
  const expected = record()
  assert.deepEqual(journal.write(expected), expected)
  assert.deepEqual(journal.read(), expected)
  const durableEvents = events.filter((event) =>
    /^(?:write:file|fsync:file|rename|fsync:dir)$/u.test(event)
  )
  assert.deepEqual(durableEvents, ['write:file', 'fsync:file', 'rename', 'fsync:dir'])
  assert.equal(fs.existsSync(`${journalPath}.tmp`), false)
})

test('enforces state, attempt, version, schema, digest, and staged file identity closure', (t) => {
  const root = createRoot(t)
  const journal = createUpgradeJournal({ journalPath: path.join(root, 'journal.json') })
  const invalidRecords = [
    record({ extra: true }),
    record({ state: 'downloaded' }),
    record({ attemptId: '' }),
    record({ fromVersion: 'latest' }),
    record({ toVersion: '2.x' }),
    record({ fromSchemaVersion: 0 }),
    record({ manifestDigest: 'short' }),
    record({ artifactDigest: digest('g') }),
    record({ stagedFileIdentity: { ...identity(), path: '/private/staged' } }),
    record({ stagedFileIdentity: identity({ inode: null, fileId: null }) })
  ]
  for (const candidate of invalidRecords) {
    assert.throws(
      () => journal.write(candidate),
      (error) => error?.code === 'UPGRADE_JOURNAL_INVALID'
    )
  }
})

test('rejects corrupt, symlinked, and schema-drifted journals', (t) => {
  const root = createRoot(t)
  const journalPath = path.join(root, 'journal.json')
  const journal = createUpgradeJournal({ journalPath })
  fs.writeFileSync(journalPath, '{not-json')
  assert.throws(
    () => journal.read(),
    (error) => error?.code === 'UPGRADE_JOURNAL_CORRUPT'
  )
  fs.writeFileSync(journalPath, JSON.stringify({ ...record(), journalSchemaVersion: 1 }))
  assert.throws(
    () => journal.read(),
    (error) => error?.code === 'UPGRADE_JOURNAL_CORRUPT'
  )
  fs.rmSync(journalPath)
  fs.symlinkSync(path.join(root, 'missing-target'), journalPath)
  assert.throws(
    () => journal.read(),
    (error) => error?.code === 'UPGRADE_JOURNAL_CORRUPT'
  )
})

test('detects same-version artifact and staged identity replacement', (t) => {
  const root = createRoot(t)
  const journal = createUpgradeJournal({ journalPath: path.join(root, 'journal.json') })
  journal.write(record({ fromVersion: '2.0.0', toVersion: '2.0.0' }))
  assert.deepEqual(
    journal.assertContinuationIdentity({
      arch: 'x64',
      artifactDigest: digest('a'),
      attemptId: 'attempt-1',
      backupDigest: digest('c'),
      fromManifestDigest: digest('d'),
      installerAdapterId: 'darwin-installer-v1',
      manifestDigest: digest('b'),
      platform: 'darwin',
      stagedFileIdentity: identity(),
      toSchemaVersion: 2,
      toVersion: '2.0.0',
      userDataIdentity: digest('e'),
      writeFenceEpoch: 13
    }),
    journal.read()
  )
  for (const mismatch of [
    { artifactDigest: digest('c') },
    { manifestDigest: digest('d') },
    { stagedFileIdentity: identity({ inode: '9283747' }) }
  ]) {
    assert.throws(
      () =>
        journal.assertContinuationIdentity({
          arch: 'x64',
          artifactDigest: digest('a'),
          attemptId: 'attempt-1',
          backupDigest: digest('c'),
          fromManifestDigest: digest('d'),
          installerAdapterId: 'darwin-installer-v1',
          manifestDigest: digest('b'),
          platform: 'darwin',
          stagedFileIdentity: identity(),
          toSchemaVersion: 2,
          toVersion: '2.0.0',
          userDataIdentity: digest('e'),
          writeFenceEpoch: 13,
          ...mismatch
        }),
      (error) => error?.code === 'UPGRADE_JOURNAL_IDENTITY_MISMATCH'
    )
  }
})

test('returns a fail-closed recovery plan for migration crashes', (t) => {
  const root = createRoot(t)
  const journal = createUpgradeJournal({ journalPath: path.join(root, 'journal.json') })
  journal.write(
    record({
      migrationState: 'started',
      state: 'migration_started'
    })
  )
  assert.deepEqual(journal.recoveryPlan(), {
    action: 'resume_or_rollback_migration',
    attemptId: 'attempt-1',
    fromSchemaVersion: 1,
    state: 'recovery_required',
    toSchemaVersion: 2
  })
  journal.write(
    record({
      migrationState: 'completed',
      state: 'ready'
    })
  )
  assert.deepEqual(journal.recoveryPlan(), {
    action: 'none',
    attemptId: 'attempt-1',
    state: 'ready'
  })
})
