import protocol from '../security/paperclipWorldProtocol.js'

const {
  PROTOCOL_ERROR_CODES,
  ProtocolError,
  encodeSafeError,
  utf8ByteLength,
  validateMethodPayload,
  verifyOperationAuthority
} = protocol

const REQUEST_CONTEXT_KEYS = Object.freeze(['generation', 'instanceId', 'sessionId', 'signal'])
const PACKET_CONTEXT_KEYS = Object.freeze(['generation', 'instanceId', 'sessionId'])
const CREDIT_KEYS = Object.freeze([
  'creditBytes',
  'generation',
  'instanceId',
  'kind',
  'protocolVersion',
  'sequence',
  'streamId'
])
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

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

function validateOptions(options) {
  if (
    !hasExactKeys(options, [
      'manifest',
      'maxActiveStreams',
      'openTerminal',
      'operationAuthority'
    ]) ||
    !isPlainObject(options.manifest) ||
    !isPlainObject(options.operationAuthority) ||
    typeof options.openTerminal !== 'function' ||
    !Number.isSafeInteger(options.maxActiveStreams) ||
    options.maxActiveStreams < 1 ||
    options.maxActiveStreams > 1024
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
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
    packet.method !== 'transport.openTerminal' ||
    packet.generation !== context.generation ||
    packet.instanceId !== context.instanceId ||
    !IDENTIFIER_PATTERN.test(packet.requestId) ||
    !Number.isSafeInteger(packet.deadlineMs)
  ) {
    fail()
  }
}

function validateOperation(operation) {
  if (
    !isPlainObject(operation) ||
    operation.capabilityMethod !== 'transport.openTerminal' ||
    operation.stream !== 'websocket' ||
    operation.responseSchemaId !== null ||
    typeof operation.eventSchemaId !== 'string' ||
    !Array.isArray(operation.idBindings) ||
    operation.idBindings.length !== 1 ||
    operation.idBindings[0] !== 'setupSessionId' ||
    !isPlainObject(operation.mainTarget) ||
    operation.mainTarget.method !== 'GET' ||
    operation.mainTarget.pathTemplate !==
      '/environment-custom-image-setup-sessions/{setupSessionId}/terminal/ws' ||
    !Number.isSafeInteger(operation.maxFrameBytes) ||
    operation.maxFrameBytes < 1 ||
    !Number.isSafeInteger(operation.initialCreditBytes) ||
    operation.initialCreditBytes < 1
  ) {
    fail('BUNDLE_INTEGRITY_FAILED')
  }
}

function validateHandle(handle) {
  if (
    !hasExactKeys(handle, ['close', 'read', 'write']) ||
    typeof handle.close !== 'function' ||
    typeof handle.read !== 'function' ||
    typeof handle.write !== 'function'
  ) {
    fail()
  }
}

function terminalResult(result) {
  if (!isPlainObject(result) || typeof result.kind !== 'string') fail()
  if (result.kind === 'data') {
    if (!hasExactKeys(result, ['bytes', 'kind']) || typeof result.bytes !== 'string') fail()
    return result
  }
  if (result.kind === 'eof') {
    if (!hasExactKeys(result, ['kind'])) fail()
    return result
  }
  if (result.kind === 'error') {
    if (!hasExactKeys(result, ['code', 'kind']) || !PROTOCOL_ERROR_CODES.includes(result.code)) {
      fail()
    }
    return result
  }
  fail()
}

function abortReason(signal) {
  return signal.reason instanceof Error ? signal.reason : new ProtocolError('PORT_CLOSED')
}

export class TerminalStreamRegistry {
  #activeStreams = new Map()
  #authority
  #capacity
  #enabledOperationIds
  #manifest
  #openTerminal
  #operations

