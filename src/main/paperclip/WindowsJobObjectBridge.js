const SHA256_PATTERN = /^[a-f0-9]{64}$/
const DECIMAL_PATTERN = /^(?:0|[1-9][0-9]*)$/
const SESSION_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const FILE_ID_PATTERN = /^[A-F0-9]{32}$/
const RUNTIME_ENTRY_IDS = new Set(['postgres', 'sidecar'])
const REQUIRED_DRIVER_METHODS = Object.freeze([
  'verifyHelper',
  'launchFixedEntry',
  'inspectProcessIdentity',
  'closeJob',
  'waitForTreeExit',
  'recoverOwnership'
])
const HELPER_RECEIPT_KEYS = Object.freeze([
  'schemaVersion',
  'status',
  'target',
  'runtimeManifestDigest',
  'helperEntryId',
  'protocolVersion',
  'peMachine',
  'signatureStatus',
  'atomicAssignProtocol'
])
const LAUNCH_KEYS = Object.freeze([
  'runtimeEntryId',
  'port',
  'sessionId',
  'launchNonce',
  'runtimeManifestDigest',
  'userDataIdentity',
  'controlHandle',
  'secretPipeHandle'
])

export class WindowsJobObjectBridgeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'WindowsJobObjectBridgeError'
    this.code = code
  }
}

function fail(code, message) {
  throw new WindowsJobObjectBridgeError(code, message)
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

function exactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  return (
    actual.length === wanted.length &&
    actual.every((key, index) => key === wanted[index])
  )
}

function frozenCopy(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(frozenCopy))
  if (isPlainObject(value)) {
    return Object.freeze(
      Object.fromEntries(Object.entries(value).map(([key, child]) => [key, frozenCopy(child)]))
    )
  }
  return value
}

function validUserDataIdentity(value) {
  return (
    exactKeys(value, ['volumeSerial', 'fileId']) &&
    DECIMAL_PATTERN.test(value.volumeSerial) &&
    FILE_ID_PATTERN.test(value.fileId)
  )
}

function sameUserDataIdentity(left, right) {
  return (
    validUserDataIdentity(left) &&
    validUserDataIdentity(right) &&
    left.volumeSerial === right.volumeSerial &&
    left.fileId === right.fileId
  )
}

function validProcessIdentity(value) {
  return (
    exactKeys(value, ['pid', 'startTime']) &&
    Number.isSafeInteger(value.pid) &&
    value.pid > 0 &&
    value.pid <= 0x7fffffff &&
    DECIMAL_PATTERN.test(value.startTime)
  )
}

function sameProcessIdentity(left, right) {
  return (
    validProcessIdentity(left) &&
    validProcessIdentity(right) &&
    left.pid === right.pid &&
    left.startTime === right.startTime
  )
}

function validateBinding(binding) {
  if (
    !exactKeys(binding, [
      'platform',
      'arch',
      'runtimeManifestDigest',
      'userDataIdentity'
    ]) ||
    typeof binding.platform !== 'string' ||
    typeof binding.arch !== 'string' ||
    !SHA256_PATTERN.test(binding.runtimeManifestDigest) ||
    !isPlainObject(binding.userDataIdentity)
  ) {
    fail('WINDOWS_JOB_OBJECT_BINDING_INVALID', 'Windows Job binding is invalid')
  }
  if (
    binding.platform === 'win32' &&
    (binding.arch !== 'x64' || !validUserDataIdentity(binding.userDataIdentity))
  ) {
    fail('WINDOWS_JOB_OBJECT_BINDING_INVALID', 'Windows Job binding is invalid')
  }
}

function validDriver(driver) {
  return (
    isPlainObject(driver) &&
    REQUIRED_DRIVER_METHODS.every((method) => typeof driver[method] === 'function')
  )
}

