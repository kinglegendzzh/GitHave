import protocol from '../security/paperclipWorldProtocol.js'

const { ProtocolError, encodeSafeError, validateMethodPayload, verifyOperationAuthority } = protocol

const REQUEST_CONTEXT_KEYS = Object.freeze(['generation', 'instanceId', 'sessionId', 'signal'])
const PACKET_CONTEXT_KEYS = Object.freeze(['generation', 'instanceId', 'sessionId'])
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
const CREDIT_KEYS = Object.freeze([
  'creditBytes',
  'generation',
  'instanceId',
  'kind',
  'protocolVersion',
  'sequence',
  'streamId'
])
const STREAM_KEYS = Object.freeze([
  'frameType',
  'generation',
  'instanceId',
  'kind',
  'payload',
  'protocolVersion',
  'sequence',
  'streamId'
])
const EVENT_KEYS = Object.freeze(['eventId', 'eventType', 'instanceId', 'kind', 'payload'])
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/
const METHODS = new Set([
  'transport.openByteStream',
  'transport.openTerminal',
  'transport.request',
  'transport.subscribeLive',
  'transport.subscribePlugin'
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

function deferred() {
  let resolve
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function validateAdapter(adapter, methods) {
  if (adapter === null || (typeof adapter !== 'object' && typeof adapter !== 'function')) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  for (const method of methods) {
    if (typeof adapter[method] !== 'function') fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function validateOptions(options) {
  if (
    !hasExactKeys(options, [
      'byteStreams',
      'liveSubscriptions',
      'manifest',
      'maxActiveCorrelations',
      'operationAuthority',
      'pluginEventStreams',
      'requestTransport',
      'sendPacket',
      'terminalStreams'
    ]) ||
    !isPlainObject(options.manifest) ||
    !isPlainObject(options.operationAuthority) ||
    typeof options.sendPacket !== 'function' ||
    !Number.isSafeInteger(options.maxActiveCorrelations) ||
    options.maxActiveCorrelations < 1 ||
    options.maxActiveCorrelations > 4096
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
  validateAdapter(options.requestTransport, ['request'])
  validateAdapter(options.byteStreams, ['grantCredit', 'open'])
  validateAdapter(options.liveSubscriptions, ['subscribe'])
  validateAdapter(options.pluginEventStreams, ['subscribe'])
  validateAdapter(options.terminalStreams, ['grantCredit', 'open', 'receiveFrame'])
}

function validateIdentityContext(context, expectedKeys) {
  if (
    !hasExactKeys(context, expectedKeys) ||
    !Number.isSafeInteger(context.generation) ||
    !IDENTIFIER_PATTERN.test(context.instanceId) ||
    !IDENTIFIER_PATTERN.test(context.sessionId)
  ) {
    fail()
  }
}

function validateRequest(packet, context) {
  validateIdentityContext(context, REQUEST_CONTEXT_KEYS)
  if (
    !(context.signal instanceof AbortSignal) ||
    !hasExactKeys(packet, REQUEST_KEYS) ||
    packet.kind !== 'request' ||
    !METHODS.has(packet.method) ||
    packet.generation !== context.generation ||
    packet.instanceId !== context.instanceId ||
    !IDENTIFIER_PATTERN.test(packet.requestId) ||
    !Number.isSafeInteger(packet.deadlineMs)
  ) {
    fail()
  }
}

function validateSubscriptionResult(result) {
  if (
    !hasExactKeys(result, ['dispose', 'response']) ||
    !hasExactKeys(result.response, ['accepted']) ||
    result.response.accepted !== true ||
    typeof result.dispose !== 'function'
  ) {
    fail()
  }
}

function abortReason(signal) {
  return signal.reason instanceof Error ? signal.reason : new ProtocolError('PORT_CLOSED')
}

export class PaperclipTransportRouter {
  #authority
  #byteStreams
  #capacity
  #correlations = new Map()
  #enabledOperationIds
  #liveSubscriptions
  #manifest
  #operations
  #pluginEventStreams
  #requestTransport
  #sendPacket
  #state = 'open'
  #terminalStreams

  constructor(options) {
    validateOptions(options)
    this.#manifest = deepFreeze(structuredClone(options.manifest))
    this.#authority = deepFreeze(structuredClone(options.operationAuthority))
    const receipt = verifyOperationAuthority(this.#manifest, this.#authority)
    this.#enabledOperationIds = new Set(receipt.operationIds)
    this.#operations = new Map(
      this.#authority.catalog.operations.map((operation) => [operation.operationId, operation])
    )
    this.#requestTransport = options.requestTransport
    this.#byteStreams = options.byteStreams
    this.#liveSubscriptions = options.liveSubscriptions
    this.#pluginEventStreams = options.pluginEventStreams
    this.#terminalStreams = options.terminalStreams
    this.#sendPacket = options.sendPacket
    this.#capacity = options.maxActiveCorrelations
  }

  async dispatchRequest(packet, context) {
    this.#assertOpen()
    validateRequest(packet, context)
    validateMethodPayload(this.#manifest, packet.method, packet.payload, this.#authority)
    const operationId = packet.payload.operationId
    if (!this.#enabledOperationIds.has(operationId)) fail('UNKNOWN_METHOD')
    const operation = this.#operations.get(operationId)
    if (!operation || operation.capabilityMethod !== packet.method) fail('UNKNOWN_METHOD')
    if (
      context.signal.aborted ||
      this.#correlations.size >= this.#capacity ||
      this.#correlations.has(packet.requestId)
    ) {
      if (context.signal.aborted) throw abortReason(context.signal)
      fail()
    }

    const controller = new AbortController()
    const finished = deferred()
    const entry = {
      controller,
      dispose: null,
      disposed: false,
      externalSignal: context.signal,
      finished,
      generation: context.generation,
      instanceId: context.instanceId,
      method: packet.method,
      operationId,
      requestId: packet.requestId,
      sessionId: context.sessionId
    }
    entry.onExternalAbort = () => controller.abort(abortReason(context.signal))
    context.signal.addEventListener('abort', entry.onExternalAbort, { once: true })
    this.#correlations.set(entry.requestId, entry)
    const downstreamContext = Object.freeze({
      generation: entry.generation,
      instanceId: entry.instanceId,
      sessionId: entry.sessionId,
      signal: controller.signal
    })

    try {
      if (packet.method === 'transport.request') {
        return await this.#requestTransport.request(packet, downstreamContext)
      }
      if (packet.method === 'transport.openByteStream') {
        return await this.#byteStreams.open(packet, downstreamContext, (frame) =>
          this.#sendPacket(frame)
        )
      }
      if (packet.method === 'transport.openTerminal') {
        return await this.#terminalStreams.open(packet, downstreamContext, (frame) =>
          this.#sendPacket(frame)
        )
      }
      if (packet.method === 'transport.subscribeLive') {
        return await this.#holdSubscription(
          entry,
          packet,
          this.#liveSubscriptions,
          downstreamContext
        )
      }
      return await this.#holdSubscription(
        entry,
        packet,
        this.#pluginEventStreams,
        downstreamContext
      )
    } finally {
      this.#release(entry)
    }
  }

  async dispatchPacket(packet, context) {
    this.#assertOpen()
    validateIdentityContext(context, PACKET_CONTEXT_KEYS)
    if (!isPlainObject(packet) || !['credit', 'stream'].includes(packet.kind)) fail()
    if (packet.kind === 'credit' && !hasExactKeys(packet, CREDIT_KEYS)) fail()
    if (packet.kind === 'stream' && !hasExactKeys(packet, STREAM_KEYS)) fail()
    if (
      packet.generation !== context.generation ||
      packet.instanceId !== context.instanceId ||
      !IDENTIFIER_PATTERN.test(packet.streamId)
    ) {
      fail()
    }
    const entry = this.#ownedCorrelation(packet.streamId, context)
    if (packet.kind === 'credit') {
      if (entry.method === 'transport.openByteStream') {
        return await this.#byteStreams.grantCredit(packet, context)
      }
      if (entry.method === 'transport.openTerminal') {
        return await this.#terminalStreams.grantCredit(packet, context)
      }
      fail()
    }
    if (entry.method !== 'transport.openTerminal') fail()
    return await this.#terminalStreams.receiveFrame(packet, context)
  }

  snapshot() {
    return Object.freeze({
      schemaVersion: 1,
      state: this.#state,
      activeCorrelations: this.#correlations.size,
      capacity: this.#capacity
    })
  }

  async dispose(reason = 'dispose') {
    if (this.#state === 'closed') return
    this.#state = 'closed'
    const entries = [...this.#correlations.values()]
    const error = reason instanceof Error ? reason : new ProtocolError('PORT_CLOSED')
    for (const entry of entries) entry.controller.abort(error)
    await Promise.all(entries.map((entry) => entry.finished.promise))
  }

  async #holdSubscription(entry, packet, registry, downstreamContext) {
    const ownerContext = Object.freeze({
      generation: downstreamContext.generation,
      instanceId: downstreamContext.instanceId,
      sessionId: downstreamContext.sessionId
    })
    const result = registry.subscribe(packet, ownerContext, {
      sendControl: (control) => this.#terminateSubscription(entry, control),
      sendEvent: (event) => this.#sendSubscriptionEvent(entry, event)
    })
    validateSubscriptionResult(result)
    entry.dispose = result.dispose
    if (entry.controller.signal.aborted) this.#disposeSubscription(entry)
    await new Promise((_resolve, reject) => {
      const abort = () => {
        this.#disposeSubscription(entry)
        reject(abortReason(entry.controller.signal))
      }
      if (entry.controller.signal.aborted) abort()
      else entry.controller.signal.addEventListener('abort', abort, { once: true })
    })
    return result.response
  }

  #sendSubscriptionEvent(entry, event) {
    if (
      entry.controller.signal.aborted ||
      !hasExactKeys(event, EVENT_KEYS) ||
      event.kind !== 'event' ||
      event.eventType !== entry.operationId ||
      event.instanceId !== entry.instanceId ||
      !IDENTIFIER_PATTERN.test(event.eventId)
    ) {
      fail()
    }
    this.#sendPacket(
      Object.freeze({
        kind: 'stream',
        streamId: entry.requestId,
        instanceId: entry.instanceId,
        frameType: 'data',
        payload: deepFreeze(structuredClone(event.payload))
      })
    )
  }

  #terminateSubscription(entry, control) {
    if (
      entry.controller.signal.aborted ||
      !isPlainObject(control) ||
      control.kind !== 'reconcile_required'
    ) {
      fail()
    }
    try {
      this.#sendPacket(
        Object.freeze({
          kind: 'stream',
          streamId: entry.requestId,
          instanceId: entry.instanceId,
          frameType: 'error',
          payload: deepFreeze(encodeSafeError(new ProtocolError('PORT_CLOSED')))
        })
      )
    } finally {
      entry.controller.abort(new ProtocolError('PORT_CLOSED'))
    }
  }

  #ownedCorrelation(streamId, context) {
    const entry = this.#correlations.get(streamId)
    if (!entry) fail()
    if (entry.generation !== context.generation) fail('STALE_GENERATION')
    if (entry.sessionId !== context.sessionId) fail('OWNER_MISMATCH')
    if (entry.instanceId !== context.instanceId) fail('INSTANCE_MISMATCH')
    return entry
  }

  #disposeSubscription(entry) {
    if (entry.disposed || typeof entry.dispose !== 'function') return
    entry.disposed = true
    try {
      entry.dispose()
    } catch {
      // The bounded router correlation is already terminal.
    }
  }

  #release(entry) {
    entry.externalSignal.removeEventListener('abort', entry.onExternalAbort)
    this.#disposeSubscription(entry)
    if (this.#correlations.get(entry.requestId) === entry) {
      this.#correlations.delete(entry.requestId)
    }
    entry.finished.resolve()
  }

  #assertOpen() {
    if (this.#state !== 'open') fail('PORT_CLOSED')
  }
}