  constructor(options) {
    validateOptions(options)
    this.#manifest = deepFreeze(structuredClone(options.manifest))
    this.#authority = deepFreeze(structuredClone(options.operationAuthority))
    const receipt = verifyOperationAuthority(this.#manifest, this.#authority)
    this.#enabledOperationIds = new Set(receipt.operationIds)
    this.#operations = new Map(
      this.#authority.catalog.operations.map((operation) => [operation.operationId, operation])
    )
    this.#openTerminal = options.openTerminal
    this.#capacity = options.maxActiveStreams
  }

  async open(packet, context, sendFrame) {
    validateRequest(packet, context)
    if (typeof sendFrame !== 'function') fail()
    validateMethodPayload(this.#manifest, packet.method, packet.payload, this.#authority)
    const operationId = packet.payload.operationId
    if (!this.#enabledOperationIds.has(operationId)) fail('UNKNOWN_METHOD')
    const operation = this.#operations.get(operationId)
    validateOperation(operation)
    if (
      context.signal.aborted ||
      this.#activeStreams.has(packet.requestId) ||
      this.#activeStreams.size >= this.#capacity
    ) {
      if (context.signal.aborted) throw abortReason(context.signal)
      fail()
    }

    const setupSessionId = packet.payload.input.setupSessionId
    const descriptor = Object.freeze({
      operationId,
      method: operation.mainTarget.method,
      path: operation.mainTarget.pathTemplate.replace(
        '{setupSessionId}',
        encodeURIComponent(setupSessionId)
      ),
      deadlineMs: packet.deadlineMs,
      signal: context.signal
    })
    const handle = this.#openTerminal(descriptor)
    validateHandle(handle)
    const completion = deferred()
    const entry = {
      completion,
      creditBytes: operation.initialCreditBytes,
      generation: context.generation,
      handle,
      instanceId: context.instanceId,
      operation,
      pumpPromise: null,
      sendFrame,
      sessionId: context.sessionId,
      signal: context.signal,
      streamId: packet.requestId,
      terminal: false,
      writePromise: Promise.resolve()
    }
    const abort = () => this.#abort(entry)
    entry.abort = abort
    this.#activeStreams.set(entry.streamId, entry)
    context.signal.addEventListener('abort', abort, { once: true })
    if (context.signal.aborted) abort()
    else void this.#pump(entry)

    try {
      await completion.promise
      return Object.freeze({ accepted: true })
    } finally {
      context.signal.removeEventListener('abort', abort)
      this.#activeStreams.delete(entry.streamId)
    }
  }

  async receiveFrame(packet, context) {
    validateIdentityContext(context, PACKET_CONTEXT_KEYS)
    if (
      !hasExactKeys(packet, STREAM_KEYS) ||
      packet.kind !== 'stream' ||
      packet.frameType !== 'data' ||
      packet.generation !== context.generation ||
      packet.instanceId !== context.instanceId ||
      !IDENTIFIER_PATTERN.test(packet.streamId) ||
      !hasExactKeys(packet.payload, ['bytes']) ||
      typeof packet.payload.bytes !== 'string'
    ) {
      fail()
    }
    const entry = this.#ownedEntry(packet.streamId, context)
    const bytes = utf8ByteLength(packet.payload.bytes)
    if (bytes < 1 || bytes > entry.operation.maxFrameBytes) fail('PAYLOAD_TOO_LARGE')

    const precedingWrite = entry.writePromise
    const currentWrite = precedingWrite.then(async () => {
      if (!this.#isActive(entry)) throw new ProtocolError('PORT_CLOSED')
      await entry.handle.write(packet.payload.bytes)
    })
    entry.writePromise = currentWrite.catch(() => undefined)
    try {
      await currentWrite
    } catch (error) {
      if (this.#isActive(entry)) this.#finishWithError(entry, error)
      throw error
    }
  }

  async grantCredit(packet, context) {
    validateIdentityContext(context, PACKET_CONTEXT_KEYS)
    if (
      !hasExactKeys(packet, CREDIT_KEYS) ||
      packet.kind !== 'credit' ||
      packet.generation !== context.generation ||
      packet.instanceId !== context.instanceId ||
      !IDENTIFIER_PATTERN.test(packet.streamId) ||
      !Number.isSafeInteger(packet.creditBytes) ||
      packet.creditBytes < 1
    ) {
      fail()
    }
    const entry = this.#ownedEntry(packet.streamId, context)
    if (entry.creditBytes + packet.creditBytes > entry.operation.initialCreditBytes) fail()
    entry.creditBytes += packet.creditBytes
    await this.#pump(entry)
  }

  snapshot() {
    return Object.freeze({
      schemaVersion: 1,
      activeStreams: this.#activeStreams.size,
      capacity: this.#capacity
    })
  }

  #ownedEntry(streamId, context) {
    const entry = this.#activeStreams.get(streamId)
    if (!entry) fail()
    if (
      entry.instanceId !== context.instanceId ||
      entry.sessionId !== context.sessionId ||
      entry.generation !== context.generation
    ) {
      fail('INSTANCE_MISMATCH')
    }
    return entry
  }

  #abort(entry) {
    if (!this.#isActive(entry)) return
    entry.terminal = true
    this.#activeStreams.delete(entry.streamId)
    const reason = abortReason(entry.signal)
    try {
      entry.handle.close(reason)
    } catch {
      // The 009 owner is already terminal; the driver cannot retain the socket.
    }
    entry.completion.reject(reason)
  }

  #finish(entry) {
    if (!this.#isActive(entry)) return
    entry.terminal = true
    this.#activeStreams.delete(entry.streamId)
    entry.completion.resolve()
  }

  #finishWithError(entry, error) {
    if (!this.#isActive(entry)) return
    const safeError = encodeSafeError(error)
    try {
      entry.sendFrame({
        kind: 'stream',
        streamId: entry.streamId,
        instanceId: entry.instanceId,
        frameType: 'error',
        payload: safeError
      })
      this.#finish(entry)
    } catch (sendError) {
      entry.terminal = true
      this.#activeStreams.delete(entry.streamId)
      try {
        entry.handle.close(sendError)
      } catch {
        // The failed 009 send already revoked the terminal authority.
      }
      entry.completion.reject(sendError)
    }
  }

  #isActive(entry) {
    return !entry.terminal && this.#activeStreams.get(entry.streamId) === entry
  }

  #pump(entry) {
    if (!this.#isActive(entry)) return Promise.resolve()
    if (entry.pumpPromise !== null) return entry.pumpPromise
    entry.pumpPromise = this.#runPump(entry).finally(() => {
      entry.pumpPromise = null
    })
    return entry.pumpPromise
  }

  async #runPump(entry) {
    try {
      while (this.#isActive(entry) && entry.creditBytes > 0) {
        const result = terminalResult(await entry.handle.read(entry.creditBytes))
        if (!this.#isActive(entry)) return
        if (result.kind === 'data') {
          const bytes = utf8ByteLength(result.bytes)
          if (bytes < 1 || bytes > entry.creditBytes || bytes > entry.operation.maxFrameBytes) {
            fail('PAYLOAD_TOO_LARGE')
          }
          entry.sendFrame({
            kind: 'stream',
            streamId: entry.streamId,
            instanceId: entry.instanceId,
            frameType: 'data',
            payload: { bytes: result.bytes }
          })
          entry.creditBytes -= bytes
          continue
        }
        if (result.kind === 'eof') {
          entry.sendFrame({
            kind: 'stream',
            streamId: entry.streamId,
            instanceId: entry.instanceId,
            frameType: 'eof',
            payload: {}
          })
          this.#finish(entry)
          return
        }
        this.#finishWithError(entry, new ProtocolError(result.code))
        return
      }
    } catch (error) {
      this.#finishWithError(entry, error)
    }
  }
}
