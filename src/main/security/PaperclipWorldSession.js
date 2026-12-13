const defaultProtocol = require('./paperclipWorldProtocol')

const SESSION_STATES = Object.freeze({
  NEW: 'NEW',
  BOOTSTRAPPED: 'BOOTSTRAPPED',
  READY: 'READY',
  DISPOSING: 'DISPOSING',
  CLOSED: 'CLOSED'
})

const FAIL_CLOSED_CODES = new Set([
  'OWNER_MISMATCH',
  'PORT_CLOSED',
  'PROTOCOL_MISMATCH',
  'SEQUENCE_EXHAUSTED',
  'SEQUENCE_MISMATCH',
  'STALE_GENERATION'
])
const MAIN_TO_WORLD_LIFECYCLE_EVENTS = new Set([
  'lifecycle.dispose.command.v1',
  'lifecycle.mount.command.v1',
  'lifecycle.navigate.command.v1',
  'lifecycle.locale.command.v1',
  'lifecycle.theme.command.v1'
])
const WORLD_TO_MAIN_LIFECYCLE_EVENT = 'lifecycle.receipt.v1'

function protocolError(code, teardown = false) {
  return new defaultProtocol.ProtocolError(code, { teardown })
}

function assertPositiveSafeInteger(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw protocolError('INVALID_MESSAGE')
}

function assertBoundedIdentifier(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) {
    throw protocolError('INVALID_MESSAGE')
  }
}

function assertPlainObject(value) {
  if (value === null || typeof value !== 'object') throw protocolError('INVALID_MESSAGE')
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    throw protocolError('INVALID_MESSAGE')
  }
}

function createCompletedLedger() {
  return { queue: [], set: new Set() }
}

function cloneAndFreezeJson(value) {
  let cloned
  try {
    cloned = JSON.parse(JSON.stringify(value))
  } catch {
    throw protocolError('BUNDLE_INTEGRITY_FAILED')
  }
  const seen = new Set()
  const freeze = (entry) => {
    if (entry === null || typeof entry !== 'object' || seen.has(entry)) return entry
    seen.add(entry)
    for (const child of Object.values(entry)) freeze(child)
    return Object.freeze(entry)
  }
  return freeze(cloned)
}

function sameAuthorityReceipt(left, right) {
  return (
    left.catalogDigest === right.catalogDigest &&
    left.registryDigest === right.registryDigest &&
    left.sourceLockDigest === right.sourceLockDigest &&
    left.operationIds.length === right.operationIds.length &&
    left.operationIds.every((operationId, index) => operationId === right.operationIds[index])
  )
}

class PaperclipWorldSession {
  #completedInbound = createCompletedLedger()
  #completedOutbound = createCompletedLedger()
  #cancelTimeout
  #createRequestId
  #decodePortPacket
  #dispatchPacket
  #dispatchRequest
  #disposePromise = null
  #encodePortPacket
  #generation
  #instances = new Map()
  #manifest
  #maxCompletedRequestIds
  #maxInFlightRequests
  #maxPacketBytes
  #messageListener
  #now
  #onStateChange
  #operationAuthority
  #operationAuthorityDescriptor
  #outboundSequence = null
  #ownerWindowId
  #pendingInbound = new Map()
  #pendingOutbound = new Map()
  #port
  #portClosed = false
  #portCloseListener
  #protocolVersion
  #sequenceState = null
  #scheduleTimeout
  #sessionId
  #state = SESSION_STATES.NEW
  #webContentsId

