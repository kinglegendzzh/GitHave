const { PaperclipWorldSession, SESSION_STATES } = require('./PaperclipWorldSession')
const { ProtocolError, verifyOperationAuthority } = require('./paperclipWorldProtocol')

function protocolError(code, teardown = false) {
  return new ProtocolError(code, { teardown })
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertFunction(value) {
  if (typeof value !== 'function') throw protocolError('INVALID_MESSAGE')
}

function recordRuntimeObservation(stage, generation, code = '') {
  console.info(
    '[PaperclipWorldRuntimeDiagnostics]',
    JSON.stringify(Object.freeze({ code, generation, stage }))
  )
}

function recordRuntimeReadinessObservation(
  stage,
  activeGeneration,
  hasCurrentSession,
  targetGeneration,
  reason = ''
) {
  console.info(
    '[PaperclipWorldRuntimeDiagnostics]',
    JSON.stringify(
      Object.freeze({ activeGeneration, hasCurrentSession, reason, stage, targetGeneration })
    )
  )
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

function emptySessionSnapshot() {
  return Object.freeze({
    state: SESSION_STATES.CLOSED,
    generation: 0,
    nextExpectedInboundSequence: null,
    nextOutboundSequence: null,
    pendingRequestCount: 0,
    completedRequestCount: 0,
    completedRequestIds: Object.freeze([]),
    instanceIds: Object.freeze([])
  })
}

class PaperclipWorldRuntime {
  #artifact
  #attached = false
  #browserWindow
  #bootstrapReceiptTimeoutMs
  #createMessageChannel
  #createSessionId
  #currentSession = null
  #dispatchPacket
  #dispatchRequest
  #disposed = false
  #generation = 0
  #initialInstanceIds
  #injector
  #lastReadyGeneration = 0
  #lastGenerationFailure = null
  #lifecycleChain = Promise.resolve()
  #listeners
  #manifest
  #maxCompletedRequestIds
  #maxInFlightRequests
  #maxPacketBytes
  #now
  #operationAuthority
  #operationAuthorityDescriptor
  #readyWaiters = new Map()
  #requestCounter = 0
  #webContents

  constructor(options = {}) {
    if (!isPlainObject(options)) throw protocolError('INVALID_MESSAGE')
    const {
      artifact,
      bootstrapReceiptTimeoutMs = 5000,
      browserWindow,
      createMessageChannel,
      createSessionId,
      dispatchPacket,
      dispatchRequest,
      initialInstanceIds = [],
      injector,
      manifest,
      maxCompletedRequestIds = 128,
      maxInFlightRequests = 64,
      maxPacketBytes,
      now = Date.now,
      operationAuthority,
      operationAuthorityDescriptor
    } = options

    if (
      !browserWindow ||
      !browserWindow.webContents ||
      typeof browserWindow.webContents.postMessage !== 'function' ||
      typeof browserWindow.webContents.on !== 'function' ||
      typeof browserWindow.webContents.removeListener !== 'function' ||
      !Number.isSafeInteger(browserWindow.id) ||
      browserWindow.id < 1 ||
      !Number.isSafeInteger(browserWindow.webContents.id) ||
      browserWindow.webContents.id < 1 ||
      !injector ||
      typeof injector.inject !== 'function' ||
      !isPlainObject(manifest) ||
      !isPlainObject(artifact) ||
      !Array.isArray(initialInstanceIds) ||
      !Number.isSafeInteger(maxInFlightRequests) ||
      maxInFlightRequests < 1 ||
      !Number.isSafeInteger(maxCompletedRequestIds) ||
      maxCompletedRequestIds < 1 ||
      !Number.isSafeInteger(bootstrapReceiptTimeoutMs) ||
      bootstrapReceiptTimeoutMs < 1 ||
      bootstrapReceiptTimeoutMs > 30000
    ) {
      throw protocolError('INVALID_MESSAGE')
    }
    assertFunction(createMessageChannel)
    assertFunction(createSessionId)
    assertFunction(dispatchRequest)
    assertFunction(dispatchPacket)
    assertFunction(now)

    const frozenOperationAuthority = cloneAndFreezeJson(operationAuthority)
    const frozenOperationAuthorityDescriptor = cloneAndFreezeJson(operationAuthorityDescriptor)
    const fullReceipt = verifyOperationAuthority(manifest, frozenOperationAuthority)
    const publicReceipt = verifyOperationAuthority(manifest, frozenOperationAuthorityDescriptor)
    if (!sameAuthorityReceipt(fullReceipt, publicReceipt)) {
      throw protocolError('BUNDLE_INTEGRITY_FAILED')
    }

    const uniqueInstances = new Set()
    for (const instanceId of initialInstanceIds) {
      if (typeof instanceId !== 'string' || instanceId.length === 0 || instanceId.length > 128) {
        throw protocolError('INVALID_MESSAGE')
      }
      if (uniqueInstances.has(instanceId)) throw protocolError('INVALID_MESSAGE')
      uniqueInstances.add(instanceId)
    }

    this.#artifact = Object.freeze({ ...artifact })
    this.#browserWindow = browserWindow
    this.#bootstrapReceiptTimeoutMs = bootstrapReceiptTimeoutMs
    this.#webContents = browserWindow.webContents
    this.#createMessageChannel = createMessageChannel
    this.#createSessionId = createSessionId
    this.#dispatchPacket = dispatchPacket
    this.#dispatchRequest = dispatchRequest
    this.#initialInstanceIds = Object.freeze([...uniqueInstances])
    this.#injector = injector
    this.#manifest = manifest
    this.#maxCompletedRequestIds = maxCompletedRequestIds
    this.#maxInFlightRequests = maxInFlightRequests
    this.#maxPacketBytes = maxPacketBytes
    this.#now = now
    this.#operationAuthority = frozenOperationAuthority
    this.#operationAuthorityDescriptor = frozenOperationAuthorityDescriptor

    this.#listeners = {
      didFinishLoad: () => this.#enqueue(() => this.#startGeneration()),
      didStartNavigation: (details) => {
        if (details?.isMainFrame !== true || details?.isSameDocument === true) return
        this.#enqueue(() => this.#disposeCurrentSession('reload'))
      },
      renderProcessGone: () => {
        void this.dispose('render-process-gone')
      },
      destroyed: () => {
        void this.dispose('web-contents-destroyed')
      },
      windowClosed: () => {
        void this.dispose('window-closed')
      }
    }
  }

  attach() {
    if (this.#disposed) throw protocolError('PORT_CLOSED')
    if (this.#attached) throw protocolError('INVALID_MESSAGE')
    this.#attached = true
    const webContents = this.#webContents
    webContents.on('did-finish-load', this.#listeners.didFinishLoad)
    webContents.on('did-start-navigation', this.#listeners.didStartNavigation)
    webContents.on('render-process-gone', this.#listeners.renderProcessGone)
    webContents.on('destroyed', this.#listeners.destroyed)
    if (typeof this.#browserWindow.on === 'function') {
      this.#browserWindow.on('closed', this.#listeners.windowClosed)
    }
  }

  waitForReady(generation = this.#generation || 1) {
    if (!Number.isSafeInteger(generation) || generation < 1) {
      return Promise.reject(protocolError('INVALID_MESSAGE'))
    }
    if (this.#disposed) return Promise.reject(protocolError('PORT_CLOSED'))
    if (this.#currentSession !== null && this.#lastReadyGeneration >= generation) {
      return Promise.resolve(this.snapshot())
    }
    if (
      this.#currentSession === null &&
      this.#lastGenerationFailure !== null &&
      this.#lastGenerationFailure.generation >= generation
    ) {
      return Promise.reject(this.#lastGenerationFailure.error)
    }

    recordRuntimeReadinessObservation(
      'ready-wait',
      this.#generation,
      this.#currentSession !== null,
      generation
    )

    return new Promise((resolve, reject) => {
      const waiters = this.#readyWaiters.get(generation) || []
      waiters.push({ resolve, reject })
      this.#readyWaiters.set(generation, waiters)
    })
  }

  send(packet) {
    if (!this.#currentSession) throw protocolError('PORT_CLOSED')
    return this.#currentSession.send(packet)
  }

  registerInstance(instanceId) {
    if (!this.#currentSession) throw protocolError('PORT_CLOSED')
    return this.#currentSession.registerInstance(instanceId)
  }

  disposeInstance(instanceId) {
    if (!this.#currentSession) return Promise.reject(protocolError('PORT_CLOSED'))
    return this.#currentSession.disposeInstance(instanceId)
  }

  snapshot() {
    return Object.freeze({
      state: this.#disposed ? 'CLOSED' : this.#attached ? 'ATTACHED' : 'NEW',
      generation: this.#generation,
      session: this.#currentSession ? this.#currentSession.snapshot() : emptySessionSnapshot()
    })
  }

  dispose(reason = 'dispose') {
    if (this.#disposed) return this.#lifecycleChain
    this.#disposed = true
    this.#removeListeners()
    const closedError = protocolError('PORT_CLOSED')
    for (const waiters of this.#readyWaiters.values()) {
      for (const waiter of waiters) waiter.reject(closedError)
    }
    this.#readyWaiters.clear()
    return this.#enqueue(() => this.#disposeCurrentSession(reason))
  }

  #enqueue(operation) {
    const next = this.#lifecycleChain.then(operation, operation)
    this.#lifecycleChain = next.catch(() => undefined)
    return next
  }

  async #startGeneration() {
    if (this.#disposed) return
    await this.#disposeCurrentSession('replace-generation')
    if (this.#disposed) return

    const generation = this.#generation + 1
    this.#generation = generation
    this.#requestCounter = 0
    recordRuntimeObservation('generation-start', generation)
    let session
    let receiptTimer = null
    try {
      const channel = this.#createMessageChannel()
      if (!channel || !channel.port1 || !channel.port2) throw protocolError('INVALID_MESSAGE')
      const sessionId = this.#createSessionId()
      const bootstrapInstanceId = this.#initialInstanceIds[0]
      if (bootstrapInstanceId === undefined) throw protocolError('INVALID_MESSAGE')
      let receiptState = 'waiting'
      let resolveReceipt
      let rejectReceipt
      const receiptPromise = new Promise((resolve, reject) => {
        resolveReceipt = resolve
        rejectReceipt = reject
      })
      const failReceipt = () => {
        const error = protocolError('INVALID_MESSAGE', true)
        if (receiptState === 'waiting') {
          receiptState = 'failed'
          rejectReceipt(error)
        }
        return error
      }
      const dispatchPacket = async (packet, context) => {
        const isBootstrapReceipt =
          isPlainObject(packet) &&
          packet.kind === 'event' &&
          packet.eventType === 'runtime.bootstrap.receipt.v1'
        if (receiptState !== 'received') {
          const payloadKeys = isPlainObject(packet?.payload)
            ? Object.keys(packet.payload).sort()
            : []
          const exactReceipt =
            receiptState === 'waiting' &&
            isBootstrapReceipt &&
            packet.protocolVersion === this.#manifest.protocolVersion &&
            packet.generation === generation &&
            packet.sequence === 1 &&
            packet.instanceId === bootstrapInstanceId &&
            payloadKeys.length === 1 &&
            payloadKeys[0] === 'status' &&
            packet.payload.status === 'ready' &&
            isPlainObject(context) &&
            context.generation === generation &&
            context.instanceId === bootstrapInstanceId &&
            context.sessionId === sessionId
          if (!exactReceipt) throw failReceipt()
          receiptState = 'received'
          if (receiptTimer !== null) {
            clearTimeout(receiptTimer)
            receiptTimer = null
          }
          recordRuntimeObservation('bootstrap-receipt', generation)
          resolveReceipt()
          return undefined
        }
        if (isBootstrapReceipt) throw failReceipt()
        return this.#dispatchPacket(packet, context)
      }
      session = new PaperclipWorldSession({
        port: channel.port1,
        webContentsId: this.#browserWindow.webContents.id,
        ownerWindowId: this.#browserWindow.id,
        sessionId,
        generation,
        manifest: this.#manifest,
        maxInFlightRequests: this.#maxInFlightRequests,
        maxCompletedRequestIds: this.#maxCompletedRequestIds,
        maxPacketBytes: this.#maxPacketBytes,
        now: this.#now,
        operationAuthority: this.#operationAuthority,
        operationAuthorityDescriptor: this.#operationAuthorityDescriptor,
        createRequestId: () => `main-${generation}-${++this.#requestCounter}`,
        dispatchRequest: this.#dispatchRequest,
        dispatchPacket
      })
      this.#currentSession = session
      session.bootstrap()
      for (const instanceId of this.#initialInstanceIds) session.registerInstance(instanceId)
      if (this.#initialInstanceIds.length === 0) throw protocolError('INVALID_MESSAGE')
      session.markReady()

      const descriptor = Object.freeze({
        bootstrapInstanceId,
        protocolVersion: this.#manifest.protocolVersion,
        worldId: this.#manifest.worldId,
        globalName: this.#manifest.globalName,
        sessionId,
        generation,
        operationAuthority: session.getOperationAuthorityDescriptor()
      })
      this.#browserWindow.webContents.postMessage(this.#manifest.bootstrapChannel, descriptor, [
        channel.port2
      ])
      recordRuntimeObservation('bootstrap-posted', generation)
      if (receiptState === 'waiting') {
        receiptTimer = setTimeout(() => {
          if (receiptState !== 'waiting') return
          receiptState = 'failed'
          rejectReceipt(protocolError('DEADLINE_EXCEEDED'))
        }, this.#bootstrapReceiptTimeoutMs)
      }
      await receiptPromise
      recordRuntimeObservation('injection-start', generation)
      await this.#injector.inject({
        browserWindow: this.#browserWindow,
        generation,
        artifact: this.#artifact
      })
      recordRuntimeObservation('injection-complete', generation)
      this.#lastGenerationFailure = null
      this.#lastReadyGeneration = generation
      this.#resolveReady(generation)
      recordRuntimeObservation('generation-ready', generation)
    } catch (error) {
      if (receiptTimer !== null) {
        clearTimeout(receiptTimer)
        receiptTimer = null
      }
      if (session) await session.dispose('start-failed')
      if (this.#currentSession === session) this.#currentSession = null
      const safeError =
        error instanceof ProtocolError ? error : protocolError('INVALID_MESSAGE')
      recordRuntimeObservation('generation-failed', generation, safeError.code)
      this.#lastGenerationFailure = Object.freeze({ error: safeError, generation })
      this.#rejectReady(generation, safeError)
      throw safeError
    }
  }

  async #disposeCurrentSession(reason) {
    const session = this.#currentSession
    if (!session) return
    this.#currentSession = null
    await session.dispose(reason)
    recordRuntimeReadinessObservation(
      'session-disposed',
      this.#generation,
      false,
      0,
      ['reload', 'replace-generation'].includes(reason) ? reason : 'other'
    )
  }

  #resolveReady(generation) {
    for (const [targetGeneration, waiters] of this.#readyWaiters) {
      if (targetGeneration > generation) continue
      this.#readyWaiters.delete(targetGeneration)
      for (const waiter of waiters) waiter.resolve(this.snapshot())
    }
  }

  #rejectReady(generation, error) {
    const waiters = this.#readyWaiters.get(generation) || []
    this.#readyWaiters.delete(generation)
    const safeError = error instanceof ProtocolError ? error : protocolError('INVALID_MESSAGE')
    for (const waiter of waiters) waiter.reject(safeError)
  }

  #removeListeners() {
    if (!this.#attached) return
    this.#attached = false
    const webContents = this.#webContents
    webContents.removeListener('did-finish-load', this.#listeners.didFinishLoad)
    webContents.removeListener('did-start-navigation', this.#listeners.didStartNavigation)
    webContents.removeListener('render-process-gone', this.#listeners.renderProcessGone)
    webContents.removeListener('destroyed', this.#listeners.destroyed)
    if (typeof this.#browserWindow.removeListener === 'function') {
      this.#browserWindow.removeListener('closed', this.#listeners.windowClosed)
    }
  }
}

function createPaperclipWorldRuntime(options) {
  return new PaperclipWorldRuntime(options)
}

module.exports = {
  PaperclipWorldRuntime,
  createPaperclipWorldRuntime
}