function validHelperReceipt(receipt, runtimeManifestDigest) {
  return (
    exactKeys(receipt, HELPER_RECEIPT_KEYS) &&
    receipt.schemaVersion === 1 &&
    receipt.status === 'verified' &&
    receipt.target === 'win32-x64' &&
    receipt.runtimeManifestDigest === runtimeManifestDigest &&
    receipt.helperEntryId === 'paperclip-job-object-helper' &&
    receipt.protocolVersion === 1 &&
    receipt.peMachine === 'AMD64' &&
    receipt.signatureStatus === 'valid' &&
    receipt.atomicAssignProtocol === 'create-suspended-assign-resume-v1'
  )
}

function validateLaunchRequest(request, binding) {
  if (
    !exactKeys(request, LAUNCH_KEYS) ||
    !RUNTIME_ENTRY_IDS.has(request.runtimeEntryId) ||
    !Number.isSafeInteger(request.port) ||
    request.port <= 0 ||
    request.port > 65535 ||
    !SESSION_ID_PATTERN.test(request.sessionId) ||
    !SHA256_PATTERN.test(request.launchNonce) ||
    request.runtimeManifestDigest !== binding.runtimeManifestDigest ||
    !sameUserDataIdentity(request.userDataIdentity, binding.userDataIdentity) ||
    !DECIMAL_PATTERN.test(request.controlHandle) ||
    request.controlHandle === '0' ||
    !DECIMAL_PATTERN.test(request.secretPipeHandle) ||
    request.secretPipeHandle === '0' ||
    request.controlHandle === request.secretPipeHandle
  ) {
    fail('WINDOWS_JOB_LAUNCH_SCHEMA_INVALID', 'Windows helper launch schema is invalid')
  }
  return frozenCopy({ ...request, protocolVersion: 1 })
}

function validTranscriptEvent(value, expectedEvent, identity, expectedJobIdentity) {
  const keys = expectedJobIdentity === undefined
    ? ['event', 'pid', 'startTime']
    : ['event', 'pid', 'startTime', 'jobIdentity']
  return (
    exactKeys(value, keys) &&
    value.event === expectedEvent &&
    value.pid === identity.pid &&
    value.startTime === identity.startTime &&
    (expectedJobIdentity === undefined || value.jobIdentity === expectedJobIdentity)
  )
}

function validateRunningResult(result) {
  if (
    !exactKeys(result, [
      'status',
      'helper',
      'child',
      'nestedChildren',
      'jobIdentity',
      'transcript'
    ]) ||
    result.status !== 'running' ||
    !validProcessIdentity(result.helper) ||
    !validProcessIdentity(result.child) ||
    !Array.isArray(result.nestedChildren) ||
    result.nestedChildren.length === 0 ||
    result.nestedChildren.some((identity) => !validProcessIdentity(identity)) ||
    !SHA256_PATTERN.test(result.jobIdentity) ||
    !Array.isArray(result.transcript) ||
    result.transcript.length !== 4 ||
    !validTranscriptEvent(result.transcript[0], 'child_created_suspended', result.child) ||
    !validTranscriptEvent(
      result.transcript[1],
      'child_assigned_job',
      result.child,
      result.jobIdentity
    ) ||
    !validTranscriptEvent(result.transcript[2], 'child_resumed', result.child) ||
    !validTranscriptEvent(result.transcript[3], 'process_identity', result.child)
  ) {
    fail('WINDOWS_JOB_HELPER_PROTOCOL_INVALID', 'Windows helper launch evidence is invalid')
  }
  const identities = [result.helper, result.child, ...result.nestedChildren]
  if (new Set(identities.map((identity) => identity.pid)).size !== identities.length) {
    fail('WINDOWS_JOB_HELPER_PROTOCOL_INVALID', 'Windows helper process identities overlap')
  }
  return frozenCopy({
    kind: 'windows-job-object-v1',
    jobIdentity: result.jobIdentity,
    helper: result.helper,
    child: result.child,
    nestedChildren: result.nestedChildren
  })
}