  constructor(options = {}) {
    assertPlainObject(options)
    const {
      createRequestId,
      cancelTimeout = clearTimeout,
      dispatchPacket,
      dispatchRequest,
      generation,
      manifest,
      maxCompletedRequestIds = 128,
      maxInFlightRequests = 64,
      maxPacketBytes,
      now = Date.now,
      onStateChange,
      operationAuthority,
      operationAuthorityDescriptor,
      ownerWindowId,
      port,
      protocol = defaultProtocol,
      scheduleTimeout = setTimeout,
      sessionId,
      webContentsId
    } = options

    assertPositiveSafeInteger(webContentsId)
    assertPositiveSafeInteger(ownerWindowId)
    assertPositiveSafeInteger(generation)
    assertBoundedIdentifier(sessionId)
    assertPlainObject(manifest)
    assertPositiveSafeInteger(maxInFlightRequests)
    assertPositiveSafeInteger(maxCompletedRequestIds)
    if (!port || typeof port.postMessage !== 'function' || typeof port.close !== 'function') {
      throw protocolError('INVALID_MESSAGE')
    }
    if (typeof now !== 'function') throw protocolError('INVALID_MESSAGE')
    if (typeof scheduleTimeout !== 'function' || typeof cancelTimeout !== 'function') {
      throw protocolError('INVALID_MESSAGE')
    }
    if (typeof createRequestId !== 'function') throw protocolError('INVALID_MESSAGE')
    if (typeof dispatchRequest !== 'function' || typeof dispatchPacket !== 'function') {
      throw protocolError('INVALID_MESSAGE')
    }
    if (typeof protocol.decodePortPacket !== 'function') throw protocolError('INVALID_MESSAGE')

    const frozenOperationAuthority = cloneAndFreezeJson(operationAuthority)
    const frozenOperationAuthorityDescriptor = cloneAndFreezeJson(operationAuthorityDescriptor)
    const fullReceipt = defaultProtocol.verifyOperationAuthority(manifest, frozenOperationAuthority)
    const publicReceipt = defaultProtocol.verifyOperationAuthority(
      manifest,
      frozenOperationAuthorityDescriptor
    )
    if (!sameAuthorityReceipt(fullReceipt, publicReceipt)) {
      throw protocolError('BUNDLE_INTEGRITY_FAILED')
    }

    this.#port = port
    this.#webContentsId = webContentsId
    this.#ownerWindowId = ownerWindowId
    this.#sessionId = sessionId
    this.#generation = generation
    this.#manifest = manifest
    this.#protocolVersion = manifest.protocolVersion
    this.#maxInFlightRequests = maxInFlightRequests
    this.#maxCompletedRequestIds = maxCompletedRequestIds
    this.#maxPacketBytes = maxPacketBytes
    this.#now = now
    this.#createRequestId = createRequestId
    this.#scheduleTimeout = scheduleTimeout
    this.#cancelTimeout = cancelTimeout
    this.#dispatchRequest = dispatchRequest
    this.#dispatchPacket = dispatchPacket
    this.#onStateChange = typeof onStateChange === 'function' ? onStateChange : () => undefined
    this.#operationAuthority = frozenOperationAuthority
    this.#operationAuthorityDescriptor = frozenOperationAuthorityDescriptor
    this.#decodePortPacket = protocol.decodePortPacket.bind(protocol)
    this.#encodePortPacket = (
      typeof protocol.encodePortPacket === 'function'
        ? protocol.encodePortPacket
        : defaultProtocol.encodePortPacket
    ).bind(protocol)

