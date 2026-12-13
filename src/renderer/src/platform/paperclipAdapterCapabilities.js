const SNAPSHOT_KEYS = Object.freeze(['schemaVersion', 'registryRevision', 'adapters'])
const ADAPTER_KEYS = Object.freeze([
  'adapterId',
  'displayName',
  'integrationClass',
  'compatibilityStatus',
  'capabilities'
])
const CAPABILITY_KEYS = Object.freeze([
  'managedRun',
  'workspace',
  'file',
  'review',
  'skills',
  'hand',
  'boardChat'
])
const INTEGRATION_CLASSES = new Set(['managed', 'upstream_passthrough'])
const COMPATIBILITY_STATUSES = new Set([
  'verified',
  'external_prerequisite',
  'partial',
  'unknown',
  'unsupported'
])
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

export class AdapterCapabilitySnapshotError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AdapterCapabilitySnapshotError'
    this.code = code
  }
}

function fail(message) {
  throw new AdapterCapabilitySnapshotError('ADAPTER_CAPABILITY_SNAPSHOT_INVALID', message)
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

function assertExactKeys(value, expected) {
  if (!isPlainObject(value)) fail('Capability data must be a closed object')
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) fail('Capability field is invalid')
  actual.sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('Capability data has unknown or missing fields')
  }
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function immutableClone(value) {
  return deepFreeze(structuredClone(value))
}

function validateCapabilities(value, integrationClass) {
  assertExactKeys(value, CAPABILITY_KEYS)
  if (CAPABILITY_KEYS.some((key) => typeof value[key] !== 'boolean')) {
    fail('Capability visibility must be boolean')
  }
  if (value.hand !== false || value.boardChat !== false) {
    fail('Hand and Board Chat are outside the embedded policy')
  }
  if (integrationClass === 'upstream_passthrough' && value.managedRun !== false) {
    fail('Upstream passthrough cannot claim a managed run')
  }
  return Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, value[key]]))
}

function validateAdapter(value) {
  assertExactKeys(value, ADAPTER_KEYS)
  if (typeof value.adapterId !== 'string' || !ID_PATTERN.test(value.adapterId)) {
    fail('Adapter ID is invalid')
  }
  if (
    typeof value.displayName !== 'string' ||
    value.displayName.length === 0 ||
    value.displayName.length > 256 ||
    value.displayName.includes('\0')
  ) {
    fail('Adapter display name is invalid')
  }
  if (!INTEGRATION_CLASSES.has(value.integrationClass)) {
    fail('Adapter integration class is invalid')
  }
  if (!COMPATIBILITY_STATUSES.has(value.compatibilityStatus)) {
    fail('Adapter compatibility status is invalid')
  }
  return {
    adapterId: value.adapterId,
    displayName: value.displayName,
    integrationClass: value.integrationClass,
    compatibilityStatus: value.compatibilityStatus,
    capabilities: validateCapabilities(value.capabilities, value.integrationClass)
  }
}

export function validateAdapterCapabilityRegistrySnapshot(value) {
  assertExactKeys(value, SNAPSHOT_KEYS)
  if (
    value.schemaVersion !== 1 ||
    !Number.isSafeInteger(value.registryRevision) ||
    value.registryRevision < 1 ||
    !Array.isArray(value.adapters) ||
    value.adapters.length > 256
  ) {
    fail('Adapter registry header is invalid')
  }
  const adapters = value.adapters.map(validateAdapter)
  const ids = new Set()
  for (const adapter of adapters) {
    if (ids.has(adapter.adapterId)) fail('Adapter ID is duplicated')
    ids.add(adapter.adapterId)
  }
  adapters.sort((left, right) => compareCodePoints(left.adapterId, right.adapterId))
  return immutableClone({
    schemaVersion: 1,
    registryRevision: value.registryRevision,
    adapters
  })
}

function unknownResult(adapterId) {
  return immutableClone({
    adapterId,
    displayName: 'Unknown adapter',
    integrationLabel: 'unknown',
    compatibilityStatus: 'unknown',
    visibility: {
      managedRun: false,
      workspace: false,
      file: false,
      review: false,
      skills: false,
      hand: false,
      boardChat: false
    }
  })
}

export function resolvePaperclipAdapterCapabilities(snapshotInput, adapterId) {
  if (typeof adapterId !== 'string' || !ID_PATTERN.test(adapterId)) {
    fail('Adapter lookup ID is invalid')
  }
  const snapshot = validateAdapterCapabilityRegistrySnapshot(snapshotInput)
  const adapter = snapshot.adapters.find((entry) => entry.adapterId === adapterId)
  if (!adapter) return unknownResult(adapterId)
  const integrationLabel = adapter.integrationClass === 'managed'
    ? adapter.compatibilityStatus === 'verified'
      ? 'managed'
      : `managed_${adapter.compatibilityStatus}`
    : 'upstream_passthrough'
  return immutableClone({
    adapterId: adapter.adapterId,
    displayName: adapter.displayName,
    integrationLabel,
    compatibilityStatus: adapter.compatibilityStatus,
    visibility: adapter.capabilities
  })
}
