import protocol from '../security/paperclipWorldProtocol.js'

const {
  ProtocolError,
  utf8ByteLength,
  validateMethodPayload,
  validateSchema,
  verifyOperationAuthority
} = protocol

const HTTP_METHODS = new Set(['DELETE', 'GET', 'PATCH', 'POST', 'PUT'])
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/
const CONTEXT_KEYS = Object.freeze(['generation', 'instanceId', 'sessionId', 'signal'])
const PACKET_KEYS = Object.freeze([
  'deadlineMs',
  'generation',
  'instanceId',
  'kind',
  'method',
  'payload',
  'protocolVersion',
  'requestId',
  'sequence'
])

function fail(code = 'INVALID_MESSAGE') {
  throw new ProtocolError(code)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const keys = Reflect.ownKeys(value)
  if (keys.some((key) => typeof key !== 'string')) return false
  return (
    keys.length === expected.length &&
    [...keys].sort().every((key, index) => key === expected[index])
  )
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function validateConstructorOptions(options) {
  if (!isPlainObject(options)) fail('BUNDLE_INTEGRITY_FAILED')
  if (
    !isPlainObject(options.manifest) ||
    !isPlainObject(options.operationAuthority) ||
    options.manager === null ||
    (typeof options.manager !== 'object' && typeof options.manager !== 'function') ||
    typeof options.manager.ensureReady !== 'function' ||
    typeof options.requestUpstream !== 'function' ||
    !Number.isSafeInteger(options.maxActiveHandles) ||
    options.maxActiveHandles < 1 ||
    options.maxActiveHandles > 1024
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function assertAcceptedRequest(packet, context) {
  if (!hasExactKeys(packet, PACKET_KEYS) || !hasExactKeys(context, CONTEXT_KEYS)) {
    fail()
  }
  if (
    packet.kind !== 'request' ||
    packet.method !== 'transport.request' ||
    packet.generation !== context.generation ||
    packet.instanceId !== context.instanceId ||
    !Number.isSafeInteger(packet.deadlineMs) ||
    !IDENTIFIER_PATTERN.test(context.instanceId) ||
    !IDENTIFIER_PATTERN.test(context.sessionId) ||
    !(context.signal instanceof AbortSignal)
  ) {
    fail()
  }
}

function assertOperationTarget(operation) {
  if (
    !isPlainObject(operation) ||
    operation.capabilityMethod !== 'transport.request' ||
    operation.stream !== 'none' ||
    typeof operation.responseSchemaId !== 'string' ||
    !isPlainObject(operation.mainTarget) ||
    !HTTP_METHODS.has(operation.mainTarget.method) ||
    typeof operation.mainTarget.pathTemplate !== 'string' ||
    !operation.mainTarget.pathTemplate.startsWith('/') ||
    operation.mainTarget.pathTemplate.includes('://') ||
    !Array.isArray(operation.idBindings) ||
    operation.idBindings.some(
      (binding) => typeof binding !== 'string' || !IDENTIFIER_PATTERN.test(binding)
    )
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function renderTarget(operation, input) {
  assertOperationTarget(operation)
  const bindingSet = new Set(operation.idBindings)
  if (bindingSet.size !== operation.idBindings.length) fail('BUNDLE_INTEGRITY_FAILED')

  let targetPath = operation.mainTarget.pathTemplate
  const placeholders = [...targetPath.matchAll(/\{([^{}]+)\}/gu)].map((match) => match[1])
  if (
    placeholders.length !== bindingSet.size ||
    placeholders.some((placeholder) => !bindingSet.has(placeholder))
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  for (const binding of operation.idBindings) {
    const value = input[binding]
    if (typeof value !== 'string' || !IDENTIFIER_PATTERN.test(value)) fail('INVALID_PAYLOAD')
    targetPath = targetPath.replace(`{${binding}}`, encodeURIComponent(value))
  }
  if (/[{}]/u.test(targetPath)) fail('BUNDLE_INTEGRITY_FAILED')

  const bodyEntries = Object.entries(input).filter(([key]) => !bindingSet.has(key))
  if (operation.mainTarget.method === 'GET') {
    const query = new URLSearchParams()
    for (const [key, value] of bodyEntries.sort(([left], [right]) => left.localeCompare(right))) {
      if (typeof value !== 'string') fail('INVALID_PAYLOAD')
      query.append(key, value)
    }
    const queryString = query.toString()
    if (queryString.length > 0) targetPath = `${targetPath}?${queryString}`
    return { body: null, path: targetPath }
  }
  return {
    body: deepFreeze(Object.fromEntries(structuredClone(bodyEntries))),
    path: targetPath
  }
}

function validateReadyStatus(status) {
  if (!isPlainObject(status) || status.state !== 'ready' || status.mode !== 'read_write') {
    fail('INVALID_MESSAGE')
  }
}

function validateUpstreamHandle(handle) {
  if (
    !hasExactKeys(handle, ['cancel', 'response']) ||
    typeof handle.cancel !== 'function' ||
    handle.response === null ||
    (typeof handle.response !== 'object' && typeof handle.response !== 'function') ||
    typeof handle.response.then !== 'function'
  ) {
    fail('INVALID_MESSAGE')
  }
}

function abortReason(signal) {
  return signal.reason instanceof Error ? signal.reason : new ProtocolError('PORT_CLOSED')
}

export class PaperclipTransport {
  #activeHandles = new Set()
  #authority
  #capacity
  #definitions
  #enabledOperationIds
  #manager
  #manifest
  #operations
  #requestUpstream

  constructor(options) {
    validateConstructorOptions(options)
    this.#manifest = deepFreeze(structuredClone(options.manifest))
    this.#authority = deepFreeze(structuredClone(options.operationAuthority))
    const receipt = verifyOperationAuthority(this.#manifest, this.#authority)
    this.#enabledOperationIds = new Set(receipt.operationIds)
    this.#operations = new Map(
      this.#authority.catalog.operations.map((operation) => [operation.operationId, operation])
    )
    this.#definitions = this.#authority.registry.definitions
    this.#manager = options.manager
    this.#requestUpstream = options.requestUpstream
    this.#capacity = options.maxActiveHandles
  }

  async request(packet, context) {
    assertAcceptedRequest(packet, context)
    validateMethodPayload(this.#manifest, packet.method, packet.payload, this.#authority)
    const operationId = packet.payload.operationId
    if (!this.#enabledOperationIds.has(operationId)) fail('UNKNOWN_METHOD')
    const operation = this.#operations.get(operationId)
    assertOperationTarget(operation)
    if (context.signal.aborted) throw abortReason(context.signal)

    const readyStatus = await this.#manager.ensureReady()
    validateReadyStatus(readyStatus)
    if (context.signal.aborted) throw abortReason(context.signal)
    if (this.#activeHandles.size >= this.#capacity) fail('INVALID_MESSAGE')

    const target = renderTarget(operation, packet.payload.input)
    const descriptor = Object.freeze({
      operationId,
      method: operation.mainTarget.method,
      path: target.path,
      body: target.body,
      deadlineMs: packet.deadlineMs,
      signal: context.signal
    })
    const record = { cancel: null }
    const release = () => {
      this.#activeHandles.delete(record)
    }
    const cancel = () => {
      const wasActive = this.#activeHandles.delete(record)
      if (!wasActive || record.cancel === null) return
      try {
        record.cancel(abortReason(context.signal))
      } catch {
        // The 009 lifetime is already terminal; a driver cannot retain authority by throwing.
      }
    }

    this.#activeHandles.add(record)
    context.signal.addEventListener('abort', cancel, { once: true })
    try {
      const handle = this.#requestUpstream(descriptor)
      validateUpstreamHandle(handle)
      record.cancel = handle.cancel.bind(handle)
      if (context.signal.aborted) {
        cancel()
        throw abortReason(context.signal)
      }
      const response = await handle.response
      if (context.signal.aborted) throw abortReason(context.signal)
      const responseSchema = this.#definitions[operation.responseSchemaId]
      if (!responseSchema) fail('BUNDLE_INTEGRITY_FAILED')
      validateSchema(responseSchema, response, 0, this.#definitions)
      if (utf8ByteLength(response) > operation.maxResponseBytes) fail('PAYLOAD_TOO_LARGE')
      return response
    } finally {
      context.signal.removeEventListener('abort', cancel)
      release()
    }
  }

  snapshot() {
    return Object.freeze({
      schemaVersion: 1,
      activeHandles: this.#activeHandles.size,
      capacity: this.#capacity
    })
  }
}
