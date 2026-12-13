import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/ProcessOwnershipLedger.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-10A RED: ProcessOwnershipLedger.js must implement the adjacent GREEN'
)

const {
  createProcessOwnershipRecord,
  ledgerFileName,
  readProcessOwnershipLedger,
  recoverOwnedProcessTree,
  removeProcessOwnershipLedger,
  writeProcessOwnershipLedger
} = await import(pathToFileURL(implementationPath).href)

const digest = (character) => character.repeat(64)

function processIdentity(pid, startTime) {
  return { pid, startTime }
}

function recordFixture(overrides = {}) {
  return {
    schemaVersion: 1,
    attemptId: 'attempt-01hzzzzzzzzzzzzzzzzzzzzzzz',
    platform: 'darwin',
    installationIdentity: digest('a'),
    sessionId: 'session-01hyyyyyyyyyyyyyyyyyyyyyyyyy',
    generation: 7,
    launchNonceDigest: digest('b'),
    runtimeManifestDigest: digest('c'),
    userDataIdentity: { device: '16777231', inode: '9283746' },
    processTree: {
      kind: 'unix-process-group-v1',
      reaper: processIdentity(4101, '930001'),
      supervisor: processIdentity(4102, '930002'),
      server: processIdentity(4103, '930003'),
      postgres: processIdentity(4104, '930004'),
      sid: 4102,
      pgid: 4102
    },
    ...overrides
  }
}

function expectedBinding(record) {
  return {
    attemptId: record.attemptId,
    installationIdentity: record.installationIdentity,
    sessionId: record.sessionId,
    generation: record.generation,
    launchNonceDigest: record.launchNonceDigest,
    runtimeManifestDigest: record.runtimeManifestDigest,
    userDataIdentity: record.userDataIdentity
  }
}

test('accepts only the closed durable Unix ownership schema and no userData path', () => {
  const record = createProcessOwnershipRecord(recordFixture())
  assert.deepEqual(Object.keys(record), [
    'schemaVersion',
    'attemptId',
    'platform',
    'installationIdentity',
    'sessionId',
    'generation',
    'launchNonceDigest',
    'runtimeManifestDigest',
    'userDataIdentity',
    'processTree'
  ])
  assert.deepEqual(Object.keys(record.processTree), [
    'kind',
    'reaper',
    'supervisor',
    'server',
    'postgres',
    'sid',
    'pgid'
  ])
  assert.doesNotMatch(JSON.stringify(record), /\/Users\/|userDataPath|cwd|command/)

  for (const invalid of [
    recordFixture({ userDataPath: '/private/user-data' }),
    recordFixture({ userDataIdentity: { path: '/private/user-data' } }),
    recordFixture({ generation: 0 }),
    recordFixture({ launchNonceDigest: 'raw-nonce' }),
    recordFixture({
      processTree: { ...recordFixture().processTree, supervisor: processIdentity(4102, 'bad') }
    }),
    recordFixture({
      processTree: { ...recordFixture().processTree, pgid: 9999 }
    })
  ]) {
    assert.throws(
      () => createProcessOwnershipRecord(invalid),
      (error) => error?.code === 'PROCESS_OWNERSHIP_RECORD_INVALID'
    )
  }
})

test('writes temp→fsync(file)→rename→fsync(dir) and reads the exact bytes after restart', (t) => {
  const ledgerDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-ledger-'))
  t.after(() => fs.rmSync(ledgerDirectory, { force: true, recursive: true }))
  const record = createProcessOwnershipRecord(recordFixture())
  const operations = []

  const receipt = writeProcessOwnershipLedger({
    ledgerDirectory,
    record,
    observe(operation) {
      operations.push(operation)
    }
  })
  assert.deepEqual(operations, [
    'open-temp-exclusive',
    'write-file',
    'fsync-file',
    'close-file',
    'rename',
    'open-directory',
    'fsync-directory',
    'close-directory'
  ])
  assert.equal(receipt.status, 'durable')
  assert.equal(receipt.file, ledgerFileName(record.attemptId))
  assert.match(receipt.sha256, /^[a-f0-9]{64}$/)
  assert.doesNotMatch(JSON.stringify(receipt), new RegExp(ledgerDirectory))

  const restarted = readProcessOwnershipLedger({
    ledgerDirectory,
    attemptId: record.attemptId
  })
  assert.deepEqual(restarted, record)
  assert.equal(fs.readdirSync(ledgerDirectory).filter((entry) => entry.includes('.tmp')).length, 0)

  const removal = removeProcessOwnershipLedger({
    ledgerDirectory,
    attemptId: record.attemptId
  })
  assert.deepEqual(removal, { schemaVersion: 1, status: 'removed' })
  assert.deepEqual(fs.readdirSync(ledgerDirectory), [])
})

