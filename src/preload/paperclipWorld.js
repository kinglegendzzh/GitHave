const protocol = require('../main/security/paperclipWorldProtocol')

const ACTIVATION_NONCE_CHANNEL = 'githave-paperclip-activation:nonce'
const DESCRIPTOR_KEYS = Object.freeze([
  'bootstrapInstanceId',
  'generation',
  'globalName',
  'operationAuthority',
  'protocolVersion',
  'sessionId',
  'worldId'
])
const LIFECYCLE_ACTIONS = Object.freeze({
  'lifecycle.dispose.command.v1': 'dispose',
  'lifecycle.mount.command.v1': 'mount',
  'lifecycle.navigate.command.v1': 'navigate',
  'lifecycle.locale.command.v1': 'locale',
  'lifecycle.theme.command.v1': 'theme'
})

function protocolError(code, teardown = false) {
  return new protocol.ProtocolError(code, { teardown })
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertBoundedIdentifier(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) {
    throw protocolError('INVALID_MESSAGE')
  }
}

function assertExactKeys(value, expected) {
  if (!isPlainObject(value)) throw protocolError('INVALID_MESSAGE')
  const keys = Reflect.ownKeys(value)
  if (keys.some((key) => typeof key !== 'string')) throw protocolError('INVALID_MESSAGE')
  const sorted = [...keys].sort()
  if (sorted.length !== expected.length) throw protocolError('INVALID_MESSAGE')
  for (let index = 0; index < expected.length; index += 1) {
    if (sorted[index] !== expected[index]) throw protocolError('INVALID_MESSAGE')
  }
}

function structuredEqual(left, right) {
  if (Object.is(left, right)) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((entry, index) => structuredEqual(entry, right[index]))
  }
  if (!isPlainObject(left) || !isPlainObject(right)) return false
  const leftKeys = Reflect.ownKeys(left)
  const rightKeys = Reflect.ownKeys(right)
  if (
    leftKeys.some((key) => typeof key !== 'string') ||
    rightKeys.some((key) => typeof key !== 'string') ||
    leftKeys.length !== rightKeys.length
  )
    return false
  const sortedLeft = [...leftKeys].sort()
  const sortedRight = [...rightKeys].sort()
  return sortedLeft.every(
    (key, index) => key === sortedRight[index] && structuredEqual(left[key], right[key])
  )
}

function freezeTree(value, seen = new Set()) {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return value
  if (seen.has(value)) return value
  seen.add(value)
  for (const child of Object.values(value)) freezeTree(child, seen)
  return Object.freeze(value)
}

function createCompletedLedger() {
  return { queue: [], set: new Set() }
}

