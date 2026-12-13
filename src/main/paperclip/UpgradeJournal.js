import fs from 'node:fs'
import path from 'node:path'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const DECIMAL_PATTERN = /^(?:0|[1-9][0-9]*)$/u
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const STATES = new Set([
  'staged',
  'install_allowed',
  'installing',
  'migration_started',
  'migration_completed',
  'ready',
  'failed'
])
const MIGRATION_STATES = new Set(['not_started', 'started', 'completed', 'failed'])

export class UpgradeJournalError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'UpgradeJournalError'
    this.code = code
  }
}

function fail(code, message) {
  throw new UpgradeJournalError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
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
  return JSON.stringify(value)
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function frozenClone(value) {
  return deepFreeze(structuredClone(value))
}

function validatePositiveInteger(value, code, label) {
  if (!Number.isSafeInteger(value) || value < 1) fail(code, `${label} must be positive`)
}

function validateFileIdentity(identity, code) {
  exactKeys(
    identity,
    ['device', 'fileId', 'inode', 'mtimeMs', 'platform', 'size'],
    code,
    'staged file identity'
  )
  if (
    !['darwin', 'linux', 'win32'].includes(identity.platform) ||
    !Number.isSafeInteger(identity.size) ||
    identity.size < 0 ||
    typeof identity.mtimeMs !== 'number' ||
    !Number.isFinite(identity.mtimeMs) ||
    identity.mtimeMs < 0
  ) {
    fail(code, 'Staged file identity metadata is invalid')
  }
  if (identity.platform === 'win32') {
    if (
      typeof identity.fileId !== 'string' ||
      identity.fileId.length === 0 ||
      identity.device !== null ||
      identity.inode !== null
    ) {
      fail(code, 'Windows staged file identity is invalid')
    }
    return
  }
  if (
    identity.fileId !== null ||
    typeof identity.device !== 'string' ||
    typeof identity.inode !== 'string' ||
    !DECIMAL_PATTERN.test(identity.device) ||
    !DECIMAL_PATTERN.test(identity.inode)
  ) {
    fail(code, 'POSIX staged file identity is invalid')
  }
}

function validateStateConsistency(record, code) {
  const requiredMigrationState = {
    staged: 'not_started',
    install_allowed: 'not_started',
    installing: 'not_started',
    migration_started: 'started',
    migration_completed: 'completed',
    ready: 'completed'
  }[record.state]
  if (requiredMigrationState !== undefined && record.migrationState !== requiredMigrationState) {
    fail(code, 'Upgrade journal state and migration state disagree')
  }
}

function validateRecord(record, code) {
  exactKeys(
    record,
    [
      'arch',
      'artifactDigest',
      'attemptId',
      'backupDigest',
      'fromManifestDigest',
      'fromSchemaVersion',
      'fromVersion',
      'installerAdapterId',
      'journalSchemaVersion',
      'manifestDigest',
      'migrationState',
      'platform',
      'stagedFileIdentity',
      'state',
      'toSchemaVersion',
      'toVersion',
      'updatedAt',
      'userDataIdentity',
      'writeFenceEpoch'
    ],
    code,
    'upgrade journal'
  )
  if (
    record.journalSchemaVersion !== 2 ||
    typeof record.attemptId !== 'string' ||
    !ID_PATTERN.test(record.attemptId) ||
    !ID_PATTERN.test(record.installerAdapterId) ||
    !['darwin', 'linux', 'win32'].includes(record.platform) ||
    !['arm64', 'x64'].includes(record.arch) ||
    !STATES.has(record.state) ||
    !MIGRATION_STATES.has(record.migrationState) ||
    !SEMVER_PATTERN.test(record.fromVersion) ||
    !SEMVER_PATTERN.test(record.toVersion) ||
    !SHA256_PATTERN.test(record.manifestDigest) ||
    !SHA256_PATTERN.test(record.artifactDigest) ||
    !SHA256_PATTERN.test(record.backupDigest) ||
    !SHA256_PATTERN.test(record.fromManifestDigest) ||
    !SHA256_PATTERN.test(record.userDataIdentity)
  ) {
    fail(code, 'Upgrade journal identity or state is invalid')
  }
  validatePositiveInteger(record.fromSchemaVersion, code, 'fromSchemaVersion')
  validatePositiveInteger(record.toSchemaVersion, code, 'toSchemaVersion')
  validatePositiveInteger(record.writeFenceEpoch, code, 'writeFenceEpoch')
  if (
    typeof record.updatedAt !== 'string' ||
    Number.isNaN(Date.parse(record.updatedAt)) ||
    new Date(record.updatedAt).toISOString() !== record.updatedAt
  ) {
    fail(code, 'Upgrade journal timestamp is invalid')
  }
  validateFileIdentity(record.stagedFileIdentity, code)
  validateStateConsistency(record, code)
  return record
}

function validateExpectedIdentity(expected) {
  exactKeys(
    expected,
    [
      'arch',
      'artifactDigest',
      'attemptId',
      'backupDigest',
      'fromManifestDigest',
      'installerAdapterId',
      'manifestDigest',
      'platform',
      'stagedFileIdentity',
      'toSchemaVersion',
      'toVersion',
      'userDataIdentity',
      'writeFenceEpoch'
    ],
    'UPGRADE_JOURNAL_IDENTITY_MISMATCH',
    'continuation identity'
  )
  if (
    typeof expected.attemptId !== 'string' ||
    !ID_PATTERN.test(expected.attemptId) ||
    !ID_PATTERN.test(expected.installerAdapterId) ||
    !['darwin', 'linux', 'win32'].includes(expected.platform) ||
    !['arm64', 'x64'].includes(expected.arch) ||
    !SEMVER_PATTERN.test(expected.toVersion) ||
    !SHA256_PATTERN.test(expected.manifestDigest) ||
    !SHA256_PATTERN.test(expected.artifactDigest) ||
    !SHA256_PATTERN.test(expected.backupDigest) ||
    !SHA256_PATTERN.test(expected.fromManifestDigest) ||
    !SHA256_PATTERN.test(expected.userDataIdentity)
  ) {
    fail('UPGRADE_JOURNAL_IDENTITY_MISMATCH', 'Continuation identity is invalid')
  }
  validatePositiveInteger(
    expected.toSchemaVersion,
    'UPGRADE_JOURNAL_IDENTITY_MISMATCH',
    'toSchemaVersion'
  )
  validatePositiveInteger(
    expected.writeFenceEpoch,
    'UPGRADE_JOURNAL_IDENTITY_MISMATCH',
    'writeFenceEpoch'
  )
  validateFileIdentity(expected.stagedFileIdentity, 'UPGRADE_JOURNAL_IDENTITY_MISMATCH')
}

export function createUpgradeJournal({ fsImpl = fs, journalPath } = {}) {
  if (
    typeof journalPath !== 'string' ||
    journalPath.length === 0 ||
    !path.isAbsolute(journalPath) ||
    !isPlainObject(fsImpl)
  ) {
    fail('UPGRADE_JOURNAL_INVALID', 'Upgrade journal requires an absolute path')
  }
  const directory = path.dirname(journalPath)
  const temporaryPath = `${journalPath}.tmp`

  function read() {
    try {
      let stat
      try {
        stat = fsImpl.lstatSync(journalPath)
      } catch (error) {
        if (error?.code === 'ENOENT') return null
        throw error
      }
      if (!stat.isFile() || stat.isSymbolicLink()) {
        fail('UPGRADE_JOURNAL_CORRUPT', 'Upgrade journal is not a regular file')
      }
      const parsed = JSON.parse(fsImpl.readFileSync(journalPath, 'utf8'))
      validateRecord(parsed, 'UPGRADE_JOURNAL_CORRUPT')
      return frozenClone(parsed)
    } catch (error) {
      if (error?.code === 'UPGRADE_JOURNAL_CORRUPT') throw error
      fail('UPGRADE_JOURNAL_CORRUPT', 'Upgrade journal cannot be decoded')
    }
  }

  function write(value) {
    validateRecord(value, 'UPGRADE_JOURNAL_INVALID')
    const validated = frozenClone(value)
    const bytes = Buffer.from(`${canonicalJson(validated)}\n`)
    let fileDescriptor = null
    let directoryDescriptor = null
    try {
      fsImpl.rmSync(temporaryPath, { force: true })
      fileDescriptor = fsImpl.openSync(temporaryPath, 'wx', 0o600)
      fsImpl.writeFileSync(fileDescriptor, bytes)
      fsImpl.fsyncSync(fileDescriptor)
      fsImpl.closeSync(fileDescriptor)
      fileDescriptor = null
      fsImpl.renameSync(temporaryPath, journalPath)
      directoryDescriptor = fsImpl.openSync(directory, 'r')
      fsImpl.fsyncSync(directoryDescriptor)
      fsImpl.closeSync(directoryDescriptor)
      directoryDescriptor = null
      return validated
    } catch (error) {
      if (fileDescriptor !== null) {
        try {
          fsImpl.closeSync(fileDescriptor)
        } catch (closeError) {
          void closeError
        }
      }
      if (directoryDescriptor !== null) {
        try {
          fsImpl.closeSync(directoryDescriptor)
        } catch (closeError) {
          void closeError
        }
      }
      try {
        fsImpl.rmSync(temporaryPath, { force: true })
      } catch (cleanupError) {
        void cleanupError
      }
      if (error?.code === 'UPGRADE_JOURNAL_INVALID') throw error
      fail('UPGRADE_JOURNAL_WRITE_FAILED', 'Upgrade journal durable write failed')
    }
  }

  function assertContinuationIdentity(expected) {
    validateExpectedIdentity(expected)
    const current = read()
    if (current === null) {
      fail('UPGRADE_JOURNAL_IDENTITY_MISMATCH', 'Upgrade journal is missing')
    }
    const actualIdentity = {
      arch: current.arch,
      artifactDigest: current.artifactDigest,
      attemptId: current.attemptId,
      backupDigest: current.backupDigest,
      fromManifestDigest: current.fromManifestDigest,
      installerAdapterId: current.installerAdapterId,
      manifestDigest: current.manifestDigest,
      platform: current.platform,
      stagedFileIdentity: current.stagedFileIdentity,
      toSchemaVersion: current.toSchemaVersion,
      toVersion: current.toVersion,
      userDataIdentity: current.userDataIdentity,
      writeFenceEpoch: current.writeFenceEpoch
    }
    if (canonicalJson(actualIdentity) !== canonicalJson(expected)) {
      fail('UPGRADE_JOURNAL_IDENTITY_MISMATCH', 'Upgrade continuation identity drifted')
    }
    return current
  }

  function recoveryPlan() {
    const current = read()
    if (current === null) return Object.freeze({ action: 'none', state: 'absent' })
    if (current.state === 'migration_started') {
      return Object.freeze({
        action: 'resume_or_rollback_migration',
        attemptId: current.attemptId,
        fromSchemaVersion: current.fromSchemaVersion,
        state: 'recovery_required',
        toSchemaVersion: current.toSchemaVersion
      })
    }
    if (current.state === 'ready') {
      return Object.freeze({
        action: 'none',
        attemptId: current.attemptId,
        state: 'ready'
      })
    }
    return Object.freeze({
      action: 'resume_or_rollback_install',
      attemptId: current.attemptId,
      state: 'recovery_required'
    })
  }

  return Object.freeze({
    assertContinuationIdentity,
    read,
    recoveryPlan,
    write
  })
}
