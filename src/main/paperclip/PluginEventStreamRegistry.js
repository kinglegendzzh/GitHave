import protocol from '../security/paperclipWorldProtocol.js'

const {
  ProtocolError,
  utf8ByteLength,
  validateMethodPayload,
  validateSchema,
  verifyOperationAuthority
} = protocol

const CONTEXT_KEYS = Object.freeze(['generation', 'instanceId', 'sessionId'])
const HANDLER_KEYS = Object.freeze(['sendControl', 'sendEvent'])
const PLUGIN_AUTHORITY_KEYS = Object.freeze(['runtimeLock', 'runtimeManifest', 'sourceLock'])
const REQUEST_KEYS = Object.freeze([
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
const SOURCE_KEYS = Object.freeze(['close', 'setHandlers'])
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/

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

function normalizedRelativePath(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.includes('\0') &&
    !value.includes('\\') &&
    !value.startsWith('/') &&
    !/^[A-Za-z]:/u.test(value) &&
    value !== '.' &&
    !value.startsWith('../') &&
    !value.includes('/../') &&
    !value.includes('//')
  )
}

function validatePluginModule(module, moduleIds) {
  if (
    !hasExactKeys(module, ['dependencies', 'moduleId', 'sha256', 'size']) ||
    !normalizedRelativePath(module.moduleId) ||
    !SHA256_PATTERN.test(module.sha256) ||
    !Number.isSafeInteger(module.size) ||
    module.size < 1 ||
    !Array.isArray(module.dependencies) ||
    module.dependencies.some((dependency) => !normalizedRelativePath(dependency)) ||
    new Set(module.dependencies).size !== module.dependencies.length
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  moduleIds.push(module.moduleId)
}

function validatePluginRecord(plugin) {
  if (
    !hasExactKeys(plugin, [
      'arch',
      'closure',
      'executionSurface',
      'id',
      'license',
      'platform',
      'provenance',
      'sourceLockEntry',
      'version'
    ]) ||
    !IDENTIFIER_PATTERN.test(plugin.id) ||
    !VERSION_PATTERN.test(plugin.version) ||
    plugin.executionSurface !== 'server' ||
    plugin.sourceLockEntry !== `${plugin.id}@${plugin.version}` ||
    typeof plugin.platform !== 'string' ||
    plugin.platform.length === 0 ||
    typeof plugin.arch !== 'string' ||
    plugin.arch.length === 0 ||
    typeof plugin.license !== 'string' ||
    plugin.license.length === 0 ||
    typeof plugin.provenance !== 'string' ||
    plugin.provenance.length < 16 ||
    !isPlainObject(plugin.closure)
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }

  const singleFile = plugin.closure.format === 'single-file-esm-v1'
  const moduleGraph = plugin.closure.format === 'module-graph-v1'
  const closureKeys = singleFile
    ? ['digest', 'format', 'modules']
    : ['digest', 'format', 'loader', 'modules']
  if (
    (!singleFile && !moduleGraph) ||
    !hasExactKeys(plugin.closure, closureKeys) ||
    !SHA256_PATTERN.test(plugin.closure.digest) ||
    !Array.isArray(plugin.closure.modules) ||
    plugin.closure.modules.length === 0
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  if (
    moduleGraph &&
    (!hasExactKeys(plugin.closure.loader, ['sha256', 'version']) ||
      plugin.closure.loader.version !== 'githave-content-addressed-esm-v1' ||
      !SHA256_PATTERN.test(plugin.closure.loader.sha256))
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }

  const moduleIds = []
  for (const module of plugin.closure.modules) validatePluginModule(module, moduleIds)
  if (
    new Set(moduleIds).size !== moduleIds.length ||
    [...moduleIds].sort().some((moduleId, index) => moduleId !== moduleIds[index])
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  const moduleIdSet = new Set(moduleIds)
  if (
    plugin.closure.modules.some((module) =>
      module.dependencies.some((dependency) => !moduleIdSet.has(dependency))
    ) ||
    (singleFile &&
      (plugin.closure.modules.length !== 1 || plugin.closure.modules[0].dependencies.length !== 0))
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function validatePluginAuthority(authority) {
  if (
    !hasExactKeys(authority, PLUGIN_AUTHORITY_KEYS) ||
    !Array.isArray(authority.sourceLock) ||
    !Array.isArray(authority.runtimeLock) ||
    !Array.isArray(authority.runtimeManifest) ||
    JSON.stringify(authority.sourceLock) !== JSON.stringify(authority.runtimeLock) ||
    JSON.stringify(authority.sourceLock) !== JSON.stringify(authority.runtimeManifest)
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  const identities = new Set()
  for (const plugin of authority.sourceLock) {
    validatePluginRecord(plugin)
    const identity = `${plugin.id}@${plugin.version}`
    if (identities.has(identity)) fail('BUNDLE_INTEGRITY_FAILED')
    identities.add(identity)
  }
  return new Map(authority.sourceLock.map((plugin) => [plugin.id, deepFreeze(plugin)]))
}

function validateOptions(options) {
  if (
    !hasExactKeys(options, [
      'cancelReconnect',
      'connectEventSource',
      'defaultRetryMs',
      'manifest',
      'maxRetryMs',
      'maxSubscriptions',
      'operationAuthority',
      'pluginAuthority',
      'scheduleReconnect'
    ]) ||
    !isPlainObject(options.manifest) ||
    !isPlainObject(options.operationAuthority) ||
    typeof options.connectEventSource !== 'function' ||
    typeof options.scheduleReconnect !== 'function' ||
    typeof options.cancelReconnect !== 'function' ||
    !Number.isSafeInteger(options.defaultRetryMs) ||
    options.defaultRetryMs < 0 ||
    !Number.isSafeInteger(options.maxRetryMs) ||
    options.maxRetryMs < options.defaultRetryMs ||
    options.maxRetryMs > 300_000 ||
    !Number.isSafeInteger(options.maxSubscriptions) ||
    options.maxSubscriptions < 1 ||
    options.maxSubscriptions > 4096
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function validateContext(context) {
  if (
    !hasExactKeys(context, CONTEXT_KEYS) ||
    !Number.isSafeInteger(context.generation) ||
    !IDENTIFIER_PATTERN.test(context.instanceId) ||
    !IDENTIFIER_PATTERN.test(context.sessionId)
  ) {
    fail()
  }
}

function validateRequest(packet, context) {
  validateContext(context)
  if (
    !hasExactKeys(packet, REQUEST_KEYS) ||
    packet.kind !== 'request' ||
    packet.method !== 'transport.subscribePlugin' ||
    packet.generation !== context.generation ||
    packet.instanceId !== context.instanceId ||
    !IDENTIFIER_PATTERN.test(packet.requestId) ||
    !Number.isSafeInteger(packet.deadlineMs)
  ) {
    fail()
  }
}

function validateHandlers(handlers) {
  if (
    !hasExactKeys(handlers, HANDLER_KEYS) ||
    typeof handlers.sendControl !== 'function' ||
    typeof handlers.sendEvent !== 'function'
  ) {
    fail()
  }
}

function validateOperation(operation) {
  if (
    !isPlainObject(operation) ||
    operation.capabilityMethod !== 'transport.subscribePlugin' ||
    operation.stream !== 'sse' ||
    typeof operation.eventSchemaId !== 'string' ||
    operation.responseSchemaId !== null ||
    !Array.isArray(operation.idBindings) ||
    operation.idBindings.length !== 2 ||
    operation.idBindings[0] !== 'pluginId' ||
    operation.idBindings[1] !== 'streamId' ||
    !isPlainObject(operation.mainTarget) ||
    operation.mainTarget.method !== 'GET' ||
    operation.mainTarget.pathTemplate !== '/plugins/{pluginId}/bridge/stream/{streamId}' ||
    !Number.isSafeInteger(operation.maxFrameBytes) ||
    operation.maxFrameBytes < 1
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function validateSource(source) {
  if (
    !hasExactKeys(source, SOURCE_KEYS) ||
    typeof source.close !== 'function' ||
    typeof source.setHandlers !== 'function'
  ) {
    fail()
  }
}

function decodeChunk(decoder, chunk) {
  if (typeof chunk === 'string') return chunk
  if (!(chunk instanceof Uint8Array)) fail()
  return decoder.decode(chunk, { stream: true })
}

function parseFrame(frame, state) {
  const data = []
  let nextId = state.lastEventId
  let nextRetry = state.retryMs
  for (const line of frame.split('\n')) {
    if (line === '' || line.startsWith(':')) continue
    const separator = line.indexOf(':')
    const field = separator === -1 ? line : line.slice(0, separator)
    let value = separator === -1 ? '' : line.slice(separator + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') data.push(value)
    if (field === 'id' && !value.includes('\0') && utf8ByteLength(value) <= 256) nextId = value
    if (field === 'retry' && /^\d+$/u.test(value)) {
      const retry = Number(value)
      if (Number.isSafeInteger(retry)) nextRetry = retry
    }
  }
  state.lastEventId = nextId
  state.retryMs = nextRetry
  if (data.length === 0) return null
  return Object.freeze({ data: data.join('\n'), id: nextId, retryMs: nextRetry })
}

export function createSseFrameParser({ maxFrameBytes, defaultRetryMs }) {
  if (
    !Number.isSafeInteger(maxFrameBytes) ||
    maxFrameBytes < 1 ||
    !Number.isSafeInteger(defaultRetryMs) ||
    defaultRetryMs < 0
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const state = {
    buffer: '',
    lastEventId: null,
    retryMs: defaultRetryMs
  }
  return Object.freeze({
    disconnect() {
      const partial = state.buffer.length !== 0
      state.buffer = ''
      if (!partial) return null
      return Object.freeze({
        kind: 'reconcile_required',
        lastEventId: state.lastEventId,
        reason: 'partial_sse_frame'
      })
    },
    push(chunk) {
      try {
        state.buffer = `${state.buffer}${decodeChunk(decoder, chunk)}`.replace(/\r\n|\r/gu, '\n')
      } catch {
        fail()
      }
      const events = []
      let delimiter = state.buffer.indexOf('\n\n')
      while (delimiter !== -1) {
        const frame = state.buffer.slice(0, delimiter)
        state.buffer = state.buffer.slice(delimiter + 2)
        if (utf8ByteLength(frame) > maxFrameBytes) fail('PAYLOAD_TOO_LARGE')
        const event = parseFrame(frame, state)
        if (event) events.push(event)
        delimiter = state.buffer.indexOf('\n\n')
      }
      if (utf8ByteLength(state.buffer) > maxFrameBytes) fail('PAYLOAD_TOO_LARGE')
      return Object.freeze(events)
    },
    snapshot() {
      return Object.freeze({
        bufferedBytes: utf8ByteLength(state.buffer),
        lastEventId: state.lastEventId,
        retryMs: state.retryMs
      })
    }
  })
}

export class PluginEventStreamRegistry {
  #authority
  #cancelReconnect
  #capacity
  #connectEventSource
  #defaultRetryMs
  #definitions
  #enabledOperationIds
  #manifest
  #maxRetryMs
  #operations
  #plugins
  #scheduleReconnect
  #subscriptions = new Map()

  constructor(options) {
    validateOptions(options)
    this.#manifest = deepFreeze(structuredClone(options.manifest))
    this.#authority = deepFreeze(structuredClone(options.operationAuthority))
    const receipt = verifyOperationAuthority(this.#manifest, this.#authority)
    this.#enabledOperationIds = new Set(receipt.operationIds)
    this.#operations = new Map(
      this.#authority.catalog.operations.map((operation) => [operation.operationId, operation])
    )
    this.#definitions = this.#authority.registry.definitions
    this.#plugins = validatePluginAuthority(structuredClone(options.pluginAuthority))
    this.#connectEventSource = options.connectEventSource
    this.#scheduleReconnect = options.scheduleReconnect
    this.#cancelReconnect = options.cancelReconnect
    this.#defaultRetryMs = options.defaultRetryMs
    this.#maxRetryMs = options.maxRetryMs
    this.#capacity = options.maxSubscriptions
  }

  subscribe(packet, context, handlers) {
    validateRequest(packet, context)
    validateHandlers(handlers)
    validateMethodPayload(this.#manifest, packet.method, packet.payload, this.#authority)
    if (this.#subscriptions.size >= this.#capacity || this.#subscriptions.has(packet.requestId)) {
      fail()
    }
    const operationId = packet.payload.operationId
    if (!this.#enabledOperationIds.has(operationId)) fail('UNKNOWN_METHOD')
    const operation = this.#operations.get(operationId)
    validateOperation(operation)
    const { pluginId, streamId } = packet.payload.input
    if (!this.#plugins.has(pluginId)) fail('UNKNOWN_METHOD')

    const entry = {
      disposed: false,
      generation: context.generation,
      handlers,
      instanceId: context.instanceId,
      operation,
      parser: createSseFrameParser({
        defaultRetryMs: this.#defaultRetryMs,
        maxFrameBytes: operation.maxFrameBytes
      }),
      pluginId,
      reconnectTaskId: null,
      requestId: packet.requestId,
      sessionId: context.sessionId,
      source: null,
      streamId
    }
    this.#subscriptions.set(entry.requestId, entry)
    try {
      this.#connect(entry)
    } catch (error) {
      this.#subscriptions.delete(entry.requestId)
      throw error
    }

    return Object.freeze({
      dispose: () => this.#dispose(entry),
      response: Object.freeze({ accepted: true })
    })
  }

  snapshot() {
    let reconnectingSubscriptions = 0
    for (const entry of this.#subscriptions.values()) {
      if (entry.reconnectTaskId !== null) reconnectingSubscriptions += 1
    }
    return Object.freeze({
      schemaVersion: 1,
      activeSubscriptions: this.#subscriptions.size,
      reconnectingSubscriptions
    })
  }

  #connect(entry) {
    if (entry.disposed || this.#subscriptions.get(entry.requestId) !== entry) return
    const snapshot = entry.parser.snapshot()
    const descriptor = Object.freeze({
      operationId: entry.operation.operationId,
      pluginId: entry.pluginId,
      streamId: entry.streamId,
      method: entry.operation.mainTarget.method,
      path: entry.operation.mainTarget.pathTemplate
        .replace('{pluginId}', encodeURIComponent(entry.pluginId))
        .replace('{streamId}', encodeURIComponent(entry.streamId)),
      lastEventId: snapshot.lastEventId
    })
    const source = this.#connectEventSource(descriptor)
    validateSource(source)
    entry.source = source
    source.setHandlers(
      Object.freeze({
        onBytes: (bytes) => this.#handleBytes(entry, source, bytes),
        onClose: () => this.#handleClose(entry, source),
        onOpen: () => this.#handleOpen(entry, source)
      })
    )
  }

  #dispose(entry) {
    if (entry.disposed) return
    entry.disposed = true
    if (this.#subscriptions.get(entry.requestId) === entry) {
      this.#subscriptions.delete(entry.requestId)
    }
    if (entry.reconnectTaskId !== null) {
      this.#cancelReconnect(entry.reconnectTaskId)
      entry.reconnectTaskId = null
    }
    const source = entry.source
    entry.source = null
    if (source) source.close('owner-dispose')
  }

  #handleBytes(entry, source, bytes) {
    if (entry.disposed || entry.source !== source) return
    let frames
    try {
      frames = entry.parser.push(bytes)
    } catch {
      source.close('invalid-event')
      this.#handleClose(entry, source)
      return
    }
    for (const frame of frames) {
      let event
      try {
        event = JSON.parse(frame.data)
        const schema = this.#definitions[entry.operation.eventSchemaId]
        if (!schema) fail('BUNDLE_INTEGRITY_FAILED')
        validateSchema(schema, event, 0, this.#definitions)
        if (
          frame.id === null ||
          event.eventId !== frame.id ||
          utf8ByteLength(event) > entry.operation.maxFrameBytes
        ) {
          fail()
        }
      } catch {
        source.close('invalid-event')
        this.#handleClose(entry, source)
        return
      }
      try {
        entry.handlers.sendEvent(
          Object.freeze({
            kind: 'event',
            eventId: event.eventId,
            eventType: entry.operation.operationId,
            instanceId: entry.instanceId,
            payload: deepFreeze(structuredClone(event))
          })
        )
      } catch {
        this.#dispose(entry)
        return
      }
    }
  }

  #handleOpen(entry, source) {
    if (entry.disposed || entry.source !== source) return
    if (entry.reconnectTaskId !== null) {
      this.#cancelReconnect(entry.reconnectTaskId)
      entry.reconnectTaskId = null
    }
  }

  #handleClose(entry, source) {
    if (entry.disposed || entry.source !== source) return
    entry.source = null
    const reconciliation = entry.parser.disconnect()
    if (reconciliation) {
      try {
        entry.handlers.sendControl(
          Object.freeze({
            kind: reconciliation.kind,
            pluginId: entry.pluginId,
            streamId: entry.streamId,
            reason: reconciliation.reason
          })
        )
      } catch {
        this.#dispose(entry)
        return
      }
    }
    this.#schedule(entry)
  }

  #schedule(entry) {
    if (
      entry.disposed ||
      this.#subscriptions.get(entry.requestId) !== entry ||
      entry.reconnectTaskId !== null
    ) {
      return
    }
    const delayMs = Math.min(entry.parser.snapshot().retryMs, this.#maxRetryMs)
    entry.reconnectTaskId = this.#scheduleReconnect(async () => {
      entry.reconnectTaskId = null
      if (entry.disposed || this.#subscriptions.get(entry.requestId) !== entry) return
      try {
        this.#connect(entry)
      } catch {
        this.#schedule(entry)
      }
    }, delayMs)
  }
}