function installPaperclipWorldBootstrap(options = {}) {
  if (!isPlainObject(options)) throw protocolError('INVALID_MESSAGE')
  const {
    contextBridge,
    cancelTimeout = clearTimeout,
    createClickNonce,
    createRequestId,
    document,
    ipcRenderer,
    manifest,
    maxCompletedRequestIds = 128,
    maxInFlightRequests = 64,
    maxPacketBytes,
    now = Date.now,
    readUserActivation,
    redeemActivationChallenge,
    scheduleTimeout = setTimeout
  } = options

  if (
    !contextBridge ||
    typeof contextBridge.exposeInIsolatedWorld !== 'function' ||
    !ipcRenderer ||
    typeof ipcRenderer.on !== 'function' ||
    typeof ipcRenderer.removeListener !== 'function' ||
    !isPlainObject(manifest) ||
    !Array.isArray(manifest.methods) ||
    typeof createRequestId !== 'function' ||
    typeof createClickNonce !== 'function' ||
    typeof now !== 'function' ||
    typeof readUserActivation !== 'function' ||
    typeof redeemActivationChallenge !== 'function' ||
    typeof scheduleTimeout !== 'function' ||
    typeof cancelTimeout !== 'function' ||
    !Number.isSafeInteger(maxInFlightRequests) ||
    maxInFlightRequests < 1 ||
    !Number.isSafeInteger(maxCompletedRequestIds) ||
    maxCompletedRequestIds < 1
  ) {
    throw protocolError('INVALID_MESSAGE')
  }

  if (!Array.isArray(manifest.localSubscriptions) || manifest.localSubscriptions.length !== 1) {
    throw protocolError('INVALID_MESSAGE')
  }
  const lifecycleSubscription = manifest.localSubscriptions[0]
  assertExactKeys(lifecycleSubscription, [
    'inputSchemaId',
    'maxInputBytes',
    'maxListeners',
    'maxResultBytes',
    'resultSchemaId',
    'subscription'
  ])
  if (
    lifecycleSubscription.subscription !== 'lifecycle.onHostEvent' ||
    lifecycleSubscription.inputSchemaId !== 'lifecycle.host.event.v1' ||
    lifecycleSubscription.resultSchemaId !== 'lifecycle.result.v1' ||
    lifecycleSubscription.maxListeners !== 1 ||
    !Number.isSafeInteger(lifecycleSubscription.maxInputBytes) ||
    lifecycleSubscription.maxInputBytes < 1 ||
    !Number.isSafeInteger(lifecycleSubscription.maxResultBytes) ||
    lifecycleSubscription.maxResultBytes < 1 ||
    !isPlainObject(manifest.schemas[lifecycleSubscription.inputSchemaId]) ||
    !isPlainObject(manifest.schemas[lifecycleSubscription.resultSchemaId])
  ) {
    throw protocolError('INVALID_MESSAGE')
  }

  let state = 'NEW'
  let port = null
  let portClosed = false
  let descriptor = null
  let inboundSequence = null
  let outboundSequence = null
  let closePromise = null
  let activeClick = null
  let lifecycleListener = null
  let resolveReady
  let rejectReady
  const pending = new Map()
  const completed = createCompletedLedger()
  const knownInstances = new Set()
  const challenges = new Map()
  const streamReaders = new Map()
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })

  function normalizeError(error, fallbackCode = 'INVALID_MESSAGE') {
    if (
      error instanceof protocol.ProtocolError ||
      (error && protocol.PROTOCOL_ERROR_CODES.includes(error.code))
    ) {
      return error
    }
    return protocolError(fallbackCode)
  }

  function assertActive() {
    if (state !== 'BOOTSTRAPPED' || !port) throw protocolError('PORT_CLOSED')
  }

  function appendCompleted(requestId) {
    if (completed.set.has(requestId)) return
    completed.set.add(requestId)
    completed.queue.push(requestId)
    while (completed.queue.length > maxCompletedRequestIds) {
      completed.set.delete(completed.queue.shift())
    }
  }

  function clearEntryTimer(entry) {
    if (!entry || entry.timer === null) return
    const timer = entry.timer
    entry.timer = null
    try {
      cancelTimeout(timer)
    } catch {
      // A trusted scheduler cannot keep a terminal request authoritative.
    }
  }

  function removeIpcListener(channel, listener) {
    ipcRenderer.removeListener(channel, listener)
  }

  function removePortListener(target, eventName, listener) {
    if (
      target &&
      eventName === 'message' &&
      'onmessage' in target &&
      target.onmessage === listener
    ) {
      target.onmessage = null
    } else if (target && typeof target.removeEventListener === 'function') {
      target.removeEventListener(eventName, listener)
    } else if (target && typeof target.off === 'function') target.off(eventName, listener)
    else if (target && typeof target.removeListener === 'function') {
      target.removeListener(eventName, listener)
    }
  }

  async function close(error = protocolError('PORT_CLOSED')) {
    if (closePromise) return closePromise
    const safeError = normalizeError(error, 'PORT_CLOSED')
    state = 'CLOSED'
    closePromise = (async () => {
      removeIpcListener(manifest.bootstrapChannel, bootstrapListener)
      removeIpcListener(ACTIVATION_NONCE_CHANNEL, activationNonceListener)
      if (document && typeof document.removeEventListener === 'function') {
        document.removeEventListener('click', captureClickListener, true)
        document.removeEventListener('click', bubbleClickListener, false)
      }
      removePortListener(port, 'message', portMessageListener)
      removePortListener(port, 'close', portCloseListener)

      for (const entry of pending.values()) {
        clearEntryTimer(entry)
        entry.reject(safeError)
      }
      pending.clear()
      for (const reader of streamReaders.values()) {
        for (const waiter of reader.waiting) waiter.reject(safeError)
        reader.waiting.length = 0
        reader.frames.length = 0
      }
      streamReaders.clear()
      completed.queue.length = 0
      completed.set.clear()
      knownInstances.clear()
      challenges.clear()
      activeClick = null
      lifecycleListener = null
      inboundSequence = null
      outboundSequence = null

      const activePort = port
      port = null
      if (activePort && !portClosed) {
        portClosed = true
        try {
          activePort.close()
        } catch {
          // Authority and listeners have already been revoked.
        }
      }
    })()
    return closePromise
  }

  function rejectReadyAndClose(error, receivedPorts = []) {
    const safeError = normalizeError(error)
    for (const receivedPort of receivedPorts) {
      if (receivedPort === port) continue
      if (!receivedPort || typeof receivedPort.close !== 'function') continue
      try {
        receivedPort.close()
      } catch {
        // Invalid transferred ports are rejected without exposing their failure.
      }
    }
    if (state === 'NEW' || state === 'BOOTSTRAPPED') rejectReady(safeError)
    void close(safeError)
  }

  function validateDescriptor(value) {
    assertExactKeys(value, DESCRIPTOR_KEYS)
    if (
      value.protocolVersion !== manifest.protocolVersion ||
      value.worldId !== manifest.worldId ||
      value.globalName !== manifest.globalName ||
      !Number.isSafeInteger(value.generation) ||
      value.generation < 1
    ) {
      throw protocolError('INVALID_MESSAGE')
    }
    assertBoundedIdentifier(value.bootstrapInstanceId)
    assertBoundedIdentifier(value.sessionId)
    const receipt = protocol.verifyOperationAuthority(manifest, value.operationAuthority)
    if (
      receipt.catalogDigest !== manifest.operationCatalog.canonicalSha256 ||
      receipt.registryDigest !== manifest.operationSchemaRegistry.canonicalSha256 ||
      receipt.sourceLockDigest !== manifest.operationCatalog.sourceLockDigest ||
      !structuredEqual(receipt.operationIds, manifest.operations)
    ) {
      throw protocolError('BUNDLE_INTEGRITY_FAILED')
    }
  }

  function postPacket(body) {
    assertActive()
    if (!isPlainObject(body)) throw protocolError('INVALID_MESSAGE')
    for (const key of ['protocolVersion', 'generation', 'sequence']) {
      if (Object.hasOwn(body, key)) throw protocolError('INVALID_MESSAGE')
    }
    let packet
    try {
      const candidateSequence = { nextSequence: outboundSequence.nextSequence }
      packet = protocol.encodePortPacket(
        {
          protocolVersion: manifest.protocolVersion,
          generation: descriptor.generation,
          sequence: protocol.allocateSequence(candidateSequence),
          ...body
        },
        {
          direction: 'world-to-main',
          manifest,
          maxPacketBytes,
          now,
          operationAuthority: descriptor.operationAuthority,
          pendingRequestContracts: new Map(
            [...pending].map(([requestId, entry]) => [
              requestId,
              { method: entry.method, payload: entry.payload }
            ])
          )
        }
      )
      port.postMessage(packet)
      outboundSequence.nextSequence = candidateSequence.nextSequence
    } catch (error) {
      const safeError = normalizeError(error)
      if (safeError.teardown) void close(safeError)
      throw safeError
    }
  }

  function beginRequest(methodEntry, instanceId, payload) {
    assertActive()
    assertBoundedIdentifier(instanceId)
    protocol.validateMethodPayload(
      manifest,
      methodEntry.method,
      payload,
      descriptor.operationAuthority
    )
    if (pending.size >= maxInFlightRequests) throw protocolError('INVALID_MESSAGE')

    const requestId = createRequestId()
    assertBoundedIdentifier(requestId)
    if (pending.has(requestId) || completed.set.has(requestId)) {
      throw protocolError('INVALID_MESSAGE')
    }
    knownInstances.add(instanceId)

    let resolveRequest
    let rejectRequest
    const promise = new Promise((resolve, reject) => {
      resolveRequest = resolve
      rejectRequest = reject
    })
    const deadlineMs = now() + methodEntry.timeoutMs
    const entry = {
      deadlineMs,
      instanceId,
      method: methodEntry.method,
      payload,
      reject: rejectRequest,
      resolve: resolveRequest,
      timer: null
    }
    pending.set(requestId, entry)
    try {
      postPacket({
        kind: 'request',
        requestId,
        instanceId,
        method: methodEntry.method,
        payload,
        deadlineMs
      })
      entry.timer = scheduleTimeout(
        () => expireRequest(requestId, entry),
        Math.max(0, deadlineMs - now())
      )
    } catch (error) {
      clearEntryTimer(entry)
      pending.delete(requestId)
      throw error
    }
    return { instanceId, promise, requestId }
  }

  function cancelRequest(request) {
    const entry = pending.get(request.requestId)
    if (!entry) return
    clearEntryTimer(entry)
    pending.delete(request.requestId)
    appendCompleted(request.requestId)
    entry.reject(protocolError('PORT_CLOSED'))
    postPacket({
      kind: 'cancel',
      requestId: request.requestId,
      instanceId: request.instanceId,
      reasonCode: 'client-dispose'
    })
  }

  function expireRequest(requestId, entry) {
    if (pending.get(requestId) !== entry) return
    clearEntryTimer(entry)
    pending.delete(requestId)
    appendCompleted(requestId)
    entry.reject(protocolError('DEADLINE_EXCEEDED'))
    try {
      postPacket({
        kind: 'cancel',
        requestId,
        instanceId: entry.instanceId,
        reasonCode: 'deadline-exceeded'
      })
    } catch {
      // Local authority is already terminal; port teardown owns transport failure.
    }
  }

  function makeReader(methodEntry, instanceId, payload) {
    const request = beginRequest(methodEntry, instanceId, payload)
    const readerState = {
      frames: [],
      instanceId,
      method: methodEntry.method,
      payload,
      requestId: request.requestId,
      terminalError: null,
      waiting: []
    }
    streamReaders.set(request.requestId, readerState)
    void request.promise.catch((error) => {
      if (streamReaders.get(request.requestId) !== readerState) return
      const safeError = normalizeError(error)
      streamReaders.delete(request.requestId)
      readerState.terminalError = safeError
      readerState.frames.length = 0
      for (const waiter of readerState.waiting) waiter.reject(safeError)
      readerState.waiting.length = 0
    })
    let closed = false

    const closeReader = Object.freeze(() => {
      if (closed) return
      closed = true
      streamReaders.delete(request.requestId)
      readerState.terminalError = protocolError('PORT_CLOSED')
      for (const waiter of readerState.waiting) waiter.reject(readerState.terminalError)
      readerState.waiting.length = 0
      readerState.frames.length = 0
      cancelRequest(request)
    })
    const nextFrame = Object.freeze(() => {
      if (readerState.frames.length > 0) return Promise.resolve(readerState.frames.shift())
      if (readerState.terminalError) return Promise.reject(readerState.terminalError)
      if (closed || state !== 'BOOTSTRAPPED') {
        return Promise.reject(protocolError('PORT_CLOSED'))
      }
      return new Promise((resolve, reject) => {
        readerState.waiting.push({ reject, resolve })
      })
    })
    return { closeReader, nextFrame, readerState, request }
  }

  function frameError(frame) {
    const code =
      frame.payload && protocol.PROTOCOL_ERROR_CODES.includes(frame.payload.code)
        ? frame.payload.code
        : 'INVALID_MESSAGE'
    return protocolError(code)
  }

  function makeSubscription(methodEntry, instanceId, payload) {
    const reader = makeReader(methodEntry, instanceId, payload)
    const close = Object.freeze(() => reader.closeReader())
    const next = Object.freeze(async () => {
      const frame = await reader.nextFrame()
      if (frame.frameType === 'data') return frame.payload
      if (frame.frameType === 'eof') return null
      throw frameError(frame)
    })
    return freezeTree({ close, next })
  }

  function makeByteStream(methodEntry, instanceId, payload) {
    const reader = makeReader(methodEntry, instanceId, payload)
    const cancel = Object.freeze(() => reader.closeReader())
    const read = Object.freeze(async () => {
      const frame = await reader.nextFrame()
      if (frame.frameType === 'eof') return null
      if (frame.frameType === 'error') throw frameError(frame)
      const bytes = new TextEncoder().encode(frame.payload.bytes)
      if (bytes.byteLength > 0) {
        postPacket({
          kind: 'credit',
          streamId: reader.request.requestId,
          instanceId,
          creditBytes: bytes.byteLength
        })
      }
      return bytes
    })
    return freezeTree({ cancel, read })
  }

  function makeTerminalStream(methodEntry, instanceId, payload) {
    const reader = makeReader(methodEntry, instanceId, payload)
    const close = Object.freeze(() => reader.closeReader())
    const read = Object.freeze(async () => {
      const frame = await reader.nextFrame()
      if (frame.frameType === 'eof') return null
      if (frame.frameType === 'error') throw frameError(frame)
      const bytes = new TextEncoder().encode(frame.payload.bytes)
      if (bytes.byteLength > 0) {
        postPacket({
          kind: 'credit',
          streamId: reader.request.requestId,
          instanceId,
          creditBytes: bytes.byteLength
        })
      }
      return bytes
    })
    const write = Object.freeze(async (bytes) => {
      if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1) {
        throw protocolError('INVALID_PAYLOAD')
      }
      if (reader.readerState.terminalError || !streamReaders.has(reader.request.requestId)) {
        throw protocolError('PORT_CLOSED')
      }
      let value
      try {
        value = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        throw protocolError('INVALID_PAYLOAD')
      }
      postPacket({
        kind: 'stream',
        streamId: reader.request.requestId,
        instanceId,
        frameType: 'data',
        payload: { bytes: value }
      })
    })
    return freezeTree({ close, read, write })
  }

  async function invokeActivation(methodEntry, instanceId, payload) {
    assertActive()
    assertBoundedIdentifier(instanceId)
    protocol.validateMethodPayload(
      manifest,
      methodEntry.method,
      payload,
      descriptor.operationAuthority
    )
    const click = activeClick
    if (!click || click.method !== methodEntry.method || readUserActivation() !== true) {
      throw protocolError('USER_ACTIVATION_REQUIRED')
    }
    const challenge = challenges.get(methodEntry.method)
    if (!challenge || challenge.challengeId !== click.challengeId) {
      throw protocolError('USER_ACTIVATION_REQUIRED')
    }
    challenges.delete(methodEntry.method)
    if (
      challenge.instanceId !== instanceId ||
      !structuredEqual(challenge.requestPayload, payload)
    ) {
      throw protocolError('USER_ACTIVATION_REQUIRED')
    }
    const redeemed = await redeemActivationChallenge({
      activationControlId: challenge.activationControlId,
      challengeId: challenge.challengeId,
      clickNonce: click.clickNonce,
      generation: descriptor.generation,
      instanceId: challenge.instanceId,
      method: methodEntry.method,
      requestPayload: challenge.requestPayload,
      sessionId: descriptor.sessionId
    })
    if (redeemed !== true) throw protocolError('USER_ACTIVATION_REQUIRED')
    return beginRequest(methodEntry, challenge.instanceId, challenge.requestPayload).promise
  }

  function lifecycleErrorResult(action, revision, code = 'INVALID_LIFECYCLE') {
    return {
      action,
      code,
      revision,
      status: 'error'
    }
  }

  function closedLifecycleResult(value, action, revision) {
    assertExactKeys(value, ['action', 'code', 'revision', 'status'])
    const result = {}
    for (const key of ['action', 'code', 'revision', 'status']) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
        throw protocolError('INVALID_PAYLOAD')
      }
      result[key] = descriptor.value
    }
    protocol.validateSchema(
      manifest.schemas[lifecycleSubscription.resultSchemaId],
      result,
      0,
      manifest.schemas
    )
    if (
      result.action !== action ||
      result.revision !== revision ||
      (result.status === 'ok' && result.code !== 'OK') ||
      (result.status === 'error' && result.code === 'OK') ||
      protocol.utf8ByteLength(result) > lifecycleSubscription.maxResultBytes
    ) {
      throw protocolError('INVALID_PAYLOAD')
    }
    return result
  }

  function registerLifecycleListener(listener) {
    assertActive()
    if (typeof listener !== 'function' || lifecycleListener !== null) {
      throw protocolError('INVALID_MESSAGE')
    }
    const entry = { listener }
    lifecycleListener = entry
    let disposed = false
    return Object.freeze(() => {
      if (disposed) return
      disposed = true
      if (lifecycleListener === entry) lifecycleListener = null
    })
  }

  async function dispatchLifecycleCommand(packet) {
    const action = LIFECYCLE_ACTIONS[packet.eventType]
    if (action === undefined) return
    const revision = packet.payload.revision
    const input = freezeTree(structuredClone({
      action,
      commandEventId: packet.eventId,
      instanceId: packet.instanceId,
      payload: packet.payload
    }))

    let result
    try {
      protocol.validateSchema(
        manifest.schemas[lifecycleSubscription.inputSchemaId],
        input,
        0,
        manifest.schemas
      )
      if (protocol.utf8ByteLength(input) > lifecycleSubscription.maxInputBytes) {
        throw protocolError('PAYLOAD_TOO_LARGE')
      }
      if (lifecycleListener === null) throw protocolError('INVALID_MESSAGE')
      const candidate = await lifecycleListener.listener(input)
      result = closedLifecycleResult(candidate, action, revision)
    } catch {
      result = lifecycleErrorResult(
        action,
        revision,
        action === 'mount' && lifecycleListener !== null
          ? 'MOUNT_FAILED'
          : 'INVALID_LIFECYCLE'
      )
    }

    const eventId = createRequestId()
    assertBoundedIdentifier(eventId)
    postPacket({
      kind: 'event',
      eventId,
      eventType: 'lifecycle.receipt.v1',
      instanceId: packet.instanceId,
      payload: {
        ...result,
        commandEventId: packet.eventId
      }
    })
  }

  function methodFunction(methodEntry) {
    let implementation
    if (methodEntry.userActivation === true) {
      implementation = (instanceId, payload) => invokeActivation(methodEntry, instanceId, payload)
    } else if (methodEntry.direction === 'subscription') {
      implementation = (instanceId, payload) => makeSubscription(methodEntry, instanceId, payload)
    } else if (methodEntry.direction === 'stream') {
      implementation =
        methodEntry.method === 'transport.openTerminal'
          ? (instanceId, payload) => makeTerminalStream(methodEntry, instanceId, payload)
          : (instanceId, payload) => makeByteStream(methodEntry, instanceId, payload)
    } else {
      implementation = (instanceId, payload) => {
        const request = beginRequest(methodEntry, instanceId, payload)
        Object.defineProperty(request.promise, 'cancel', {
          configurable: false,
          enumerable: false,
          value: Object.freeze(() => cancelRequest(request)),
          writable: false
        })
        return request.promise
      }
    }
    return Object.freeze(implementation)
  }

  function buildApi() {
    const root = {}
    for (const methodEntry of manifest.methods) {
      const segments = methodEntry.method.split('.')
      if (segments.length !== 2 || segments.some((segment) => segment.length === 0)) {
        throw protocolError('INVALID_MESSAGE')
      }
      const [namespace, methodName] = segments
      if (!Object.hasOwn(root, namespace)) root[namespace] = {}
      if (Object.hasOwn(root[namespace], methodName)) throw protocolError('INVALID_MESSAGE')
      root[namespace][methodName] = methodFunction(methodEntry)
    }
    const [namespace, methodName] = lifecycleSubscription.subscription.split('.')
    if (
      !namespace ||
      !methodName ||
      lifecycleSubscription.subscription.split('.').length !== 2 ||
      !Object.hasOwn(root, namespace) ||
      Object.hasOwn(root[namespace], methodName)
    ) {
      throw protocolError('INVALID_MESSAGE')
    }
    root[namespace][methodName] = Object.freeze(registerLifecycleListener)
    return freezeTree(root)
  }

  async function handleInbound(packet) {
    try {
      assertActive()
      if (!isPlainObject(packet)) throw protocolError('INVALID_MESSAGE')
      if (packet.protocolVersion !== manifest.protocolVersion) {
        throw protocolError('PROTOCOL_MISMATCH', true)
      }
      if (packet.generation !== descriptor.generation) {
        throw protocolError('STALE_GENERATION', true)
      }
      if (
        !Number.isSafeInteger(inboundSequence.expectedSequence) ||
        inboundSequence.expectedSequence >= Number.MAX_SAFE_INTEGER
      ) {
        throw protocolError('SEQUENCE_EXHAUSTED', true)
      }
      if (
        !Number.isSafeInteger(packet.sequence) ||
        packet.sequence !== inboundSequence.expectedSequence
      ) {
        const code =
          typeof packet.sequence === 'number' && packet.sequence > Number.MAX_SAFE_INTEGER
            ? 'SEQUENCE_EXHAUSTED'
            : 'SEQUENCE_MISMATCH'
        throw protocolError(code, true)
      }

      const isLifecycleMountCandidate =
        packet.kind === 'event' && packet.eventType === 'lifecycle.mount.command.v1'
      const candidateSequence = { expectedSequence: inboundSequence.expectedSequence }
      const decoded = protocol.decodePortPacket(packet, {
        completedRequestIds: completed.set,
        direction: 'main-to-world',
        expectedGeneration: descriptor.generation,
        expectedInstanceIds: isLifecycleMountCandidate ? undefined : knownInstances,
        expectedProtocolVersion: manifest.protocolVersion,
        manifest,
        maxPacketBytes,
        now,
        operationAuthority: descriptor.operationAuthority,
        pendingRequestContracts: new Map([
          ...[...pending].map(([requestId, entry]) => [
            requestId,
            { method: entry.method, payload: entry.payload }
          ]),
          ...[...streamReaders].map(([streamId, entry]) => [
            streamId,
            { method: entry.method, payload: entry.payload }
          ])
        ]),
        pendingRequestIds: new Set(pending.keys()),
        sequenceState: candidateSequence
      })
      if (
        decoded.kind === 'event' &&
        decoded.eventType === 'lifecycle.mount.command.v1'
      ) {
        knownInstances.add(decoded.instanceId)
      }

      if (decoded.kind === 'response') {
        const entry = pending.get(decoded.requestId)
        if (!entry) throw protocolError('INVALID_MESSAGE')
        if (entry.instanceId !== decoded.instanceId) throw protocolError('INSTANCE_MISMATCH')
      } else if (decoded.kind === 'stream') {
        const reader = streamReaders.get(decoded.streamId)
        if (!reader) throw protocolError('INVALID_MESSAGE')
        if (reader.instanceId !== decoded.instanceId) throw protocolError('INSTANCE_MISMATCH')
      } else if (decoded.kind === 'cancel') {
        const entry = pending.get(decoded.requestId)
        const reader = streamReaders.get(decoded.requestId)
        if (!entry && !reader) throw protocolError('INVALID_MESSAGE')
        if (
          (entry && entry.instanceId !== decoded.instanceId) ||
          (reader && reader.instanceId !== decoded.instanceId)
        ) {
          throw protocolError('INSTANCE_MISMATCH')
        }
      }

      inboundSequence.expectedSequence = candidateSequence.expectedSequence

      if (decoded.kind === 'response') {
        const entry = pending.get(decoded.requestId)
        clearEntryTimer(entry)
        pending.delete(decoded.requestId)
        appendCompleted(decoded.requestId)
        if (decoded.status === 'ok') entry.resolve(decoded.payload)
        else {
          const code =
            decoded.payload && protocol.PROTOCOL_ERROR_CODES.includes(decoded.payload.code)
              ? decoded.payload.code
              : 'INVALID_MESSAGE'
          entry.reject(protocolError(code))
        }
      } else if (decoded.kind === 'stream') {
        const reader = streamReaders.get(decoded.streamId)
        const frame = freezeTree({
          frameType: decoded.frameType,
          payload: decoded.payload
        })
        const waiter = reader.waiting.shift()
        if (waiter) waiter.resolve(frame)
        else reader.frames.push(frame)

        if (decoded.frameType === 'eof' || decoded.frameType === 'error') {
          streamReaders.delete(decoded.streamId)
          reader.terminalError =
            decoded.frameType === 'error'
              ? protocolError(decoded.payload.code)
              : protocolError('PORT_CLOSED')
          const entry = pending.get(decoded.streamId)
          if (entry) {
            clearEntryTimer(entry)
            pending.delete(decoded.streamId)
            appendCompleted(decoded.streamId)
            if (decoded.frameType === 'error') entry.reject(reader.terminalError)
            else entry.resolve({ accepted: true })
          }
        }
      } else if (decoded.kind === 'cancel') {
        const terminalError = protocolError('PORT_CLOSED')
        const entry = pending.get(decoded.requestId)
        if (entry) {
          clearEntryTimer(entry)
          pending.delete(decoded.requestId)
          appendCompleted(decoded.requestId)
          entry.reject(terminalError)
        }
        const reader = streamReaders.get(decoded.requestId)
        if (reader) {
          streamReaders.delete(decoded.requestId)
          reader.terminalError = terminalError
          reader.frames.length = 0
          for (const waiter of reader.waiting) waiter.reject(terminalError)
          reader.waiting.length = 0
        }
      } else if (decoded.kind === 'event') {
        await dispatchLifecycleCommand(decoded)
      }
    } catch (error) {
      const safeError = normalizeError(error)
      if (safeError.teardown) await close(safeError)
    }
  }

  function portMessageListener(event) {
    const packet = event && typeof event === 'object' && 'data' in event ? event.data : event
    void handleInbound(packet)
  }

  function portCloseListener() {
    void close(protocolError('PORT_CLOSED'))
  }

  function bootstrapListener(event, value) {
    const receivedPorts = Array.isArray(event?.ports) ? event.ports : []
    if (state !== 'NEW') {
      rejectReadyAndClose(protocolError('INVALID_MESSAGE'), receivedPorts)
      return
    }
    try {
      if (receivedPorts.length !== 1) throw protocolError('INVALID_MESSAGE')
      validateDescriptor(value)
      const receivedPort = receivedPorts[0]
      if (
        !receivedPort ||
        typeof receivedPort.postMessage !== 'function' ||
        typeof receivedPort.close !== 'function'
      ) {
        throw protocolError('INVALID_MESSAGE')
      }

      descriptor = freezeTree(structuredClone(value))
      port = receivedPort
      inboundSequence = { expectedSequence: 1 }
      outboundSequence = { nextSequence: 1 }
      if ('onmessage' in port) {
        port.onmessage = portMessageListener
      } else if (typeof port.addEventListener === 'function') {
        port.addEventListener('message', portMessageListener)
      } else if (typeof port.on === 'function') {
        port.on('message', portMessageListener)
        port.on('close', portCloseListener)
      }
      if (typeof port.start === 'function') port.start()
      const api = buildApi()
      contextBridge.exposeInIsolatedWorld(manifest.worldId, manifest.globalName, api)
      state = 'BOOTSTRAPPED'
      const eventId = createRequestId()
      assertBoundedIdentifier(eventId)
      postPacket({
        kind: 'event',
        eventId,
        eventType: 'runtime.bootstrap.receipt.v1',
        instanceId: descriptor.bootstrapInstanceId,
        payload: { status: 'ready' }
      })
      resolveReady(undefined)
    } catch (error) {
      rejectReadyAndClose(error, receivedPorts)
    }
  }

  function activationNonceListener(_event, value) {
    if (state !== 'BOOTSTRAPPED') return
    try {
      assertExactKeys(value, [
        'activationControlId',
        'challengeId',
        'generation',
        'instanceId',
        'method',
        'protocolVersion',
        'requestPayload'
      ])
      if (
        value.protocolVersion !== manifest.protocolVersion ||
        value.generation !== descriptor.generation
      ) {
        throw protocolError('STALE_GENERATION')
      }
      assertBoundedIdentifier(value.activationControlId)
      assertBoundedIdentifier(value.challengeId)
      assertBoundedIdentifier(value.instanceId)
      const methodEntry = manifest.methods.find((entry) => entry.method === value.method)
      if (!methodEntry || methodEntry.userActivation !== true) {
        throw protocolError('UNKNOWN_METHOD')
      }
      protocol.validateMethodPayload(manifest, value.method, value.requestPayload)
      challenges.set(value.method, freezeTree(JSON.parse(JSON.stringify(value))))
    } catch {
      // Invalid challenges never become authority and are not reflected to either world.
    }
  }

  function captureClickListener(event) {
    activeClick = null
    if (!event || event.isTrusted !== true || !event.target) return
    const keyboardClick = event.detail === 0 && event.target.tagName === 'BUTTON'
    const primaryPointerClick = event.button === 0 && event.detail !== 0
    if (!keyboardClick && !primaryPointerClick) return
    for (const challenge of challenges.values()) {
      if (event.target.id !== challenge.activationControlId) continue
      activeClick = {
        challengeId: challenge.challengeId,
        clickNonce: createClickNonce(),
        method: challenge.method
      }
      return
    }
  }

  function bubbleClickListener() {
    activeClick = null
  }

  ipcRenderer.on(manifest.bootstrapChannel, bootstrapListener)
  ipcRenderer.on(ACTIVATION_NONCE_CHANNEL, activationNonceListener)
  if (document && typeof document.addEventListener === 'function') {
    document.addEventListener('click', captureClickListener, true)
    document.addEventListener('click', bubbleClickListener, false)
  }

  return Object.freeze({
    ready,
    dispose: Object.freeze(() => close(protocolError('PORT_CLOSED'))),
    snapshot: Object.freeze(() =>
      Object.freeze({
        state,
        pendingRequestCount: pending.size,
        completedRequestCount: completed.queue.length,
        completedRequestIds: Object.freeze([...completed.queue]),
        nextExpectedInboundSequence: inboundSequence?.expectedSequence ?? null,
        nextOutboundSequence: outboundSequence?.nextSequence ?? null
      })
    )
  })
}

module.exports = {
  ACTIVATION_NONCE_CHANNEL,
  installPaperclipWorldBootstrap
}
