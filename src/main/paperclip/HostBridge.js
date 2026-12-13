const METHOD_TO_INTENT = Object.freeze({
  'host.openTerminal': 'terminal.pending',
  'host.openFile': 'file.readonly',
  'host.openReview': 'review.open'
})

export const HOST_BRIDGE_METHODS = METHOD_TO_INTENT

const OWNER_KEYS = Object.freeze(['webContentsId', 'tabId', 'instanceId', 'generation'])
const BASE_REQUIRED_KEYS = Object.freeze(['companyId', 'projectId', 'issueId', 'workspaceId'])
const BASE_OPTIONAL_KEYS = Object.freeze(['runId'])
const METHOD_EXTRA_KEYS = Object.freeze({
  'host.openTerminal': Object.freeze([]),
  'host.openFile': Object.freeze(['fileId']),
  'host.openReview': Object.freeze(['snapshotRequestId'])
})
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

export class HostBridgeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'HostBridgeError'
    this.code = code
  }
}

function fail(code, message) {
  throw new HostBridgeError(code, message)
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

function exactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) return false
  actual.sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

function isId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

function validateOwner(value) {
  if (
    !exactKeys(value, OWNER_KEYS) ||
    !Number.isSafeInteger(value.webContentsId) ||
    value.webContentsId < 1 ||
    !isId(value.tabId) ||
    !isId(value.instanceId) ||
    !Number.isSafeInteger(value.generation) ||
    value.generation < 1
  ) {
    fail('HOST_BRIDGE_INPUT_INVALID', 'Trusted Host owner is invalid')
  }
  return Object.freeze({
    webContentsId: value.webContentsId,
    tabId: value.tabId,
    instanceId: value.instanceId,
    generation: value.generation
  })
}

function validatePayload(method, value) {
  const extra = METHOD_EXTRA_KEYS[method]
  if (extra === undefined || !isPlainObject(value)) {
    fail('HOST_BRIDGE_INPUT_INVALID', 'Host method or payload is invalid')
  }
  const keys = Reflect.ownKeys(value)
  if (keys.some((key) => typeof key !== 'string')) {
    fail('HOST_BRIDGE_INPUT_INVALID', 'Host payload fields are invalid')
  }
  const allowed = new Set([...BASE_REQUIRED_KEYS, ...BASE_OPTIONAL_KEYS, ...extra])
  if (
    BASE_REQUIRED_KEYS.some((key) => !Object.prototype.hasOwnProperty.call(value, key)) ||
    extra.some((key) => !Object.prototype.hasOwnProperty.call(value, key)) ||
    keys.some((key) => !allowed.has(key))
  ) {
    fail('HOST_BRIDGE_INPUT_INVALID', 'Host payload is not closed')
  }
  for (const key of [...BASE_REQUIRED_KEYS, ...extra]) {
    if (!isId(value[key])) fail('HOST_BRIDGE_INPUT_INVALID', 'Host entity ID is invalid')
  }
  if (Object.prototype.hasOwnProperty.call(value, 'runId') && !isId(value.runId)) {
    fail('HOST_BRIDGE_INPUT_INVALID', 'Host run ID is invalid')
  }
  return Object.freeze(Object.fromEntries(keys.map((key) => [key, value[key]])))
}

function validateBinding(binding, entityIds, method) {
  if (!isPlainObject(binding)) {
    fail('HOST_BRIDGE_BINDING_INVALID', 'Workspace binding is unavailable')
  }
  for (const key of BASE_REQUIRED_KEYS) {
    if (binding[key] !== entityIds[key]) {
      fail('HOST_BRIDGE_BINDING_INVALID', 'Workspace binding does not match Host entity IDs')
    }
  }
  if (
    Object.prototype.hasOwnProperty.call(entityIds, 'runId') &&
    binding.runId !== entityIds.runId
  ) {
    fail('HOST_BRIDGE_BINDING_INVALID', 'Run binding does not match Host entity IDs')
  }
  if (!Number.isSafeInteger(binding.workspaceRevision) || binding.workspaceRevision < 0) {
    fail('HOST_BRIDGE_BINDING_INVALID', 'Workspace binding revision is invalid')
  }
  if (
    method === 'host.openFile' &&
    (!isPlainObject(binding.fileAuthority) || binding.fileAuthority.fileId !== entityIds.fileId)
  ) {
    fail('HOST_BRIDGE_BINDING_INVALID', 'File binding does not match Host entity IDs')
  }
  if (
    method === 'host.openReview' &&
    (!isPlainObject(binding.snapshotAuthority) ||
      binding.snapshotAuthority.snapshotRequestId !== entityIds.snapshotRequestId)
  ) {
    fail('HOST_BRIDGE_BINDING_INVALID', 'Snapshot binding does not match Host entity IDs')
  }
  return binding
}

function validateOpaqueId(value, code, label) {
  if (!isId(value)) fail(code, `${label} is invalid`)
  return value
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

export class HostBridge {
  #resolveWorkspaceBinding
  #issueLaunchGrant
  #emitHostIntent
  #createIntentId

  constructor({ resolveWorkspaceBinding, issueLaunchGrant, emitHostIntent, createIntentId }) {
    if (
      typeof resolveWorkspaceBinding !== 'function' ||
      typeof issueLaunchGrant !== 'function' ||
      typeof emitHostIntent !== 'function' ||
      typeof createIntentId !== 'function'
    ) {
      fail('HOST_BRIDGE_INPUT_INVALID', 'Host bridge dependencies are incomplete')
    }
    this.#resolveWorkspaceBinding = resolveWorkspaceBinding
    this.#issueLaunchGrant = issueLaunchGrant
    this.#emitHostIntent = emitHostIntent
    this.#createIntentId = createIntentId
  }

  async handle(input) {
    if (!isPlainObject(input) || !exactKeys(input, ['method', 'payload', 'owner'])) {
      fail('HOST_BRIDGE_INPUT_INVALID', 'Host bridge request is invalid')
    }
    const intentType = METHOD_TO_INTENT[input.method]
    if (intentType === undefined) {
      fail('HOST_BRIDGE_INPUT_INVALID', 'Host method is not supported')
    }
    const owner = validateOwner(input.owner)
    const entityIds = validatePayload(input.method, input.payload)
    const workspaceBinding = validateBinding(
      await this.#resolveWorkspaceBinding({ ...entityIds }),
      entityIds,
      input.method
    )
    const intentId = validateOpaqueId(
      await this.#createIntentId(),
      'HOST_BRIDGE_GRANT_INVALID',
      'Host intent ID'
    )
    const launchGrantId = validateOpaqueId(
      await this.#issueLaunchGrant({
        intent: intentType,
        intentId,
        owner,
        entityIds,
        workspaceBinding
      }),
      'HOST_BRIDGE_GRANT_INVALID',
      'Host launch grant ID'
    )
    const intent = deepFreeze({
      schemaVersion: 1,
      intentId,
      intent: intentType,
      launchGrantId,
      entityIds: { ...entityIds }
    })
    await this.#emitHostIntent(intent, owner)
    return intent
  }
}
