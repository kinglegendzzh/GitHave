import protocol from '../security/paperclipWorldProtocol.js'

const {
  ProtocolError,
  utf8ByteLength,
  validateMethodPayload,
  validateSchema,
  verifyOperationAuthority
} = protocol

const CONTEXT_KEYS = Object.freeze(['generation', 'instanceId', 'sessionId'])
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
const HANDLER_KEYS = Object.freeze(['sendControl', 'sendEvent'])
const SOCKET_KEYS = Object.freeze(['close', 'ping', 'setHandlers'])
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/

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

function validateOptions(options) {
  if (
    !isPlainObject(options) ||
    !isPlainObject(options.manifest) ||
    !isPlainObject(options.operationAuthority) ||
    typeof options.connectCompany !== 'function' ||
    typeof options.scheduleReconnect !== 'function' ||
    typeof options.cancelReconnect !== 'function' ||
    !Number.isSafeInteger(options.maxReconnectAttempts) ||
    options.maxReconnectAttempts < 1 ||
    options.maxReconnectAttempts > 32 ||
    !Array.isArray(options.reconnectDelaysMs) ||
    options.reconnectDelaysMs.length !== options.maxReconnectAttempts ||
    options.reconnectDelaysMs.some(
      (delay) => !Number.isSafeInteger(delay) || delay < 0 || delay > 300_000
    ) ||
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
    packet.method !== 'transport.subscribeLive' ||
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
    operation.capabilityMethod !== 'transport.subscribeLive' ||
    operation.stream !== 'websocket' ||
    typeof operation.eventSchemaId !== 'string' ||
    operation.responseSchemaId !== null ||
    !Array.isArray(operation.actorScopes) ||
    operation.actorScopes.length !== 1 ||
    !IDENTIFIER_PATTERN.test(operation.actorScopes[0]) ||
    !Array.isArray(operation.idBindings) ||
    operation.idBindings.length !== 1 ||
    operation.idBindings[0] !== 'companyId' ||
    !isPlainObject(operation.mainTarget) ||
    operation.mainTarget.method !== 'GET' ||
    operation.mainTarget.pathTemplate !== '/companies/{companyId}/events/ws' ||
    !Number.isSafeInteger(operation.maxFrameBytes) ||
    operation.maxFrameBytes < 1
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function validateSocket(socket) {
  if (
    !hasExactKeys(socket, SOCKET_KEYS) ||
    typeof socket.close !== 'function' ||
    typeof socket.ping !== 'function' ||
    typeof socket.setHandlers !== 'function'
  ) {
    fail()
  }
}

export class LiveSubscriptionRegistry {
  #authority
  #cancelReconnect
  #capacity
  #connections = new Map()
  #connectCompany
  #definitions
  #enabledOperationIds
  #manifest
  #maxReconnectAttempts
  #operations
  #reconnectDelaysMs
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
    this.#connectCompany = options.connectCompany
    this.#scheduleReconnect = options.scheduleReconnect
    this.#cancelReconnect = options.cancelReconnect
    this.#maxReconnectAttempts = options.maxReconnectAttempts
    this.#reconnectDelaysMs = Object.freeze([...options.reconnectDelaysMs])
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
    const companyId = packet.payload.input.companyId
    const actorScope = operation.actorScopes[0]
    const key = `${actorScope}\u0000${companyId}`
    let connection = this.#connections.get(key)
    if (!connection) {
      connection = {
        actorScope,
        awaitingPong: false,
        companyId,
        key,
        operation,
        reconnectAttempts: 0,
        reconnectTaskId: null,
        socket: null,
        subscribers: new Map()
      }
      this.#connections.set(key, connection)
      try {
        this.#connect(connection, false)
      } catch (error) {
        this.#connections.delete(key)
        throw error
      }
    }
    const subscriber = {
      generation: context.generation,
      handlers,
      instanceId: context.instanceId,
      sessionId: context.sessionId,
      subscriptionId: packet.requestId
    }
    connection.subscribers.set(packet.requestId, subscriber)
    this.#subscriptions.set(packet.requestId, subscriber)
    let disposed = false
    const dispose = () => {
      if (disposed) return
      disposed = true
      this.#disposeSubscriber(connection, subscriber)
    }
    return Object.freeze({
      response: Object.freeze({ accepted: true }),
      dispose
    })
  }

  heartbeat() {
    for (const connection of this.#connections.values()) {
      const socket = connection.socket
      if (!socket) continue
      if (connection.awaitingPong) {
        try {
          socket.close('pong-timeout')
        } finally {
          this.#handleClose(connection, socket)
        }
        continue
      }
      connection.awaitingPong = true
      try {
        socket.ping()
      } catch {
        try {
          socket.close('ping-failed')
        } finally {
          this.#handleClose(connection, socket)
        }
      }
    }
  }

  snapshot() {
    let reconnectingCompanies = 0
    for (const connection of this.#connections.values()) {
      if (connection.reconnectTaskId !== null) reconnectingCompanies += 1
    }
    return Object.freeze({
      schemaVersion: 1,
      activeCompanies: this.#connections.size,
      activeSubscriptions: this.#subscriptions.size,
      reconnectingCompanies
    })
  }

  #connect(connection, reconnected) {
    const descriptor = Object.freeze({
      operationId: connection.operation.operationId,
      companyId: connection.companyId,
      actorScope: connection.actorScope,
      method: connection.operation.mainTarget.method,
      path: connection.operation.mainTarget.pathTemplate.replace(
        '{companyId}',
        encodeURIComponent(connection.companyId)
      )
    })
    const socket = this.#connectCompany(descriptor)
    validateSocket(socket)
    connection.socket = socket
    connection.awaitingPong = false
    socket.setHandlers(
      Object.freeze({
        onClose: () => this.#handleClose(connection, socket),
        onEvent: (event) => this.#handleEvent(connection, socket, event),
        onPong: () => this.#handlePong(connection, socket)
      })
    )
    if (reconnected) {
      this.#broadcastControl(connection, 'connection_reestablished')
    }
  }

  #disposeSubscriber(connection, subscriber) {
    if (connection.subscribers.get(subscriber.subscriptionId) !== subscriber) return
    connection.subscribers.delete(subscriber.subscriptionId)
    this.#subscriptions.delete(subscriber.subscriptionId)
    if (connection.subscribers.size !== 0) return
    if (connection.reconnectTaskId !== null) {
      this.#cancelReconnect(connection.reconnectTaskId)
      connection.reconnectTaskId = null
    }
    const socket = connection.socket
    connection.socket = null
    this.#connections.delete(connection.key)
    if (socket) socket.close('last-subscriber-closed')
  }

  #handleEvent(connection, socket, event) {
    if (connection.socket !== socket || this.#connections.get(connection.key) !== connection) return
    const schema = this.#definitions[connection.operation.eventSchemaId]
    if (!schema) fail('BUNDLE_INTEGRITY_FAILED')
    try {
      validateSchema(schema, event, 0, this.#definitions)
      if (utf8ByteLength(event) > connection.operation.maxFrameBytes) {
        fail('PAYLOAD_TOO_LARGE')
      }
    } catch {
      try {
        socket.close('invalid-event')
      } finally {
        this.#handleClose(connection, socket)
      }
      return
    }
    connection.reconnectAttempts = 0
    const failed = []
    for (const subscriber of connection.subscribers.values()) {
      try {
        subscriber.handlers.sendEvent(
          Object.freeze({
            kind: 'event',
            eventId: event.eventId,
            eventType: connection.operation.operationId,
            instanceId: subscriber.instanceId,
            payload: deepFreeze(structuredClone(event))
          })
        )
      } catch {
        failed.push(subscriber)
      }
    }
    for (const subscriber of failed) this.#disposeSubscriber(connection, subscriber)
  }

  #handlePong(connection, socket) {
    if (connection.socket !== socket || this.#connections.get(connection.key) !== connection) return
    connection.awaitingPong = false
    connection.reconnectAttempts = 0
  }

  #handleClose(connection, socket) {
    if (connection.socket !== socket || this.#connections.get(connection.key) !== connection) return
    connection.socket = null
    connection.awaitingPong = false
    this.#scheduleNextReconnect(connection)
  }

  #scheduleNextReconnect(connection) {
    if (
      connection.subscribers.size === 0 ||
      this.#connections.get(connection.key) !== connection ||
      connection.reconnectTaskId !== null
    ) {
      return
    }
    if (connection.reconnectAttempts >= this.#maxReconnectAttempts) {
      this.#broadcastControl(connection, 'reconnect_exhausted')
      return
    }
    const attempt = connection.reconnectAttempts
    connection.reconnectAttempts += 1
    connection.reconnectTaskId = this.#scheduleReconnect(async () => {
      connection.reconnectTaskId = null
      if (
        connection.subscribers.size === 0 ||
        this.#connections.get(connection.key) !== connection
      ) {
        return
      }
      try {
        this.#connect(connection, true)
      } catch {
        this.#scheduleNextReconnect(connection)
      }
    }, this.#reconnectDelaysMs[attempt])
  }

  #broadcastControl(connection, reason) {
    const failed = []
    const control = Object.freeze({
      kind: 'reconcile_required',
      companyId: connection.companyId,
      reason
    })
    for (const subscriber of connection.subscribers.values()) {
      try {
        subscriber.handlers.sendControl(control)
      } catch {
        failed.push(subscriber)
      }
    }
    for (const subscriber of failed) this.#disposeSubscriber(connection, subscriber)
  }
}
