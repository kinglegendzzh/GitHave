import crypto from 'node:crypto'

import { createProcessOwnershipRecord } from './ProcessOwnershipLedger.js'
import { isVerifiedRuntimeReceipt } from './runtimeManifest.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const DIAGNOSTIC_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,127}$/
const SUPPORTED_PLATFORMS = new Set(['darwin', 'linux', 'win32'])
const RECEIPT_BINDING_FIELDS = Object.freeze([
  'schemaVersion',
  'platform',
  'arch',
  'runtimeManifestDigest',
  'runtimeFilesDigest',
  'sourceLockDigest',
  'runtimeInputLockDigest',
  'operationCatalogDigest'
])
const REQUIRED_DRIVER_METHODS = Object.freeze([
  'reverifyRuntime',
  'resolvePolicy',
  'readOwnershipLedger',
  'recoverOwnership',
  'createSecretChannel',
  'launchUnix',
  'launchWindows',
  'writeOwnershipLedger',
  'migrate',
  'stopRole',
  'waitForRoleExit',
  'sleep',
  'randomNonce',
  'newAttemptId',
  'newSessionId'
])

export class PaperclipManagerError extends Error {
  constructor(code, message, diagnosticCode = null) {
    super(message)
    this.name = 'PaperclipManagerError'
    this.code = code
    if (DIAGNOSTIC_CODE_PATTERN.test(diagnosticCode)) {
      Object.defineProperty(this, 'diagnosticCode', {
        configurable: false,
        enumerable: false,
        value: diagnosticCode,
        writable: false
      })
    }
  }
}

function fail(code, message) {
  throw new PaperclipManagerError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function sameIdentity(left, right) {
  if (!isPlainObject(left) || !isPlainObject(right)) return false
  const leftKeys = Object.keys(left).sort()
  const rightKeys = Object.keys(right).sort()
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key])
  )
}

function sameReceiptBinding(expected, actual) {
  return (
    isVerifiedRuntimeReceipt(actual) &&
    RECEIPT_BINDING_FIELDS.every((field) => actual[field] === expected[field]) &&
    sameIdentity(actual.runtimeRootIdentity, expected.runtimeRootIdentity)
  )
}

function validateDriver(receipt, driver) {
  if (!isPlainObject(driver)) fail('PAPERCLIP_DRIVER_INVALID', 'Manager driver is invalid')
  if (
    !SUPPORTED_PLATFORMS.has(driver.platform) ||
    driver.platform !== receipt.platform ||
    !SHA256_PATTERN.test(driver.installationIdentity) ||
    !isPlainObject(driver.userDataIdentity) ||
    typeof driver.runtimeVersion !== 'string' ||
    driver.runtimeVersion.length === 0 ||
    !Number.isSafeInteger(driver.protocolVersion) ||
    driver.protocolVersion <= 0 ||
    REQUIRED_DRIVER_METHODS.some((method) => typeof driver[method] !== 'function')
  ) {
    fail('PAPERCLIP_DRIVER_INVALID', 'Manager driver does not match the verified runtime')
  }
}

function launchNonceDigest(launchNonce) {
  if (!SHA256_PATTERN.test(launchNonce)) {
    fail('PAPERCLIP_LAUNCH_NONCE_INVALID', 'Launch nonce source did not return 256 bits')
  }
  return crypto.createHash('sha256').update(Buffer.from(launchNonce, 'hex')).digest('hex')
}

function publicStatus(manager) {
  return Object.freeze({
    schemaVersion: 1,
    state: manager.state,
    mode: manager.mode,
    runtimeVersion: manager.driver.runtimeVersion,
    protocolVersion: manager.driver.protocolVersion,
    restartCount: manager.restartCount,
    errorCode: manager.errorCode
  })
}

function managerError(error, fallbackCode) {
  if (error instanceof PaperclipManagerError) return error
  const diagnosticCode = DIAGNOSTIC_CODE_PATTERN.test(error?.diagnosticCode)
    ? error.diagnosticCode
    : DIAGNOSTIC_CODE_PATTERN.test(error?.code)
      ? error.code
      : null
  return new PaperclipManagerError(
    fallbackCode,
    'Paperclip managed runtime operation failed',
    diagnosticCode
  )
}

class ManagerInstance {
  constructor(receipt, driver) {
    this.receipt = receipt
    this.driver = driver
    this.state = 'stopped'
    this.mode = 'read_write'
    this.restartCount = 0
    this.errorCode = null
    this.generation = 0
    this.processTree = null
    this.ensurePromise = null
    this.trayVisible = true
  }

