import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const ID_PATTERN = /^[a-z][a-z0-9-]{15,63}$/
const DECIMAL_PATTERN = /^(?:0|[1-9][0-9]*)$/
const UNIX_PLATFORMS = new Set(['darwin', 'linux'])

export class ProcessOwnershipLedgerError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ProcessOwnershipLedgerError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ProcessOwnershipLedgerError(code, message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return JSON.stringify(value)
  }
  fail('PROCESS_OWNERSHIP_RECORD_INVALID', 'Ownership record contains non-canonical data')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function validateProcessIdentity(value, label) {
  exactKeys(value, ['pid', 'startTime'], 'PROCESS_OWNERSHIP_RECORD_INVALID', label)
  if (
    !Number.isSafeInteger(value.pid) ||
    value.pid <= 0 ||
    value.pid > 0x7fffffff ||
    !DECIMAL_PATTERN.test(value.startTime)
  ) {
    fail('PROCESS_OWNERSHIP_RECORD_INVALID', `${label} identity is invalid`)
  }
  return Object.freeze({ pid: value.pid, startTime: value.startTime })
}

function validateUserDataIdentity(platform, value) {
  if (platform === 'win32') {
    exactKeys(
      value,
      ['volumeSerial', 'fileId'],
      'PROCESS_OWNERSHIP_RECORD_INVALID',
      'Windows userData identity'
    )
    if (!DECIMAL_PATTERN.test(value.volumeSerial) || !/^[A-F0-9]{32}$/.test(value.fileId)) {
      fail('PROCESS_OWNERSHIP_RECORD_INVALID', 'Windows userData identity is invalid')
    }
    return Object.freeze({ volumeSerial: value.volumeSerial, fileId: value.fileId })
  }
  exactKeys(
    value,
    ['device', 'inode'],
    'PROCESS_OWNERSHIP_RECORD_INVALID',
    'POSIX userData identity'
  )
  if (!DECIMAL_PATTERN.test(value.device) || !DECIMAL_PATTERN.test(value.inode)) {
    fail('PROCESS_OWNERSHIP_RECORD_INVALID', 'POSIX userData identity is invalid')
  }
  return Object.freeze({ device: value.device, inode: value.inode })
}

function validateUnixProcessTree(value) {
  exactKeys(
    value,
    ['kind', 'reaper', 'supervisor', 'server', 'postgres', 'sid', 'pgid'],
    'PROCESS_OWNERSHIP_RECORD_INVALID',
    'Unix process tree'
  )
  const reaper = validateProcessIdentity(value.reaper, 'reaper')
  const supervisor = validateProcessIdentity(value.supervisor, 'supervisor')
  const server = validateProcessIdentity(value.server, 'server')
  const postgres = validateProcessIdentity(value.postgres, 'postgres')
  const pids = [reaper.pid, supervisor.pid, server.pid, postgres.pid]
  if (
    value.kind !== 'unix-process-group-v1' ||
    !Number.isSafeInteger(value.sid) ||
    !Number.isSafeInteger(value.pgid) ||
    value.sid !== supervisor.pid ||
    value.pgid !== supervisor.pid ||
    reaper.pid === value.pgid ||
    new Set(pids).size !== pids.length
  ) {
    fail('PROCESS_OWNERSHIP_RECORD_INVALID', 'Unix process group identity is invalid')
  }
  return Object.freeze({
    kind: value.kind,
    reaper,
    supervisor,
    server,
    postgres,
    sid: value.sid,
    pgid: value.pgid
  })
}

function validateWindowsProcessTree(value) {
  exactKeys(
    value,
    ['kind', 'jobIdentity', 'helper', 'server', 'postgres'],
    'PROCESS_OWNERSHIP_RECORD_INVALID',
    'Windows process tree'
  )
  const helper = validateProcessIdentity(value.helper, 'helper')
  const server = validateProcessIdentity(value.server, 'server')
  const postgres = validateProcessIdentity(value.postgres, 'postgres')
  if (
    value.kind !== 'windows-job-object-v1' ||
    !SHA256_PATTERN.test(value.jobIdentity) ||
    new Set([helper.pid, server.pid, postgres.pid]).size !== 3
  ) {
    fail('PROCESS_OWNERSHIP_RECORD_INVALID', 'Windows Job identity is invalid')
  }
  return Object.freeze({
    kind: value.kind,
    jobIdentity: value.jobIdentity,
    helper,
    server,
    postgres
  })
}