test('recovers only after every binding and kernel identity matches', async () => {
  const record = createProcessOwnershipRecord(recordFixture())
  const observed = new Map(
    ['reaper', 'supervisor', 'server', 'postgres'].map((role) => [role, record.processTree[role]])
  )
  const calls = []
  const result = await recoverOwnedProcessTree({
    record,
    expected: expectedBinding(record),
    async observeProcess(role) {
      calls.push(`observe:${role}`)
      return observed.get(role)
    },
    async stopAndWait(processTree) {
      calls.push(`stop:${processTree.pgid}`)
      return { confirmedExited: true }
    }
  })
  assert.deepEqual(result, {
    schemaVersion: 1,
    status: 'recovered',
    mode: 'read_write'
  })
  assert.deepEqual(calls, [
    'observe:reaper',
    'observe:supervisor',
    'observe:server',
    'observe:postgres',
    'stop:4102'
  ])
})

test('recovers an all-absent stale tree without signaling and blocks partially absent identity', async () => {
  const record = createProcessOwnershipRecord(recordFixture())
  const absentRoles = []
  const allAbsent = await recoverOwnedProcessTree({
    record,
    expected: expectedBinding(record),
    async observeProcess(role) {
      absentRoles.push(role)
      return null
    },
    async stopAndWait() {
      assert.fail('an already absent tree must not be signaled')
    }
  })
  assert.deepEqual(allAbsent, {
    schemaVersion: 1,
    status: 'recovered',
    mode: 'read_write'
  })
  assert.deepEqual(absentRoles, ['reaper', 'supervisor', 'server', 'postgres'])

  let stopCalls = 0
  const partiallyAbsent = await recoverOwnedProcessTree({
    record,
    expected: expectedBinding(record),
    async observeProcess(role) {
      return role === 'reaper' ? null : record.processTree[role]
    },
    async stopAndWait() {
      stopCalls += 1
      return { confirmedExited: true }
    }
  })
  assert.deepEqual(partiallyAbsent, {
    schemaVersion: 1,
    status: 'recovery_required',
    mode: 'read_only',
    reason: 'process_identity_mismatch'
  })
  assert.equal(stopCalls, 0)
})

test('PID reuse, late generation and damaged ledgers fail closed without killing', async (t) => {
  const record = createProcessOwnershipRecord(recordFixture())
  let stopCalls = 0
  const reused = await recoverOwnedProcessTree({
    record,
    expected: expectedBinding(record),
    async observeProcess(role) {
      const identity = record.processTree[role]
      return role === 'server' ? { ...identity, startTime: '999999' } : identity
    },
    async stopAndWait() {
      stopCalls += 1
      return { confirmedExited: true }
    }
  })
  assert.deepEqual(reused, {
    schemaVersion: 1,
    status: 'recovery_required',
    mode: 'read_only',
    reason: 'process_identity_mismatch'
  })
  assert.equal(stopCalls, 0)

  const late = await recoverOwnedProcessTree({
    record,
    expected: { ...expectedBinding(record), generation: record.generation + 1 },
    async observeProcess() {
      assert.fail('late records must fail before kernel observation')
    },
    async stopAndWait() {
      assert.fail('late records must never kill')
    }
  })
  assert.equal(late.status, 'recovery_required')
  assert.equal(late.reason, 'binding_mismatch')

  const ledgerDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-ledger-damaged-'))
  t.after(() => fs.rmSync(ledgerDirectory, { force: true, recursive: true }))
  fs.writeFileSync(path.join(ledgerDirectory, ledgerFileName(record.attemptId)), '{truncated')
  assert.throws(
    () => readProcessOwnershipLedger({ ledgerDirectory, attemptId: record.attemptId }),
    (error) =>
      error?.code === 'PROCESS_OWNERSHIP_LEDGER_INVALID' &&
      !JSON.stringify(error).includes(ledgerDirectory)
  )
})

test('unconfirmed kill-and-wait becomes orphaned read-only rather than success', async () => {
  const record = createProcessOwnershipRecord(recordFixture())
  const result = await recoverOwnedProcessTree({
    record,
    expected: expectedBinding(record),
    async observeProcess(role) {
      return record.processTree[role]
    },
    async stopAndWait() {
      return { confirmedExited: false }
    }
  })
  assert.deepEqual(result, {
    schemaVersion: 1,
    status: 'orphaned',
    mode: 'read_only',
    reason: 'exit_unconfirmed'
  })
})