function validateAssignFailure(result) {
  if (
    !exactKeys(result, ['status', 'child', 'transcript', 'terminationConfirmed']) ||
    result.status !== 'assign_failed' ||
    !validProcessIdentity(result.child) ||
    !Array.isArray(result.transcript)
  ) {
    return false
  }
  const expectedEvents = result.terminationConfirmed
    ? [
        'child_created_suspended',
        'child_assign_failed',
        'suspended_child_terminated',
        'confirmed_exit'
      ]
    : ['child_created_suspended', 'child_assign_failed', 'suspended_child_terminated']
  return (
    result.transcript.length === expectedEvents.length &&
    result.transcript.every((event, index) =>
      validTranscriptEvent(event, expectedEvents[index], result.child)
    )
  )
}

function sameIdentitySet(expected, actual) {
  if (!Array.isArray(actual) || actual.some((identity) => !validProcessIdentity(identity))) {
    return false
  }
  const encode = (identity) => `${identity.pid}:${identity.startTime}`
  const expectedSet = new Set(expected.map(encode))
  const actualSet = new Set(actual.map(encode))
  return (
    expectedSet.size === expected.length &&
    actualSet.size === actual.length &&
    expectedSet.size === actualSet.size &&
    [...expectedSet].every((identity) => actualSet.has(identity))
  )
}

function publicStatus(instance) {
  return Object.freeze({
    schemaVersion: 1,
    supported: instance.supported,
    state: instance.state,
    mode: instance.mode,
    reason: instance.reason
  })
}

class BridgeInstance {
  constructor({ binding, driver, supported, reason }) {
    this.binding = frozenCopy(binding)
    this.driver = driver
    this.supported = supported
    this.state = supported ? 'stopped' : 'unsupported'
    this.mode = supported ? 'read_write' : 'read_only'
    this.reason = reason
    this.active = null
  }

  getStatus() {
    return publicStatus(this)
  }

  assertSupported() {
    if (!this.supported) {
      fail(this.reason, 'Windows Job Object launch is unavailable')
    }
  }

  markOrphaned(code) {
    this.state = 'orphaned'
    this.mode = 'read_only'
    this.reason = code
  }

  async launch(request) {
    this.assertSupported()
    if (this.state !== 'stopped' || this.active !== null) {
      fail('WINDOWS_JOB_OBJECT_STATE_INVALID', 'Windows Job Object is already active')
    }
    const launch = validateLaunchRequest(request, this.binding)
    let result
    try {
      result = await this.driver.launchFixedEntry(launch)
    } catch {
      result = null
    }
    if (result?.status === 'assign_failed') {
      if (!validateAssignFailure(result) || result.terminationConfirmed !== true) {
        this.markOrphaned('WINDOWS_JOB_PROCESS_TREE_ORPHANED')
        fail(this.reason, 'Suspended child termination was not confirmed')
      }
      fail('WINDOWS_JOB_ASSIGN_FAILED', 'Suspended child could not be assigned to the Job')
    }
    let processTree
    try {
      processTree = validateRunningResult(result)
    } catch (error) {
      this.markOrphaned('WINDOWS_JOB_PROCESS_TREE_ORPHANED')
      if (error instanceof WindowsJobObjectBridgeError) throw error
      fail(this.reason, 'Windows helper protocol failed closed')
    }
    this.active = processTree
    this.state = 'running'
    this.mode = 'read_write'
    this.reason = null
    return processTree
  }

  async confirmActiveIdentities() {
    const identities = [
      this.active.helper,
      this.active.child,
      ...this.active.nestedChildren
    ]
    for (const expected of identities) {
      let actual
      try {
        actual = await this.driver.inspectProcessIdentity(expected)
      } catch {
        actual = null
      }
      if (!sameProcessIdentity(expected, actual)) {
        this.markOrphaned('WINDOWS_JOB_PROCESS_IDENTITY_MISMATCH')
        fail(this.reason, 'Windows process identity changed before Job close')
      }
    }
  }