export function createProcessOwnershipRecord(input) {
  exactKeys(
    input,
    [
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
    ],
    'PROCESS_OWNERSHIP_RECORD_INVALID',
    'ownership record'
  )
  if (
    input.schemaVersion !== 1 ||
    !ID_PATTERN.test(input.attemptId) ||
    !ID_PATTERN.test(input.sessionId) ||
    !Number.isSafeInteger(input.generation) ||
    input.generation <= 0 ||
    !SHA256_PATTERN.test(input.installationIdentity) ||
    !SHA256_PATTERN.test(input.launchNonceDigest) ||
    !SHA256_PATTERN.test(input.runtimeManifestDigest) ||
    (!UNIX_PLATFORMS.has(input.platform) && input.platform !== 'win32')
  ) {
    fail('PROCESS_OWNERSHIP_RECORD_INVALID', 'Ownership record identity is invalid')
  }
  const userDataIdentity = validateUserDataIdentity(input.platform, input.userDataIdentity)
  const processTree = UNIX_PLATFORMS.has(input.platform)
    ? validateUnixProcessTree(input.processTree)
    : validateWindowsProcessTree(input.processTree)
  return Object.freeze({
    schemaVersion: 1,
    attemptId: input.attemptId,
    platform: input.platform,
    installationIdentity: input.installationIdentity,
    sessionId: input.sessionId,
    generation: input.generation,
    launchNonceDigest: input.launchNonceDigest,
    runtimeManifestDigest: input.runtimeManifestDigest,
    userDataIdentity,
    processTree
  })
}

function validateAttemptId(attemptId) {
  if (!ID_PATTERN.test(attemptId)) {
    fail('PROCESS_OWNERSHIP_LEDGER_INVALID', 'Ledger attempt identity is invalid')
  }
  return attemptId
}

export function ledgerFileName(attemptId) {
  return `ownership-${validateAttemptId(attemptId)}.json`
}

function validateLedgerDirectory(ledgerDirectory) {
  if (typeof ledgerDirectory !== 'string' || !path.isAbsolute(ledgerDirectory)) {
    fail('PROCESS_OWNERSHIP_LEDGER_INVALID', 'Ledger directory identity is invalid')
  }
  let stats
  try {
    stats = fs.lstatSync(ledgerDirectory)
  } catch {
    fail('PROCESS_OWNERSHIP_LEDGER_INVALID', 'Ledger directory is unavailable')
  }
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    fail('PROCESS_OWNERSHIP_LEDGER_INVALID', 'Ledger directory is unavailable')
  }
  return path.resolve(ledgerDirectory)
}

function notify(observe, operation) {
  if (observe !== undefined) observe(operation)
}

export function writeProcessOwnershipLedger({ ledgerDirectory, record, observe } = {}) {
  if (observe !== undefined && typeof observe !== 'function') {
    fail('PROCESS_OWNERSHIP_LEDGER_INVALID', 'Ledger observer is invalid')
  }
  const validatedRecord = createProcessOwnershipRecord(record)
  const directory = validateLedgerDirectory(ledgerDirectory)
  const destination = path.join(directory, ledgerFileName(validatedRecord.attemptId))
  const temporary = path.join(
    directory,
    `.ownership-${validatedRecord.attemptId}-${process.pid}-${crypto
      .randomBytes(12)
      .toString('hex')}.tmp`
  )
  const bytes = Buffer.from(`${canonicalJson(validatedRecord)}\n`)
  let descriptor
  let directoryDescriptor
  try {
    notify(observe, 'open-temp-exclusive')
    descriptor = fs.openSync(temporary, 'wx', 0o600)
    notify(observe, 'write-file')
    fs.writeFileSync(descriptor, bytes)
    notify(observe, 'fsync-file')
    fs.fsyncSync(descriptor)
    notify(observe, 'close-file')
    fs.closeSync(descriptor)
    descriptor = undefined
    notify(observe, 'rename')
    fs.renameSync(temporary, destination)
    notify(observe, 'open-directory')
    directoryDescriptor = fs.openSync(directory, 'r')
    notify(observe, 'fsync-directory')
    fs.fsyncSync(directoryDescriptor)
    notify(observe, 'close-directory')
    fs.closeSync(directoryDescriptor)
    directoryDescriptor = undefined
    return Object.freeze({
      schemaVersion: 1,
      status: 'durable',
      file: ledgerFileName(validatedRecord.attemptId),
      sha256: sha256(bytes)
    })
  } catch {
    fail('PROCESS_OWNERSHIP_LEDGER_WRITE_FAILED', 'Ownership ledger write did not become durable')
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor)
    if (directoryDescriptor !== undefined) fs.closeSync(directoryDescriptor)
    fs.rmSync(temporary, { force: true })
  }
}

