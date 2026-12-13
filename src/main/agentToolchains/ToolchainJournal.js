import fs from 'node:fs'
import path from 'node:path'
import { compareCodePoints, durableWriteJson, frozenClone, isPlainObject } from './durableJson.js'

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const PLATFORM_IDS = new Set(['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64'])
const STATES = new Set(['downloaded', 'verified', 'staged', 'probed', 'promoted', 'failed'])

export class ToolchainJournalError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ToolchainJournalError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ToolchainJournalError(code, message)
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
}

function validateRecord(record, allowed, code) {
  exactKeys(
    record,
    [
      'journalSchemaVersion',
      'attemptId',
      'toolId',
      'platformId',
      'channelId',
      'version',
      'registryDigest',
      'artifactDigest',
      'manifestDigest',
      'state',
      'previousVersion',
      'failureCode',
      'updatedAt'
    ],
    code,
    'toolchain journal'
  )
  if (
    record.journalSchemaVersion !== 1 ||
    typeof record.attemptId !== 'string' ||
    !ID_PATTERN.test(record.attemptId) ||
    typeof record.toolId !== 'string' ||
    !allowed.has(record.toolId) ||
    typeof record.platformId !== 'string' ||
    !PLATFORM_IDS.has(record.platformId) ||
    record.channelId !== 'stable' ||
    typeof record.version !== 'string' ||
    !SEMVER_PATTERN.test(record.version) ||
    typeof record.registryDigest !== 'string' ||
    !SHA256_PATTERN.test(record.registryDigest) ||
    typeof record.artifactDigest !== 'string' ||
    !SHA256_PATTERN.test(record.artifactDigest) ||
    !STATES.has(record.state) ||
    (record.previousVersion !== null &&
      (typeof record.previousVersion !== 'string' ||
        !SEMVER_PATTERN.test(record.previousVersion))) ||
    typeof record.updatedAt !== 'string' ||
    new Date(record.updatedAt).toISOString() !== record.updatedAt
  ) {
    fail(code, 'Toolchain journal identity is invalid')
  }
  const requiresManifest = ['staged', 'probed', 'promoted'].includes(record.state)
  if (
    (requiresManifest &&
      (typeof record.manifestDigest !== 'string' || !SHA256_PATTERN.test(record.manifestDigest))) ||
    (!requiresManifest && record.state !== 'failed' && record.manifestDigest !== null) ||
    (record.state === 'failed' &&
      record.manifestDigest !== null &&
      (typeof record.manifestDigest !== 'string' || !SHA256_PATTERN.test(record.manifestDigest))) ||
    (record.state === 'failed' &&
      (typeof record.failureCode !== 'string' || !ID_PATTERN.test(record.failureCode))) ||
    (record.state !== 'failed' && record.failureCode !== null)
  ) {
    fail(code, 'Toolchain journal state evidence is inconsistent')
  }
  return record
}

function ensureJournalRoot(journalRoot) {
  if (typeof journalRoot !== 'string' || !path.isAbsolute(journalRoot)) {
    fail('TOOLCHAIN_JOURNAL_INVALID', 'Journal root must be absolute')
  }
  try {
    const before = fs.lstatSync(journalRoot)
    if (!before.isDirectory() || before.isSymbolicLink()) {
      fail('TOOLCHAIN_JOURNAL_INVALID', 'Journal root must be a real directory')
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    fs.mkdirSync(journalRoot, { recursive: true, mode: 0o700 })
  }
  return fs.realpathSync(journalRoot)
}

export function createToolchainJournal({ journalRoot, allowedToolIds } = {}) {
  if (
    !Array.isArray(allowedToolIds) ||
    allowedToolIds.length === 0 ||
    new Set(allowedToolIds).size !== allowedToolIds.length ||
    allowedToolIds.some((toolId) => typeof toolId !== 'string' || !ID_PATTERN.test(toolId))
  ) {
    fail('TOOLCHAIN_JOURNAL_INVALID', 'Journal requires closed tool IDs')
  }
  const allowed = new Set(allowedToolIds)
  const root = ensureJournalRoot(journalRoot)

  function assertToolId(toolId, code = 'TOOLCHAIN_JOURNAL_INVALID') {
    if (!allowed.has(toolId)) fail(code, 'Unknown journal tool')
  }

  function journalPath(toolId) {
    assertToolId(toolId)
    return path.join(root, `${toolId}.json`)
  }

  function read(toolId) {
    assertToolId(toolId, 'TOOLCHAIN_JOURNAL_CORRUPT')
    const filePath = path.join(root, `${toolId}.json`)
    try {
      let stat
      try {
        stat = fs.lstatSync(filePath)
      } catch (error) {
        if (error?.code === 'ENOENT') return null
        throw error
      }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
        fail('TOOLCHAIN_JOURNAL_CORRUPT', 'Toolchain journal is not a safe regular file')
      }
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      validateRecord(parsed, allowed, 'TOOLCHAIN_JOURNAL_CORRUPT')
      if (parsed.toolId !== toolId) {
        fail('TOOLCHAIN_JOURNAL_CORRUPT', 'Toolchain journal tool binding drifted')
      }
      return frozenClone(parsed)
    } catch (error) {
      if (error?.code === 'TOOLCHAIN_JOURNAL_CORRUPT') throw error
      fail('TOOLCHAIN_JOURNAL_CORRUPT', 'Toolchain journal cannot be decoded')
    }
  }

  function write(record) {
    validateRecord(record, allowed, 'TOOLCHAIN_JOURNAL_INVALID')
    const validated = frozenClone(record)
    try {
      durableWriteJson(path.join(root, `${record.toolId}.json`), validated)
      return validated
    } catch (error) {
      if (error?.code === 'TOOLCHAIN_JOURNAL_INVALID') throw error
      fail('TOOLCHAIN_JOURNAL_WRITE_FAILED', 'Toolchain journal durable write failed')
    }
  }

  function recoveryPlan(toolId) {
    const current = read(toolId)
    if (current === null) return Object.freeze({ action: 'none', state: 'absent' })
    if (current.state === 'promoted') {
      return Object.freeze({ action: 'none', attemptId: current.attemptId, state: 'promoted' })
    }
    if (current.state === 'failed') {
      return Object.freeze({
        action: 'cleanup_failed_attempt',
        attemptId: current.attemptId,
        state: 'failed',
        failureCode: current.failureCode
      })
    }
    return Object.freeze({
      action: 'resume_or_cleanup',
      attemptId: current.attemptId,
      state: 'recovery_required',
      lastState: current.state
    })
  }

  return Object.freeze({ journalPath, read, write, recoveryPlan })
}