  getStatus() {
    return publicStatus(this)
  }

  setTrayVisible(visible) {
    if (typeof visible !== 'boolean') {
      fail('PAPERCLIP_TRAY_STATE_INVALID', 'Tray visibility must be boolean')
    }
    this.trayVisible = visible
    return this.getStatus()
  }

  ensureReady() {
    if (this.state === 'ready') return Promise.resolve(this.getStatus())
    if (this.ensurePromise !== null) return this.ensurePromise
    if (this.state === 'orphaned' || this.mode === 'read_only') {
      return Promise.reject(
        new PaperclipManagerError(
          this.errorCode ?? 'PAPERCLIP_RUNTIME_READ_ONLY',
          'Paperclip runtime is not safe to start'
        )
      )
    }
    this.ensurePromise = this.startAttempt()
      .then(() => this.getStatus())
      .finally(() => {
        this.ensurePromise = null
      })
    return this.ensurePromise
  }

  async reverifyReceipt() {
    this.state = 'verifying'
    let actual
    try {
      actual = await this.driver.reverifyRuntime(this.receipt)
    } catch {
      actual = null
    }
    if (!sameReceiptBinding(this.receipt, actual)) {
      this.state = 'unavailable'
      this.mode = 'read_only'
      this.errorCode = 'PAPERCLIP_RUNTIME_REVERIFY_FAILED'
      fail(this.errorCode, 'Verified runtime binding changed before start')
    }
    let policy
    try {
      policy = await this.driver.resolvePolicy(actual)
    } catch {
      policy = null
    }
    if (
      !isPlainObject(policy) ||
      policy.operationCatalogDigest !== actual.operationCatalogDigest
    ) {
      this.state = 'unavailable'
      this.mode = 'read_only'
      this.errorCode = 'PAPERCLIP_POLICY_MISMATCH'
      fail(this.errorCode, 'Resolved operation policy differs from the verified catalog')
    }
    return actual
  }

  async recoverPriorOwnership(receipt) {
    let record
    try {
      record = await this.driver.readOwnershipLedger()
    } catch {
      this.markOrphaned('PAPERCLIP_PROCESS_TREE_ORPHANED')
      fail(this.errorCode, 'Ownership ledger could not be read safely')
    }
    if (record === null) return
    let result
    try {
      result = await this.driver.recoverOwnership(record, {
        installationIdentity: this.driver.installationIdentity,
        runtimeManifestDigest: receipt.runtimeManifestDigest,
        userDataIdentity: this.driver.userDataIdentity
      })
    } catch {
      result = null
    }
    if (!isPlainObject(result) || result.status !== 'recovered' || result.mode !== 'read_write') {
      this.markOrphaned('PAPERCLIP_PROCESS_TREE_ORPHANED')
      fail(this.errorCode, 'Prior managed process tree could not be confirmed stopped')
    }
  }