export function readProcessOwnershipLedger({ ledgerDirectory, attemptId } = {}) {
  const directory = validateLedgerDirectory(ledgerDirectory)
  const file = path.join(directory, ledgerFileName(attemptId))
  try {
    const stats = fs.lstatSync(file)
    if (!stats.isFile() || stats.isSymbolicLink()) throw new Error('not regular')
    const record = createProcessOwnershipRecord(JSON.parse(fs.readFileSync(file, 'utf8')))
    if (record.attemptId !== attemptId) throw new Error('attempt mismatch')
    return record
  } catch {
    fail('PROCESS_OWNERSHIP_LEDGER_INVALID', 'Ownership ledger is unavailable or invalid')
  }
}

export function removeProcessOwnershipLedger({ ledgerDirectory, attemptId } = {}) {
  const directory = validateLedgerDirectory(ledgerDirectory)
  const file = path.join(directory, ledgerFileName(attemptId))
  let descriptor
  try {
    fs.unlinkSync(file)
    descriptor = fs.openSync(directory, 'r')
    fs.fsyncSync(descriptor)
    return Object.freeze({ schemaVersion: 1, status: 'removed' })
  } catch {
    fail(
      'PROCESS_OWNERSHIP_LEDGER_REMOVE_FAILED',
      'Ownership ledger removal did not become durable'
    )
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor)
  }
}

function bindingFromRecord(record) {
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

function processRoles(record) {
  return record.platform === 'win32'
    ? ['helper', 'server', 'postgres']
    : ['reaper', 'supervisor', 'server', 'postgres']
}

function recoveryRequired(reason) {
  return Object.freeze({
    schemaVersion: 1,
    status: 'recovery_required',
    mode: 'read_only',
    reason
  })
}

export async function recoverOwnedProcessTree({
  record,
  expected,
  observeProcess,
  stopAndWait
} = {}) {
  const validatedRecord = createProcessOwnershipRecord(record)
  if (
    !isPlainObject(expected) ||
    canonicalJson(expected) !== canonicalJson(bindingFromRecord(validatedRecord))
  ) {
    return recoveryRequired('binding_mismatch')
  }
  if (typeof observeProcess !== 'function' || typeof stopAndWait !== 'function') {
    fail('PROCESS_OWNERSHIP_RECOVERY_INVALID', 'Recovery drivers are unavailable')
  }
  let absentCount = 0
  const roles = processRoles(validatedRecord)
  for (const role of roles) {
    let observed
    try {
      observed = await observeProcess(role, validatedRecord.processTree[role])
    } catch {
      return recoveryRequired('process_identity_mismatch')
    }
    const expectedIdentity = validatedRecord.processTree[role]
    if (observed === null) {
      absentCount += 1
      continue
    }
    if (
      !isPlainObject(observed) ||
      observed.pid !== expectedIdentity.pid ||
      observed.startTime !== expectedIdentity.startTime
    ) {
      return recoveryRequired('process_identity_mismatch')
    }
  }
  if (absentCount === roles.length) {
    return Object.freeze({ schemaVersion: 1, status: 'recovered', mode: 'read_write' })
  }
  if (absentCount !== 0) return recoveryRequired('process_identity_mismatch')
  let stopped
  try {
    stopped = await stopAndWait(validatedRecord.processTree)
  } catch {
    stopped = null
  }
  if (!isPlainObject(stopped) || stopped.confirmedExited !== true) {
    return Object.freeze({
      schemaVersion: 1,
      status: 'orphaned',
      mode: 'read_only',
      reason: 'exit_unconfirmed'
    })
  }
  return Object.freeze({ schemaVersion: 1, status: 'recovered', mode: 'read_write' })
}