    this.#messageListener = (event) => {
      const packet = event && Object.hasOwn(event, 'data') ? event.data : event
      void this.receive(packet, this.#sourceIdentity()).catch(() => undefined)
    }
    this.#portCloseListener = () => {
      void this.dispose('port-close')
    }
  }

  get state() {
    return this.#state
  }

  getOperationAuthorityDescriptor() {
    return this.#operationAuthorityDescriptor
  }

  bootstrap() {
    if (this.#state === SESSION_STATES.CLOSED || this.#state === SESSION_STATES.DISPOSING) {
      throw protocolError('PORT_CLOSED')
    }
    if (this.#state !== SESSION_STATES.NEW) throw protocolError('INVALID_MESSAGE')

    this.#sequenceState = { expectedSequence: 1 }
    this.#outboundSequence = { nextSequence: 1 }
    if (typeof this.#port.on === 'function') {
      this.#port.on('message', this.#messageListener)
      this.#port.on('close', this.#portCloseListener)
    }
    if (typeof this.#port.start === 'function') this.#port.start()
    this.#transition(SESSION_STATES.BOOTSTRAPPED)
  }

  registerInstance(instanceId) {
    this.#assertActive()
    assertBoundedIdentifier(instanceId)
    if (this.#instances.has(instanceId)) throw protocolError('INVALID_MESSAGE')
    this.#instances.set(instanceId, new Map())
  }

  markReady() {
    if (this.#state === SESSION_STATES.CLOSED || this.#state === SESSION_STATES.DISPOSING) {
      throw protocolError('PORT_CLOSED')
    }
    if (this.#state !== SESSION_STATES.BOOTSTRAPPED || this.#instances.size === 0) {
      throw protocolError('INVALID_MESSAGE')
    }
    this.#transition(SESSION_STATES.READY)
  }

  async receive(packet, source) {
    try {
      this.#assertActive()
      this.#assertOwner(source)
      this.#assertPacketIdentityAndSequence(packet)

      const correlation =
        packet.kind === 'response'
          ? { pending: this.#pendingOutbound, completed: this.#completedOutbound }
          : { pending: this.#pendingInbound, completed: this.#completedInbound }
      const candidateSequence = {
        expectedSequence: this.#sequenceState.expectedSequence
      }
      const decoded = this.#decodePortPacket(packet, {
        completedRequestIds: correlation.completed.set,
        direction: 'world-to-main',
        expectedGeneration: this.#generation,
        expectedInstanceIds: new Set(this.#instances.keys()),
        expectedProtocolVersion: this.#protocolVersion,
        manifest: this.#manifest,
        maxPacketBytes: this.#maxPacketBytes,
        now: this.#now,
        operationAuthority: this.#operationAuthority,
        pendingRequestContracts: new Map(
          [...correlation.pending].map(([requestId, entry]) => [
            requestId,
            { method: entry.method, payload: entry.payload }
          ])
        ),
        pendingRequestIds: new Set(correlation.pending.keys()),
        sequenceState: candidateSequence
      })
      this.#sequenceState.expectedSequence = candidateSequence.expectedSequence

      if (decoded.kind === 'request') return await this.#handleInboundRequest(decoded)
      if (decoded.kind === 'response') return this.#handleInboundResponse(decoded)
      if (decoded.kind === 'cancel') return this.#handleInboundCancel(decoded)
      return await this.#dispatchPacket(decoded, this.#dispatcherContext(decoded.instanceId))
    } catch (error) {
      const safeError = this.#normalizeProtocolError(error)
      const wrongDirectionLifecycleCommand =
        packet?.kind === 'event' && MAIN_TO_WORLD_LIFECYCLE_EVENTS.has(packet.eventType)
      if (
        safeError.teardown ||
        FAIL_CLOSED_CODES.has(safeError.code) ||
        wrongDirectionLifecycleCommand
      ) {
        await this.dispose(safeError.code)
      }
      throw safeError
    }
  }

  send(body) {
    this.#assertActive()
    assertPlainObject(body)
    for (const controlledKey of ['protocolVersion', 'generation', 'sequence']) {
      if (Object.hasOwn(body, controlledKey)) throw protocolError('INVALID_MESSAGE')
    }
    assertBoundedIdentifier(body.instanceId)
    if (!this.#instances.has(body.instanceId)) throw protocolError('INSTANCE_MISMATCH')

    let sequence
    try {
      const candidateSequence = { nextSequence: this.#outboundSequence.nextSequence }
      sequence = defaultProtocol.allocateSequence(candidateSequence)
      const responseEntry =
        body.kind === 'response' ? this.#pendingInbound.get(body.requestId) : null
      const streamEntry =
        body.kind === 'stream' && body.frameType === 'data'
          ? this.#pendingInbound.get(body.streamId)
          : null
      if (streamEntry && streamEntry.instanceId !== body.instanceId) {
        throw protocolError('INSTANCE_MISMATCH')
      }
      const packet = this.#encodePortPacket(
        {
          protocolVersion: this.#protocolVersion,
          generation: this.#generation,
          sequence,
          ...body
        },
        {
          direction: 'main-to-world',
          manifest: this.#manifest,
          maxPacketBytes: this.#maxPacketBytes,
          now: this.#now,
          operationAuthority: this.#operationAuthority,
          pendingRequestContracts: streamEntry
            ? new Map([
                [body.streamId, { method: streamEntry.method, payload: streamEntry.payload }]
              ])
            : undefined,
          responseRequest: responseEntry
            ? { method: responseEntry.method, payload: responseEntry.payload }
            : undefined
        }
      )
      this.#port.postMessage(packet)
      this.#outboundSequence.nextSequence = candidateSequence.nextSequence
      return undefined
    } catch (error) {
      const safeError = this.#normalizeProtocolError(error)
      const wrongDirectionLifecycleReceipt =
        body.kind === 'event' && body.eventType === WORLD_TO_MAIN_LIFECYCLE_EVENT
      if (
        safeError.teardown ||
        FAIL_CLOSED_CODES.has(safeError.code) ||
        wrongDirectionLifecycleReceipt
      ) {
        void this.dispose(safeError.code)
      }
      throw safeError
    }
  }

  request({ instanceId, method, payload, deadlineMs }) {
    this.#assertActive()
    if (this.#pendingOutbound.size >= this.#maxInFlightRequests) {
      throw protocolError('INVALID_MESSAGE')
    }

    const requestId = this.#createRequestId()
    assertBoundedIdentifier(requestId)
    if (this.#pendingOutbound.has(requestId) || this.#completedOutbound.set.has(requestId)) {
      throw protocolError('INVALID_MESSAGE')
    }

    let resolveRequest
    let rejectRequest
    const promise = new Promise((resolve, reject) => {
      resolveRequest = resolve
      rejectRequest = reject
    })
    const entry = {
      deadlineMs,
      instanceId,
      method,
      payload,
      reject: rejectRequest,
      resolve: resolveRequest,
      timer: null
    }
    this.#pendingOutbound.set(requestId, entry)

    try {
      this.send({
        kind: 'request',
        requestId,
        instanceId,
        method,
        payload,
        deadlineMs
      })
      entry.timer = this.#scheduleTimeout(
        () => this.#expireOutboundRequest(requestId, entry),
        Math.max(0, deadlineMs - this.#now())
      )
    } catch (error) {
      this.#clearEntryTimer(entry)
      this.#pendingOutbound.delete(requestId)
      throw error
    }
    return promise
  }

  registerResource(instanceId, resourceId, disposeResource) {
    this.#assertActive()
    assertBoundedIdentifier(instanceId)
    assertBoundedIdentifier(resourceId)
    if (typeof disposeResource !== 'function') throw protocolError('INVALID_MESSAGE')
    const resources = this.#instances.get(instanceId)
    if (!resources) throw protocolError('INSTANCE_MISMATCH')
    if (resources.has(resourceId) || this.#findResourceOwner(resourceId) !== null) {
      throw protocolError('INVALID_MESSAGE')
    }
    resources.set(resourceId, disposeResource)
  }

  async cancelResource(instanceId, resourceId) {
    this.#assertActive()
    assertBoundedIdentifier(instanceId)
    assertBoundedIdentifier(resourceId)
    const owner = this.#findResourceOwner(resourceId)
    if (owner !== instanceId) throw protocolError('INSTANCE_MISMATCH')
    const resources = this.#instances.get(instanceId)
    const disposeResource = resources.get(resourceId)
    resources.delete(resourceId)
    await Promise.resolve().then(() => disposeResource())
  }

  async disposeInstance(instanceId) {
    this.#assertActive()
    assertBoundedIdentifier(instanceId)
    const resources = this.#instances.get(instanceId)
    if (!resources) throw protocolError('INSTANCE_MISMATCH')
    this.#instances.delete(instanceId)
    await Promise.allSettled(
      [...resources.values()].map((disposeResource) =>
        Promise.resolve().then(() => disposeResource())
      )
    )
  }

  handleLifecycleEvent(eventType) {
    if (!['port-close', 'reload', 'render-process-gone', 'window-close'].includes(eventType)) {
      return Promise.reject(protocolError('INVALID_MESSAGE'))
    }
    return this.dispose(eventType)
  }

  snapshot() {
    const completedRequestIds = [...this.#completedInbound.queue, ...this.#completedOutbound.queue]
    return Object.freeze({
      state: this.#state,
      generation: this.#generation,
      nextExpectedInboundSequence: this.#sequenceState?.expectedSequence ?? null,
      nextOutboundSequence: this.#outboundSequence?.nextSequence ?? null,
      pendingRequestCount: this.#pendingInbound.size + this.#pendingOutbound.size,
      completedRequestCount: completedRequestIds.length,
      completedRequestIds: Object.freeze(completedRequestIds),
      instanceIds: Object.freeze([...this.#instances.keys()].sort())
    })
  }

  dispose(reason = 'dispose') {
    if (this.#disposePromise) return this.#disposePromise
    if (this.#state === SESSION_STATES.CLOSED) return Promise.resolve()

    this.#transition(SESSION_STATES.DISPOSING)
    this.#disposePromise = this.#finishDispose(reason)
    return this.#disposePromise
  }

  async #finishDispose() {
    const closedError = protocolError('PORT_CLOSED')
    for (const entry of this.#pendingOutbound.values()) {
      this.#clearEntryTimer(entry)
      entry.reject(closedError)
    }
    for (const entry of this.#pendingInbound.values()) {
      this.#clearEntryTimer(entry)
      entry.abortController.abort(closedError)
    }
    this.#pendingOutbound.clear()
    this.#pendingInbound.clear()
    this.#clearCompletedLedger(this.#completedInbound)
    this.#clearCompletedLedger(this.#completedOutbound)

    const disposers = []
    for (const resources of this.#instances.values()) {
      for (const disposeResource of resources.values()) disposers.push(disposeResource)
    }
    this.#instances.clear()
    await Promise.allSettled(
      disposers.map((disposeResource) => Promise.resolve().then(() => disposeResource()))
    )

    const port = this.#port
    if (port && typeof port.off === 'function') {
      port.off('message', this.#messageListener)
      port.off('close', this.#portCloseListener)
    }
    if (port && !this.#portClosed) {
      this.#portClosed = true
      try {
        port.close()
      } catch {
        // Closing is best effort after authority and ledgers have already been revoked.
      }
    }
    this.#port = null
    this.#sequenceState = null
    this.#outboundSequence = null
    this.#transition(SESSION_STATES.CLOSED)
  }

  async #handleInboundRequest(packet) {
    if (this.#pendingInbound.size >= this.#maxInFlightRequests) {
      throw protocolError('INVALID_MESSAGE')
    }
    if (
      this.#pendingInbound.has(packet.requestId) ||
      this.#completedInbound.set.has(packet.requestId)
    ) {
      throw protocolError('INVALID_MESSAGE')
    }

    const entry = {
      abortController: new AbortController(),
      deadlineMs: packet.deadlineMs,
      instanceId: packet.instanceId,
      method: packet.method,
      payload: packet.payload,
      timer: null
    }
    this.#pendingInbound.set(packet.requestId, entry)
    entry.timer = this.#scheduleTimeout(
      () => {
        if (this.#pendingInbound.get(packet.requestId) !== entry) return
        entry.abortController.abort(protocolError('DEADLINE_EXCEEDED'))
      },
      Math.max(0, packet.deadlineMs - this.#now())
    )
    let payload
    let status = 'ok'
    try {
      const abortResult = new Promise((_resolve, reject) => {
        entry.abortController.signal.addEventListener(
          'abort',
          () => {
            reject(entry.abortController.signal.reason || protocolError('PORT_CLOSED'))
          },
          { once: true }
        )
      })
      let dispatchResult
      try {
        dispatchResult = Promise.resolve(
          this.#dispatchRequest(packet, {
            ...this.#dispatcherContext(packet.instanceId),
            signal: entry.abortController.signal
          })
        )
      } catch (error) {
        dispatchResult = Promise.reject(error)
      }
      payload = await Promise.race([dispatchResult, abortResult])
      if (payload === undefined) payload = null
    } catch (error) {
      status = 'error'
      payload = defaultProtocol.encodeSafeError(error)
    }

    if (this.#pendingInbound.get(packet.requestId) !== entry) return undefined
    this.#clearEntryTimer(entry)
    try {
      try {
        this.send({
          kind: 'response',
          requestId: packet.requestId,
          instanceId: packet.instanceId,
          status,
          payload
        })
      } catch (error) {
        if (status !== 'ok') throw error
        this.send({
          kind: 'response',
          requestId: packet.requestId,
          instanceId: packet.instanceId,
          status: 'error',
          payload: defaultProtocol.encodeSafeError(error)
        })
      }
    } finally {
      this.#clearEntryTimer(entry)
      this.#pendingInbound.delete(packet.requestId)
      this.#appendCompleted(this.#completedInbound, packet.requestId)
    }
    return undefined
  }

  #handleInboundResponse(packet) {
    const entry = this.#pendingOutbound.get(packet.requestId)
    if (!entry) throw protocolError('INVALID_MESSAGE')
    this.#clearEntryTimer(entry)
    this.#pendingOutbound.delete(packet.requestId)
    this.#appendCompleted(this.#completedOutbound, packet.requestId)
    if (packet.status === 'ok') {
      entry.resolve(packet.payload)
    } else {
      const code =
        packet.payload && defaultProtocol.PROTOCOL_ERROR_CODES.includes(packet.payload.code)
          ? packet.payload.code
          : 'INVALID_MESSAGE'
      entry.reject(protocolError(code))
    }
    return undefined
  }

  #handleInboundCancel(packet) {
    const entry = this.#pendingInbound.get(packet.requestId)
    if (!entry || this.#completedInbound.set.has(packet.requestId)) {
      throw protocolError('INVALID_MESSAGE')
    }
    if (entry.instanceId !== packet.instanceId) throw protocolError('INSTANCE_MISMATCH')
    this.#clearEntryTimer(entry)
    this.#pendingInbound.delete(packet.requestId)
    this.#appendCompleted(this.#completedInbound, packet.requestId)
    entry.abortController.abort(protocolError('PORT_CLOSED'))
    return undefined
  }

  #expireOutboundRequest(requestId, entry) {
    if (this.#pendingOutbound.get(requestId) !== entry) return
    this.#clearEntryTimer(entry)
    this.#pendingOutbound.delete(requestId)
    this.#appendCompleted(this.#completedOutbound, requestId)
    entry.reject(protocolError('DEADLINE_EXCEEDED'))
    try {
      this.send({
        kind: 'cancel',
        requestId,
        instanceId: entry.instanceId,
        reasonCode: 'deadline-exceeded'
      })
    } catch {
      // The request is already terminal locally; teardown paths own any port failure.
    }
  }

  #clearEntryTimer(entry) {
    if (!entry || entry.timer === null) return
    const timer = entry.timer
    entry.timer = null
    try {
      this.#cancelTimeout(timer)
    } catch {
      // A trusted scheduler cannot keep a terminal request authoritative.
    }
  }

  #assertActive() {
    if (this.#state === SESSION_STATES.DISPOSING || this.#state === SESSION_STATES.CLOSED) {
      throw protocolError('PORT_CLOSED')
    }
    if (this.#state === SESSION_STATES.NEW) throw protocolError('INVALID_MESSAGE')
  }

  #assertOwner(source) {
    assertPlainObject(source)
    if (
      source.port !== this.#port ||
      source.webContentsId !== this.#webContentsId ||
      source.ownerWindowId !== this.#ownerWindowId ||
      source.sessionId !== this.#sessionId
    ) {
      throw protocolError('OWNER_MISMATCH', true)
    }
    if (source.generation !== this.#generation) {
      throw protocolError('STALE_GENERATION', true)
    }
  }

  #assertPacketIdentityAndSequence(packet) {
    if (packet === null || typeof packet !== 'object') return
    if (packet.protocolVersion !== this.#protocolVersion) {
      throw protocolError('PROTOCOL_MISMATCH', true)
    }
    if (packet.generation !== this.#generation) {
      throw protocolError('STALE_GENERATION', true)
    }
    const expected = this.#sequenceState.expectedSequence
    if (!Number.isSafeInteger(expected) || expected >= Number.MAX_SAFE_INTEGER) {
      throw protocolError('SEQUENCE_EXHAUSTED', true)
    }
    if (!Number.isSafeInteger(packet.sequence) || packet.sequence !== expected) {
      const code =
        typeof packet.sequence === 'number' && packet.sequence > Number.MAX_SAFE_INTEGER
          ? 'SEQUENCE_EXHAUSTED'
          : 'SEQUENCE_MISMATCH'
      throw protocolError(code, true)
    }
  }

  #normalizeProtocolError(error) {
    if (
      error instanceof defaultProtocol.ProtocolError ||
      (error && defaultProtocol.PROTOCOL_ERROR_CODES.includes(error.code))
    ) {
      return error
    }
    return protocolError('INVALID_MESSAGE')
  }

  #dispatcherContext(instanceId) {
    return Object.freeze({
      generation: this.#generation,
      instanceId,
      sessionId: this.#sessionId
    })
  }

  #sourceIdentity() {
    return {
      port: this.#port,
      webContentsId: this.#webContentsId,
      ownerWindowId: this.#ownerWindowId,
      sessionId: this.#sessionId,
      generation: this.#generation
    }
  }

  #appendCompleted(ledger, requestId) {
    if (ledger.set.has(requestId)) return
    ledger.set.add(requestId)
    ledger.queue.push(requestId)
    while (ledger.queue.length > this.#maxCompletedRequestIds) {
      ledger.set.delete(ledger.queue.shift())
    }
  }

  #clearCompletedLedger(ledger) {
    ledger.queue.length = 0
    ledger.set.clear()
  }

  #findResourceOwner(resourceId) {
    for (const [instanceId, resources] of this.#instances) {
      if (resources.has(resourceId)) return instanceId
    }
    return null
  }

  #transition(nextState) {
    const allowed = {
      [SESSION_STATES.NEW]: new Set([SESSION_STATES.BOOTSTRAPPED, SESSION_STATES.DISPOSING]),
      [SESSION_STATES.BOOTSTRAPPED]: new Set([SESSION_STATES.READY, SESSION_STATES.DISPOSING]),
      [SESSION_STATES.READY]: new Set([SESSION_STATES.DISPOSING]),
      [SESSION_STATES.DISPOSING]: new Set([SESSION_STATES.CLOSED]),
      [SESSION_STATES.CLOSED]: new Set()
    }
    if (!allowed[this.#state].has(nextState)) throw protocolError('INVALID_MESSAGE')
    this.#state = nextState
    try {
      this.#onStateChange(nextState)
    } catch {
      // Observers cannot alter the security state machine.
    }
  }
}

module.exports = {
  PaperclipWorldSession,
  SESSION_STATES
}