  async startAttempt() {
    const receipt = await this.reverifyReceipt()
    await this.recoverPriorOwnership(receipt)
    this.state = 'starting'
    this.mode = 'read_write'
    this.errorCode = null
    this.generation += 1
    const launchNonce = this.driver.randomNonce()
    const attemptId = this.driver.newAttemptId()
    const sessionId = this.driver.newSessionId()
    const envelope = Object.freeze({
      schemaVersion: 1,
      platform: receipt.platform,
      arch: receipt.arch,
      attemptId,
      sessionId,
      generation: this.generation,
      installationIdentity: this.driver.installationIdentity,
      runtimeManifestDigest: receipt.runtimeManifestDigest,
      userDataIdentity: Object.freeze({ ...this.driver.userDataIdentity })
    })
    const channel =
      receipt.platform === 'win32'
        ? null
        : this.driver.createSecretChannel({
            installationIdentity: this.driver.installationIdentity,
            launchNonce,
            runtimeManifestDigest: receipt.runtimeManifestDigest,
            userDataIdentity: this.driver.userDataIdentity
          })
    let launched
    try {
      launched = await (receipt.platform === 'win32'
        ? this.driver.launchWindows({ receipt, envelope, channel })
        : this.driver.launchUnix({ receipt, envelope, channel }))
    } catch (error) {
      throw managerError(error, 'PAPERCLIP_RUNTIME_LAUNCH_FAILED')
    }
    if (!isPlainObject(launched) || !isPlainObject(launched.processTree)) {
      fail('PAPERCLIP_RUNTIME_LAUNCH_FAILED', 'Runtime launcher returned no owned process tree')
    }
    const record = createProcessOwnershipRecord({
      schemaVersion: 1,
      attemptId,
      platform: receipt.platform,
      installationIdentity: this.driver.installationIdentity,
      sessionId,
      generation: this.generation,
      launchNonceDigest: launchNonceDigest(launchNonce),
      runtimeManifestDigest: receipt.runtimeManifestDigest,
      userDataIdentity: this.driver.userDataIdentity,
      processTree: launched.processTree
    })
    let durable
    try {
      durable = await this.driver.writeOwnershipLedger(record)
    } catch {
      durable = null
    }
    if (!isPlainObject(durable) || durable.status !== 'durable') {
      this.markOrphaned('PAPERCLIP_OWNERSHIP_LEDGER_WRITE_FAILED')
      fail(this.errorCode, 'Owned process tree was not recorded durably')
    }
    this.processTree = record.processTree
    this.state = 'migrating'
    let migration
    try {
      migration = await this.driver.migrate({ receipt, envelope })
    } catch (error) {
      throw managerError(error, 'PAPERCLIP_MIGRATION_FAILED')
    }
    if (!isPlainObject(migration) || migration.status !== 'migrated') {
      fail('PAPERCLIP_MIGRATION_FAILED', 'Paperclip migration did not complete')
    }
    this.state = 'ready'
    this.mode = 'read_write'
    this.errorCode = null
  }

  markOrphaned(code) {
    this.state = 'orphaned'
    this.mode = 'read_only'
    this.errorCode = code
  }

  identityForRole(role) {
    if (this.processTree === null || !Object.hasOwn(this.processTree, role)) return null
    return this.processTree[role]
  }

  async handleUnexpectedExit(identity) {
    if (
      this.state !== 'ready' ||
      !isPlainObject(identity) ||
      !['server', 'postgres'].includes(identity.role)
    ) {
      fail('PAPERCLIP_PROCESS_IDENTITY_MISMATCH', 'Unexpected process identity is invalid')
    }
    const expected = this.identityForRole(identity.role)
    if (
      !isPlainObject(expected) ||
      identity.pid !== expected.pid ||
      identity.startTime !== expected.startTime
    ) {
      this.markOrphaned('PAPERCLIP_PROCESS_IDENTITY_MISMATCH')
      fail(this.errorCode, 'Unexpected exit does not match the owned process identity')
    }
    this.state = 'degraded'
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      this.restartCount = attempt
      this.state = 'restarting'
      await this.driver.sleep(1000 * 2 ** (attempt - 1))
      try {
        await this.startAttempt()
        return this.getStatus()
      } catch {
        // The fixed retry budget is exhausted before exposing a terminal crash state.
      }
    }
    this.state = 'crashed'
    this.mode = 'read_only'
    this.errorCode = 'PAPERCLIP_RESTART_BUDGET_EXHAUSTED'
    fail(this.errorCode, 'Paperclip runtime exhausted its restart budget')
  }

  async stop() {
    if (this.state === 'stopped') return this.getStatus()
    if (this.processTree === null) {
      this.markOrphaned('PAPERCLIP_PROCESS_TREE_ORPHANED')
      fail(this.errorCode, 'Managed process tree identity is unavailable')
    }
    this.state = 'quiescing'
    this.state = 'stopping'
    for (const role of ['server', 'postgres']) {
      try {
        await this.driver.stopRole(role, this.processTree[role])
        const result = await this.driver.waitForRoleExit(role, this.processTree[role])
        if (!isPlainObject(result) || result.confirmedExited !== true) throw new Error('uncertain')
      } catch {
        this.markOrphaned('PAPERCLIP_PROCESS_TREE_ORPHANED')
        fail(this.errorCode, 'Managed process exit could not be confirmed')
      }
    }
    this.processTree = null
    this.state = 'stopped'
    this.mode = 'read_write'
    this.errorCode = null
    return this.getStatus()
  }
}

function createManager(receipt, driver) {
  if (!isVerifiedRuntimeReceipt(receipt)) {
    fail('PAPERCLIP_RUNTIME_RECEIPT_REQUIRED', 'An authentic verified runtime receipt is required')
  }
  validateDriver(receipt, driver)
  return Object.seal(new ManagerInstance(receipt, driver))
}

export const PaperclipManager = Object.freeze({ create: createManager })
