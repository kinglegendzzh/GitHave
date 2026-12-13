const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const ADAPTER_STATUSES = new Set(['available', 'unavailable', 'not_applicable', 'unknown'])
const RUNTIME_STATUSES = new Set([
  'embedded',
  'installed',
  'absent',
  'external_adopted',
  'repair_required',
  'unsupported',
  'unknown'
])
const AUTH_STATUSES = new Set(['authenticated', 'required', 'not_required', 'unknown'])
const HEALTH_STATUSES = new Set(['ready', 'degraded', 'failed', 'unchecked', 'unknown'])
const UPDATE_STATUSES = new Set([
  'current',
  'available',
  'rollback_available',
  'blocked',
  'not_applicable',
  'unknown'
])

export class ToolchainStatusError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ToolchainStatusError'
    this.code = code
  }
}

function fail(message) {
  throw new ToolchainStatusError('TOOLCHAIN_STATUS_INVALID', message)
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

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail(`${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(`${label} has unknown or missing fields`)
  }
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function validateFacts(facts) {
  exactKeys(
    facts,
    [
      'adapterStatus',
      'runtimeStatus',
      'authStatus',
      'healthStatus',
      'updateStatus',
      'installedReceiptDigest',
      'observedReceiptDigest',
      'activeLeaseCount'
    ],
    'toolchain facts'
  )
  if (
    !ADAPTER_STATUSES.has(facts.adapterStatus) ||
    !RUNTIME_STATUSES.has(facts.runtimeStatus) ||
    !AUTH_STATUSES.has(facts.authStatus) ||
    !HEALTH_STATUSES.has(facts.healthStatus) ||
    !UPDATE_STATUSES.has(facts.updateStatus) ||
    !Number.isSafeInteger(facts.activeLeaseCount) ||
    facts.activeLeaseCount < 0
  ) {
    fail('Toolchain facts contain an unsupported state')
  }
  for (const value of [facts.installedReceiptDigest, facts.observedReceiptDigest]) {
    if (value !== null && (typeof value !== 'string' || !SHA256_PATTERN.test(value))) {
      fail('Toolchain receipt digest is invalid')
    }
  }
  if ((facts.installedReceiptDigest === null) !== (facts.observedReceiptDigest === null)) {
    fail('Toolchain receipt evidence is incomplete')
  }
}

function deriveReady(dimensions) {
  return (
    ['available', 'not_applicable'].includes(dimensions.adapterStatus) &&
    ['embedded', 'installed', 'external_adopted'].includes(dimensions.runtimeStatus) &&
    ['authenticated', 'not_required'].includes(dimensions.authStatus) &&
    dimensions.healthStatus === 'ready'
  )
}

function deriveActions(selection, dimensions, activeLeaseCount, receiptDrift) {
  if (activeLeaseCount > 0) return ['verify']
  if (receiptDrift || dimensions.runtimeStatus === 'repair_required') {
    return ['repair', 'uninstall_preserve_data', 'purge']
  }
  if (dimensions.runtimeStatus === 'absent') {
    return selection.platform.availability === 'locked_assets' ? ['install'] : []
  }
  if (dimensions.runtimeStatus === 'external_adopted') {
    return selection.platform.availability === 'locked_assets'
      ? ['verify', 'install_managed']
      : ['verify']
  }
  if (dimensions.runtimeStatus === 'unsupported' || dimensions.runtimeStatus === 'unknown') {
    return []
  }
  const actions = ['verify']
  if (dimensions.authStatus === 'required') actions.push('login')
  if (dimensions.healthStatus === 'failed' || dimensions.healthStatus === 'degraded') {
    actions.push('repair')
  }
  if (dimensions.updateStatus === 'available') actions.push('update')
  if (dimensions.updateStatus === 'rollback_available') actions.push('rollback')
  if (selection.tool.delivery === 'managed_private') {
    actions.push('uninstall_preserve_data', 'purge')
  }
  return actions
}

function deriveReason(selection, facts, dimensions, receiptDrift) {
  if (facts.activeLeaseCount > 0) return 'toolchain.in_use'
  if (receiptDrift) return 'toolchain.receipt_drift'
  if (selection.platform.availability === 'lock_pending') return 'toolchain.lock_pending'
  if (selection.platform.availability === 'unsupported') return 'toolchain.unsupported'
  if (dimensions.adapterStatus === 'unavailable') return 'toolchain.adapter_unavailable'
  if (dimensions.authStatus === 'required') return 'toolchain.auth_required'
  if (dimensions.healthStatus === 'failed') return 'toolchain.health_failed'
  if (dimensions.runtimeStatus === 'absent') return 'toolchain.runtime_absent'
  if (deriveReady(dimensions)) return null
  return 'toolchain.not_ready'
}

export function projectToolchainStatus(registry, input) {
  if (registry === null || typeof registry !== 'object' || typeof registry.select !== 'function') {
    fail('A verified registry is required')
  }
  exactKeys(input, ['toolId', 'platformId', 'facts'], 'toolchain projection input')
  validateFacts(input.facts)
  const selection = registry.select(input.toolId, input.platformId)
  const receiptDrift =
    input.facts.installedReceiptDigest !== null &&
    input.facts.installedReceiptDigest !== input.facts.observedReceiptDigest
  const dimensions = {
    adapterStatus: input.facts.adapterStatus,
    runtimeStatus: receiptDrift ? 'repair_required' : input.facts.runtimeStatus,
    authStatus: input.facts.authStatus,
    healthStatus: receiptDrift ? 'failed' : input.facts.healthStatus,
    updateStatus: receiptDrift ? 'blocked' : input.facts.updateStatus
  }
  const ready = deriveReady(dimensions)
  const allowedActions = deriveActions(
    selection,
    dimensions,
    input.facts.activeLeaseCount,
    receiptDrift
  )
  return deepFreeze({
    toolId: input.toolId,
    platformId: input.platformId,
    registryDigest: selection.registryDigest,
    dimensions,
    ready,
    allowedActions,
    reasonCode: deriveReason(selection, input.facts, dimensions, receiptDrift),
    activeLeaseCount: input.facts.activeLeaseCount,
    source: selection.tool.delivery
  })
}