  async close() {
    this.assertSupported()
    if (this.state !== 'running' || this.active === null) {
      fail('WINDOWS_JOB_OBJECT_STATE_INVALID', 'Windows Job Object is not active')
    }
    await this.confirmActiveIdentities()
    const binding = frozenCopy({
      jobIdentity: this.active.jobIdentity,
      helper: this.active.helper,
      child: this.active.child,
      nestedChildren: this.active.nestedChildren
    })
    let closed
    let waited
    try {
      closed = await this.driver.closeJob(binding)
      if (!exactKeys(closed, ['status']) || closed.status !== 'job_closed') {
        throw new Error('job close was not confirmed')
      }
      waited = await this.driver.waitForTreeExit(binding)
    } catch {
      closed = null
      waited = null
    }
    const expectedExited = [this.active.child, ...this.active.nestedChildren]
    if (
      closed === null ||
      !exactKeys(waited, ['status', 'confirmedExited']) ||
      waited.status !== 'confirmed_empty' ||
      !sameIdentitySet(expectedExited, waited.confirmedExited)
    ) {
      this.markOrphaned('WINDOWS_JOB_PROCESS_TREE_ORPHANED')
      fail(this.reason, 'Windows Job tree exit was not confirmed')
    }
    this.active = null
    this.state = 'stopped'
    this.mode = 'read_write'
    this.reason = null
    return Object.freeze({ status: 'confirmed_exited' })
  }

  async handleHelperCrash(identity) {
    this.assertSupported()
    if (
      this.state !== 'running' ||
      this.active === null ||
      !sameProcessIdentity(identity, this.active.helper)
    ) {
      this.markOrphaned('WINDOWS_JOB_PROCESS_IDENTITY_MISMATCH')
      fail(this.reason, 'Crashed helper identity is not owned')
    }
    const recoveryBinding = frozenCopy({
      runtimeManifestDigest: this.binding.runtimeManifestDigest,
      userDataIdentity: this.binding.userDataIdentity,
      jobIdentity: this.active.jobIdentity,
      helper: this.active.helper,
      child: this.active.child,
      nestedChildren: this.active.nestedChildren
    })
    let recovered
    try {
      recovered = await this.driver.recoverOwnership(recoveryBinding)
    } catch {
      recovered = null
    }
    if (
      !exactKeys(recovered, ['status', 'confirmedEmpty']) ||
      recovered.status !== 'recovered' ||
      recovered.confirmedEmpty !== true
    ) {
      this.markOrphaned('WINDOWS_JOB_PROCESS_TREE_ORPHANED')
      fail(this.reason, 'Crashed helper ownership could not be recovered')
    }
    this.active = null
    this.state = 'stopped'
    this.mode = 'read_write'
    this.reason = null
    return Object.freeze({ status: 'recovered' })
  }
}

export const WindowsJobObjectBridge = Object.freeze({
  async create(binding, driver) {
    validateBinding(binding)
    if (binding.platform !== 'win32') {
      return new BridgeInstance({
        binding,
        driver: null,
        supported: false,
        reason: 'WINDOWS_JOB_OBJECT_UNSUPPORTED_PLATFORM'
      })
    }
    if (!validDriver(driver)) {
      fail('WINDOWS_JOB_OBJECT_DRIVER_INVALID', 'Windows Job Object driver is invalid')
    }
    let receipt
    try {
      receipt = await driver.verifyHelper(
        frozenCopy({ target: 'win32-x64', runtimeManifestDigest: binding.runtimeManifestDigest })
      )
    } catch {
      receipt = null
    }
    if (!validHelperReceipt(receipt, binding.runtimeManifestDigest)) {
      return new BridgeInstance({
        binding,
        driver,
        supported: false,
        reason: 'WINDOWS_JOB_HELPER_UNVERIFIED'
      })
    }
    return new BridgeInstance({ binding, driver, supported: true, reason: null })
  }
})
