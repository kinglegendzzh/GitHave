import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  canonicalCatalogDigest,
  canonicalRegistryDigest
} from '../../scripts/paperclip/verify-operation-catalog.mjs'
import { canonicalSourceLockDigest } from '../../scripts/paperclip/verify-source-lock.mjs'

const require = createRequire(import.meta.url)
const {
  ACTIVATION_NONCE_CHANNEL,
  installPaperclipWorldBootstrap
} = require('../../src/preload/paperclipWorld.js')
const { loadCapabilityManifest } = require('../../src/main/security/paperclipWorldProtocol.js')

const manifest = loadCapabilityManifest()
const REPOSITORY_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const catalog = JSON.parse(readFileSync(
  `${REPOSITORY_ROOT}/config/paperclip-transport-operations.json`,
  'utf8'
))
const registry = JSON.parse(readFileSync(
  `${REPOSITORY_ROOT}/config/paperclip-transport-schemas.json`,
  'utf8'
))
const sourceLock = JSON.parse(readFileSync(
  `${REPOSITORY_ROOT}/vendor/paperclip/source-locks/epoch-30.json`,
  'utf8'
))
const currentSourceLockDigest = canonicalSourceLockDigest(sourceLock)
assert.equal(manifest.bundle.sourceLockDigest, currentSourceLockDigest)
assert.equal(manifest.operationCatalog.sourceLockDigest, currentSourceLockDigest)
const NOW = 50_000
const COMPANIES_OPERATION_ID = 'paperclip.embedded.companies.list.v2'
const BOARD_CHAT_OPERATION_ID = 'paperclip.embedded.boardchat.open.v2'
const LIVE_OPERATION_ID = 'paperclip.embedded.live.subscribe.v2'

function publicOperationAuthority() {
  return {
    catalog: {
      canonicalSha256: canonicalCatalogDigest(catalog),
      catalogVersion: catalog.catalogVersion,
      operations: catalog.operations.map((operation) => ({
        operationId: operation.operationId,
        capabilityMethod: operation.capabilityMethod,
        requestSchemaId: operation.requestSchemaId,
        responseSchemaId: operation.responseSchemaId,
        eventSchemaId: operation.eventSchemaId,
        stream: operation.stream,
        maxRequestBytes: operation.maxRequestBytes,
        maxResponseBytes: operation.maxResponseBytes,
        maxFrameBytes: operation.maxFrameBytes,
        timeoutMs: operation.timeoutMs,
        initialCreditBytes: operation.initialCreditBytes
      })),
      protocolVersion: catalog.protocolVersion,
      sourceLockDigest: canonicalSourceLockDigest(sourceLock),
      sourceTree: catalog.sourceTree
    },
    registry: {
      canonicalSha256: canonicalRegistryDigest(registry),
      document: structuredClone(registry)
    }
  }
}

function fakeScheduler(start = NOW) {
  let clock = start
  let nextId = 0
  const tasks = new Map()
  return {
    cancelTimeout(id) {
      tasks.delete(id)
    },
    now: () => clock,
    pendingCount: () => tasks.size,
    scheduleTimeout(callback, delayMs) {
      const id = ++nextId
      tasks.set(id, { callback, dueAt: clock + delayMs })
      return id
    },
    advance(milliseconds) {
      clock += milliseconds
      while (true) {
        const ready = [...tasks.entries()]
          .filter(([, task]) => task.dueAt <= clock)
          .sort((left, right) => left[1].dueAt - right[1].dueAt || left[0] - right[0])
        if (ready.length === 0) break
        const [id, task] = ready[0]
        tasks.delete(id)
        task.callback()
      }
    }
  }
}

function outcomeWithin(promise, milliseconds = 25) {
  return Promise.race([
    promise.then(
      (value) => ({ state: 'fulfilled', value }),
      (error) => ({ error, state: 'rejected' })
    ),
    new Promise((resolve) => setTimeout(() => resolve({ state: 'timeout' }), milliseconds))
  ])
}

class FakePort extends EventEmitter {
  constructor() {
    super()
    this.closed = 0
    this.sent = []
    this.started = 0
  }

  close() {
    this.closed += 1
  }

  deliver(packet) {
    this.emit('message', { data: structuredClone(packet) })
  }

  postMessage(packet) {
    this.sent.push(structuredClone(packet))
  }

  start() {
    this.started += 1
  }
}

class WebMessagePort {
  constructor() {
    this.closed = 0
    this.listeners = new Set()
    this.onmessage = null
    this.sent = []
    this.started = 0
  }

  addEventListener(type, listener) {
    if (type === 'message') this.listeners.add(listener)
  }

  close() {
    this.closed += 1
  }

  deliver(packet) {
    const data = structuredClone(packet)
    const event = Object.create({ data })
    if (typeof this.onmessage === 'function') this.onmessage(event)
    for (const listener of this.listeners) listener(event)
  }

  postMessage(packet) {
    this.sent.push(structuredClone(packet))
  }

  removeEventListener(type, listener) {
    if (type === 'message') this.listeners.delete(listener)
  }

  start() {
    this.started += 1
  }
}

class FakeDocument {
  constructor() {
    this.listeners = { capture: [], bubble: [] }
  }

  addEventListener(type, listener, options = {}) {
    if (type !== 'click') return
    const phase = options === true || options.capture === true ? 'capture' : 'bubble'
    this.listeners[phase].push(listener)
  }

  dispatchClick(event, targetListener = () => undefined) {
    for (const listener of this.listeners.capture) listener(event)
    targetListener(event)
    for (const listener of this.listeners.bubble) listener(event)
  }

  dispatchKey() {
    // The bridge deliberately installs no keyboard-input authority listener.
  }

  removeEventListener(type, listener, options = {}) {
    if (type !== 'click') return
    const phase = options === true || options.capture === true ? 'capture' : 'bubble'
    this.listeners[phase] = this.listeners[phase].filter((entry) => entry !== listener)
  }
}

function descriptor(overrides = {}) {
  return {
    bootstrapInstanceId: 'githave-paperclip-bootstrap',
    protocolVersion: 1,
    worldId: 1001,
    globalName: 'paperclipHost',
    sessionId: 'session-1',
    generation: 1,
    operationAuthority: publicOperationAuthority(),
    ...overrides
  }
}

function descriptorWithAuthorityMutation(mutator) {
  const value = descriptor()
  mutator(value.operationAuthority)
  return value
}

function responsePacket(sequence, outbound, payload = { status: 'ready' }) {
  return {
    protocolVersion: 1,
    generation: outbound.generation,
    sequence,
    kind: 'response',
    requestId: outbound.requestId,
    instanceId: outbound.instanceId,
    status: 'ok',
    payload
  }
}

function errorResponsePacket(sequence, outbound, code = 'UNKNOWN_METHOD') {
  const messages = {
    UNKNOWN_METHOD: 'The capability method is not allowed.'
  }
  return {
    protocolVersion: 1,
    generation: outbound.generation,
    sequence,
    kind: 'response',
    requestId: outbound.requestId,
    instanceId: outbound.instanceId,
    status: 'error',
    payload: { code, message: messages[code] }
  }
}

function streamPacket(sequence, outbound, frameType, payload) {
  return {
    protocolVersion: 1,
    generation: outbound.generation,
    sequence,
    kind: 'stream',
    streamId: outbound.requestId,
    instanceId: outbound.instanceId,
    frameType,
    payload
  }
}

function lifecycleCommandPacket(sequence, eventType, payload, overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 1,
    sequence,
    kind: 'event',
    eventId: `${eventType}-${sequence}`,
    eventType,
    instanceId: 'instance-a',
    payload,
    ...overrides
  }
}

function hasCode(code) {
  return (error) => error?.code === code
}

function createFixture(options = {}) {
  const contextCalls = []
  const ipcRenderer = new EventEmitter()
  const document = options.document || new FakeDocument()
  let requestCounter = 0
  let clickCounter = 0
  const contextBridge = {
    exposeInIsolatedWorld(worldId, globalName, api) {
      if (options.exposureError) throw options.exposureError
      contextCalls.push({ kind: 'isolated', worldId, globalName, api })
    },
    exposeInMainWorld() {
      contextCalls.push({ kind: 'main' })
    }
  }
  const controller = installPaperclipWorldBootstrap({
    contextBridge,
    ipcRenderer,
    manifest,
    document,
    now: options.now || (() => NOW),
    createRequestId: () => `request-${++requestCounter}`,
    createClickNonce: () => `private-click-${++clickCounter}`,
    readUserActivation: options.readUserActivation || (() => true),
    redeemActivationChallenge: options.redeemActivationChallenge || (async () => true),
    maxInFlightRequests: options.maxInFlightRequests || 3,
    maxCompletedRequestIds: options.maxCompletedRequestIds || 2,
    scheduleTimeout: options.scheduleTimeout || setTimeout,
    cancelTimeout: options.cancelTimeout || clearTimeout
  })
  return { contextCalls, controller, document, ipcRenderer }
}

async function bootstrap(options = {}) {
  const fixture = createFixture(options)
  const port = new FakePort()
  fixture.ipcRenderer.emit(
    manifest.bootstrapChannel,
    { ports: [port] },
    descriptor(options.descriptor)
  )
  await fixture.controller.ready
  const bootstrapReceipt = port.sent.shift()
  return {
    ...fixture,
    api: fixture.contextCalls[0].api,
    bootstrapReceipt,
    port
  }
}

function collectLeafPaths(value, prefix = '') {
  const paths = []
  for (const key of Object.keys(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value[key] === 'function') paths.push(path)
    else paths.push(...collectLeafPaths(value[key], path))
  }
  return paths
}

function assertRecursivelyFrozen(value, seen = new Set()) {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return
  if (seen.has(value)) return
  seen.add(value)
  assert.equal(Object.isFrozen(value), true)
  for (const child of Object.values(value)) assertRecursivelyFrozen(child, seen)
}

test('exposes the exact frozen API and one closed local lifecycle listener', async () => {
  const { api, contextCalls, controller, port } = await bootstrap()

  assert.equal(port.started, 1)
  assert.equal(contextCalls.length, 1)
  assert.deepEqual(
    { kind: contextCalls[0].kind, worldId: contextCalls[0].worldId, globalName: contextCalls[0].globalName },
    { kind: 'isolated', worldId: 1001, globalName: 'paperclipHost' }
  )
  assert.deepEqual(
    collectLeafPaths(api).sort(),
    [
      ...manifest.methods.map((entry) => entry.method),
      ...manifest.localSubscriptions.map((entry) => entry.subscription)
    ].sort()
  )
  assertRecursivelyFrozen(api)
  assert.equal(Object.hasOwn(api, 'invoke'), false)
  assert.equal(Object.hasOwn(api, 'ipcRenderer'), false)

  const listenerInputs = []
  const disposeListener = api.lifecycle.onHostEvent(async (input) => {
    assertRecursivelyFrozen(input)
    listenerInputs.push(input)
    return {
      action: input.action,
      code: 'OK',
      revision: input.payload.revision,
      status: 'ok'
    }
  })
  assert.equal(typeof disposeListener, 'function')
  assert.equal(Object.isFrozen(disposeListener), true)
  assert.throws(
    () => api.lifecycle.onHostEvent(() => undefined),
    hasCode('INVALID_MESSAGE')
  )

  const mount = lifecycleCommandPacket(1, 'lifecycle.mount.command.v1', {
    initialLocation: {
      entityIds: { companyId: 'company-1', projectId: 'project-1' },
      revision: 1,
      view: 'tasks'
    },
    portalId: 'portal-1',
    revision: 1,
    rootId: 'root-1',
    theme: 'system'
  })
  port.deliver(mount)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(listenerInputs, [{
    action: 'mount',
    commandEventId: mount.eventId,
    instanceId: 'instance-a',
    payload: mount.payload
  }])
  assert.deepEqual(port.sent[0], {
    protocolVersion: 1,
    generation: 1,
    sequence: 2,
    kind: 'event',
    eventId: 'request-2',
    eventType: 'lifecycle.receipt.v1',
    instanceId: 'instance-a',
    payload: {
      action: 'mount',
      code: 'OK',
      commandEventId: mount.eventId,
      revision: 1,
      status: 'ok'
    }
  })

  disposeListener()
  disposeListener()
  const navigate = lifecycleCommandPacket(2, 'lifecycle.navigate.command.v1', {
    location: {
      entityIds: { companyId: 'company-1' },
      revision: 2,
      view: 'agents'
    },
    revision: 2
  })
  port.deliver(navigate)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(port.sent[1].payload, {
    action: 'navigate',
    code: 'INVALID_LIFECYCLE',
    commandEventId: navigate.eventId,
    revision: 2,
    status: 'error'
  })

  const disposeThrowingListener = api.lifecycle.onHostEvent(() => {
    throw new Error('private listener diagnostic')
  })
  const throwingMount = lifecycleCommandPacket(3, 'lifecycle.mount.command.v1', {
    initialLocation: {
      entityIds: {},
      revision: 3,
      view: 'project'
    },
    portalId: 'portal-1',
    revision: 3,
    rootId: 'root-1',
    theme: 'dark'
  })
  port.deliver(throwingMount)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(port.sent[2].payload, {
    action: 'mount',
    code: 'MOUNT_FAILED',
    commandEventId: throwingMount.eventId,
    revision: 3,
    status: 'error'
  })
  assert.doesNotMatch(JSON.stringify(port.sent[2]), /private|diagnostic/i)
  disposeThrowingListener()

  const disposeInvalidListener = api.lifecycle.onHostEvent(() => ({
    action: 'mount',
    code: 'OK',
    revision: 999,
    status: 'ok'
  }))
  const disposeCommand = lifecycleCommandPacket(
    4,
    'lifecycle.dispose.command.v1',
    { revision: 4 }
  )
  port.deliver(disposeCommand)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(port.sent[3].payload, {
    action: 'dispose',
    code: 'INVALID_LIFECYCLE',
    commandEventId: disposeCommand.eventId,
    revision: 4,
    status: 'error'
  })
  assert.deepEqual(port.sent.map(({ sequence }) => sequence), [2, 3, 4, 5])

  for (const key of ['ack', 'eventType', 'port', 'rawPort', 'send', 'sequence']) {
    assert.equal(Object.hasOwn(api.lifecycle.onHostEvent, key), false)
  }
  const sentBeforeDispose = port.sent.length
  disposeInvalidListener()
  api.lifecycle.onHostEvent(() => {
    throw new Error('disposed listener ran')
  })
  await controller.dispose('fixture-complete')
  port.deliver(lifecycleCommandPacket(6, 'lifecycle.dispose.command.v1', { revision: 5 }))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(port.sent.length, sentBeforeDispose)
  assert.equal(port.listenerCount('message'), 0)
  assert.throws(
    () => api.lifecycle.onHostEvent(() => undefined),
    hasCode('PORT_CLOSED')
  )
})

test('sends one bootstrap-ready PortPacket only after isolated-world exposure succeeds', async () => {
  const fixture = await bootstrap()
  assert.deepEqual(fixture.bootstrapReceipt, {
    protocolVersion: 1,
    generation: 1,
    sequence: 1,
    kind: 'event',
    eventId: 'request-1',
    eventType: 'runtime.bootstrap.receipt.v1',
    instanceId: 'githave-paperclip-bootstrap',
    payload: { status: 'ready' }
  })
  assert.equal(fixture.contextCalls.length, 1)

  const failed = createFixture({ exposureError: new Error('exposure failed') })
  const failedPort = new FakePort()
  failed.ipcRenderer.emit(
    manifest.bootstrapChannel,
    { ports: [failedPort] },
    descriptor()
  )
  await assert.rejects(failed.controller.ready, hasCode('INVALID_MESSAGE'))
  assert.equal(failedPort.sent.length, 0)
  assert.equal(failedPort.closed, 1)
})

test('accepts bootstrap exactly once with one port and an exact descriptor', async () => {
  const invalidCases = [
    { code: 'INVALID_MESSAGE', ports: [], value: descriptor() },
    { code: 'INVALID_MESSAGE', ports: [new FakePort(), new FakePort()], value: descriptor() },
    { code: 'INVALID_MESSAGE', ports: [new FakePort()], value: descriptor({ protocolVersion: 2 }) },
    { code: 'INVALID_MESSAGE', ports: [new FakePort()], value: descriptor({ worldId: 0 }) },
    { code: 'INVALID_MESSAGE', ports: [new FakePort()], value: descriptor({ globalName: 'other' }) },
    { code: 'INVALID_MESSAGE', ports: [new FakePort()], value: { ...descriptor(), extra: true } },
    {
      code: 'BUNDLE_INTEGRITY_FAILED',
      ports: [new FakePort()],
      value: descriptorWithAuthorityMutation((authority) => {
        authority.catalog.canonicalSha256 = '0'.repeat(64)
      })
    },
    {
      code: 'BUNDLE_INTEGRITY_FAILED',
      ports: [new FakePort()],
      value: descriptorWithAuthorityMutation((authority) => {
        authority.registry.document.definitions[
          'paperclip.embedded.companies.list.v2.request.v2'
        ].properties.unlocked = { type: 'boolean' }
      })
    },
    {
      code: 'BUNDLE_INTEGRITY_FAILED',
      ports: [new FakePort()],
      value: descriptorWithAuthorityMutation((authority) => {
        authority.catalog.operations[0].mainTarget = { method: 'GET', path: '/companies' }
      })
    }
  ]

  for (const invalid of invalidCases) {
    const fixture = createFixture()
    fixture.ipcRenderer.emit(manifest.bootstrapChannel, { ports: invalid.ports }, invalid.value)
    await assert.rejects(fixture.controller.ready, hasCode(invalid.code))
    assert.deepEqual(fixture.contextCalls, [])
    for (const port of invalid.ports) assert.equal(port.closed, 1)
  }

  const fixture = await bootstrap()
  const duplicate = new FakePort()
  fixture.ipcRenderer.emit(manifest.bootstrapChannel, { ports: [duplicate] }, descriptor())
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(duplicate.closed, 1)
  assert.equal(fixture.port.closed, 1)
  await assert.rejects(
    Promise.resolve().then(() => fixture.api.runtime.status('instance-a', {})),
    hasCode('PORT_CLOSED')
  )
})

test('fixes each public function to one method and shares outbound sequence across facades', async () => {
  const { api, port } = await bootstrap()
  const first = api.runtime.status('instance-a', {})
  const second = api.transport.request('instance-b', {
    operationId: COMPANIES_OPERATION_ID,
    input: {}
  })

  assert.deepEqual(port.sent.map((packet) => packet.sequence), [2, 3])
  assert.deepEqual(port.sent.map((packet) => packet.method), [
    'runtime.status',
    'transport.request'
  ])
  assert.deepEqual(port.sent.map((packet) => packet.instanceId), ['instance-a', 'instance-b'])
  assert.equal(port.sent.some((packet) => Object.hasOwn(packet, 'channel')), false)

  port.deliver(responsePacket(1, port.sent[0], { status: 'ready' }))
  const companies = [{
    id: 'company-1',
    issuePrefix: 'GH',
    name: 'Company 1',
    status: 'active'
  }]
  port.deliver(responsePacket(2, port.sent[1], companies))
  assert.deepEqual(await outcomeWithin(first), {
    state: 'fulfilled',
    value: { status: 'ready' }
  })
  assert.deepEqual(await outcomeWithin(second), {
    state: 'fulfilled',
    value: companies
  })

  await assert.rejects(
    Promise.resolve().then(() => api.runtime.status('instance-a', { method: 'host.openFile' })),
    hasCode('INVALID_PAYLOAD')
  )
  assert.equal(port.sent.length, 2)
})

test('sends only descriptor-allowed literal operations and rejects aliases before posting', async () => {
  const { api, port } = await bootstrap()
  const invalidPayloads = [
    [{ operationId: 'paperclip.embedded.unknown.v2', input: {} }, 'UNKNOWN_METHOD'],
    [{ routeId: COMPANIES_OPERATION_ID, input: {} }, 'INVALID_MESSAGE'],
    [{ operationId: COMPANIES_OPERATION_ID, input: { unexpected: true } }, 'INVALID_PAYLOAD'],
    [{ operationId: COMPANIES_OPERATION_ID, input: {}, method: 'GET' }, 'INVALID_PAYLOAD']
  ]
  for (const [payload, code] of invalidPayloads) {
    await assert.rejects(
      Promise.resolve().then(() => api.transport.request('instance-a', payload)),
      hasCode(code)
    )
  }
  assert.equal(port.sent.length, 0)
})

test('receives responses from a Chromium Web MessagePort without EventEmitter methods', async () => {
  const fixture = createFixture()
  const port = new WebMessagePort()
  fixture.ipcRenderer.emit(manifest.bootstrapChannel, { ports: [port] }, descriptor())
  await fixture.controller.ready
  assert.equal(typeof port.onmessage, 'function')
  assert.equal(port.sent.shift().eventType, 'runtime.bootstrap.receipt.v1')
  const api = fixture.contextCalls[0].api
  const pending = api.runtime.status('instance-a', {})
  port.deliver(responsePacket(1, port.sent[0], { status: 'web-port-ready' }))

  const outcome = await Promise.race([
    pending,
    new Promise((resolve) => setTimeout(() => resolve('response-timeout'), 25))
  ])
  assert.deepEqual(outcome, { status: 'web-port-ready' })
  await fixture.controller.dispose('fixture-complete')
  assert.equal(port.onmessage, null)
  assert.equal(port.listeners.size, 0)
})

test('returns locked subscription and byte facades while preserving one sequence space', async () => {
  const { api, controller, port } = await bootstrap()
  const subscription = api.transport.subscribeLive('instance-a', {
    operationId: LIVE_OPERATION_ID,
    input: { companyId: 'company-1' }
  })
  const reader = api.transport.openByteStream('instance-b', {
    operationId: BOARD_CHAT_OPERATION_ID,
    input: {
      companyId: 'company-1',
      issueId: 'issue-1',
      prompt: 'Summarize the issue'
    }
  })

  assert.deepEqual(Object.keys(subscription).sort(), ['close', 'next'])
  assert.deepEqual(Object.keys(reader).sort(), ['cancel', 'read'])
  assertRecursivelyFrozen(reader)
  assert.equal(Object.values(reader).includes(port), false)
  assert.deepEqual(port.sent.map((packet) => packet.sequence), [2, 3])

  subscription.close()
  reader.cancel()
  assert.deepEqual(port.sent.map((packet) => packet.sequence), [2, 3, 4, 5])
  assert.deepEqual(port.sent.slice(2).map((packet) => packet.kind), ['cancel', 'cancel'])
  await controller.dispose('fixture-complete')
})

test('expires local requests and delivers exact stream frames before terminal cleanup', async () => {
  const scheduler = fakeScheduler()
  const expiring = await bootstrap({
    now: scheduler.now,
    scheduleTimeout: scheduler.scheduleTimeout,
    cancelTimeout: scheduler.cancelTimeout
  })
  const expired = expiring.api.runtime.status('instance-a', {})
  scheduler.advance(2000)
  const expiredOutcome = await outcomeWithin(expired)
  assert.equal(expiredOutcome.state, 'rejected')
  assert.equal(expiredOutcome.error?.code, 'DEADLINE_EXCEEDED')
  assert.equal(scheduler.pendingCount(), 0)
  assert.equal(expiring.controller.snapshot().pendingRequestCount, 0)
  assert.deepEqual(expiring.port.sent.map((packet) => packet.kind), ['request', 'cancel'])
  await expiring.controller.dispose('fixture-complete')

  const streaming = await bootstrap()
  const reader = streaming.api.transport.openByteStream('instance-a', {
    operationId: BOARD_CHAT_OPERATION_ID,
    input: {
      companyId: 'company-1',
      issueId: 'issue-1',
      prompt: 'Summarize the issue'
    }
  })
  const outbound = streaming.port.sent[0]
  streaming.port.deliver(responsePacket(1, outbound, { accepted: true }))
  const firstRead = reader.read()
  streaming.port.deliver(streamPacket(2, outbound, 'data', { bytes: 'one' }))
  const firstOutcome = await outcomeWithin(firstRead)
  assert.equal(firstOutcome.state, 'fulfilled')
  assert.deepEqual(Array.from(firstOutcome.value), [111, 110, 101])
  assert.equal(streaming.port.sent.at(-1).kind, 'credit')
  assert.equal(streaming.port.sent.at(-1).creditBytes, 3)
  const finalRead = reader.read()
  streaming.port.deliver(streamPacket(3, outbound, 'eof', {}))
  assert.deepEqual(await outcomeWithin(finalRead), {
    state: 'fulfilled',
    value: null
  })
  const afterEof = await outcomeWithin(reader.read())
  assert.equal(afterEof.state, 'rejected')
  assert.equal(afterEof.error?.code, 'PORT_CLOSED')
  assert.equal(streaming.controller.snapshot().pendingRequestCount, 0)
  await streaming.controller.dispose('fixture-complete')
})

test('terminalizes every stream reader when its handshake request is rejected', async () => {
  const { api, controller, port } = await bootstrap()
  const cases = [
    {
      open: () => api.transport.subscribePlugin('instance-a', {
        operationId: 'paperclip.embedded.plugins.subscribe.v2',
        input: { pluginId: 'unknown-plugin', streamId: 'unknown-stream' }
      }),
      read: (reader) => reader.next()
    },
    {
      open: () => api.transport.openByteStream('instance-b', {
        operationId: BOARD_CHAT_OPERATION_ID,
        input: {
          companyId: 'company-1',
          issueId: 'issue-1',
          prompt: 'Summarize the issue'
        }
      }),
      read: (reader) => reader.read()
    },
    {
      open: () => api.transport.openTerminal('instance-a', {
        operationId: 'paperclip.embedded.terminal.open.v2',
        input: { setupSessionId: 'setup-a' }
      }),
      read: (reader) => reader.read()
    }
  ]

  for (const [index, fixture] of cases.entries()) {
    const reader = fixture.open()
    const outbound = port.sent.at(-1)
    const waiting = fixture.read(reader)
    port.deliver(errorResponsePacket(index + 1, outbound))

    const waitingOutcome = await outcomeWithin(waiting)
    assert.equal(waitingOutcome.state, 'rejected')
    assert.equal(waitingOutcome.error?.code, 'UNKNOWN_METHOD')
    const terminalOutcome = await outcomeWithin(fixture.read(reader))
    assert.equal(terminalOutcome.state, 'rejected')
    assert.equal(terminalOutcome.error?.code, 'UNKNOWN_METHOD')
    assert.equal(controller.snapshot().pendingRequestCount, 0)
  }

  await controller.dispose('fixture-complete')
})

test('uses one inbound exact-next sequence and a bounded completed-request tombstone', async () => {
  const { api, controller, port } = await bootstrap({ maxCompletedRequestIds: 2 })

  for (let index = 1; index <= 4; index += 1) {
    const pending = api.runtime.status(`instance-${index}`, {})
    const outbound = port.sent.at(-1)
    port.deliver(responsePacket(index, outbound, { status: `ready-${index}` }))
    assert.deepEqual(await outcomeWithin(pending), {
      state: 'fulfilled',
      value: { status: `ready-${index}` }
    })
  }
  assert.equal(controller.snapshot().completedRequestCount, 2)
  assert.deepEqual(controller.snapshot().completedRequestIds, ['request-4', 'request-5'])
  assert.equal(controller.snapshot().nextExpectedInboundSequence, 5)

  const late = responsePacket(5, port.sent[0], { status: 'late' })
  port.deliver(late)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(controller.snapshot().completedRequestCount, 2)
})

test('fails closed on inbound gap, replay, out-of-order, and max-in-flight overflow', async () => {
  for (const sequence of [2, 0, 3]) {
    const { api, controller, port } = await bootstrap()
    const pending = api.runtime.status('instance-a', {})
    port.deliver(responsePacket(sequence, port.sent[0]))
    await assert.rejects(pending, hasCode('SEQUENCE_MISMATCH'))
    assert.equal(port.closed, 1)
    assert.equal(controller.snapshot().nextExpectedInboundSequence, null)
  }

  const { api, port } = await bootstrap({ maxInFlightRequests: 1 })
  const pending = api.runtime.status('instance-a', {})
  await assert.rejects(
    Promise.resolve().then(() => api.runtime.status('instance-b', {})),
    hasCode('INVALID_MESSAGE')
  )
  assert.equal(port.sent.length, 1)
  port.deliver(responsePacket(1, port.sent[0]))
  assert.equal((await outcomeWithin(pending)).state, 'fulfilled')
})

test('requires an exact trusted control click, same-turn user activation, and private challenge redemption', async () => {
  let userActivation = true
  const redemptions = []
  const fixture = await bootstrap({
    readUserActivation: () => userActivation,
    redeemActivationChallenge: async (input) => {
      redemptions.push(structuredClone(input))
      return true
    }
  })
  const payload = {
    companyId: 'company-1',
    projectId: 'project-1',
    issueId: 'issue-1',
    workspaceId: 'workspace-1'
  }

  await assert.rejects(
    fixture.api.host.openTerminal('instance-a', payload),
    hasCode('USER_ACTIVATION_REQUIRED')
  )
  fixture.document.dispatchKey()
  assert.equal(fixture.port.sent.length, 0)

  fixture.ipcRenderer.emit(ACTIVATION_NONCE_CHANNEL, {}, {
    protocolVersion: 1,
    generation: 1,
    challengeId: 'private-challenge-1',
    activationControlId: 'terminal-control',
    method: 'host.openTerminal',
    instanceId: 'instance-a',
    requestPayload: payload
  })
  let synthetic
  fixture.document.dispatchClick({
    isTrusted: false,
    button: 0,
    detail: 1,
    target: { id: 'terminal-control', tagName: 'BUTTON' }
  }, () => {
    synthetic = fixture.api.host.openTerminal('instance-a', payload)
  })
  await assert.rejects(synthetic, hasCode('USER_ACTIVATION_REQUIRED'))

  userActivation = false
  let inactive
  fixture.document.dispatchClick({
    isTrusted: true,
    button: 0,
    detail: 1,
    target: { id: 'terminal-control', tagName: 'BUTTON' }
  }, () => {
    inactive = fixture.api.host.openTerminal('instance-a', payload)
  })
  await assert.rejects(inactive, hasCode('USER_ACTIVATION_REQUIRED'))
  assert.deepEqual(redemptions, [])

  userActivation = true
  fixture.ipcRenderer.emit(ACTIVATION_NONCE_CHANNEL, {}, {
    protocolVersion: 1,
    generation: 1,
    challengeId: 'private-challenge-2',
    activationControlId: 'terminal-control',
    method: 'host.openTerminal',
    instanceId: 'instance-a',
    requestPayload: payload
  })
  let wrongInstance
  fixture.document.dispatchClick({
    isTrusted: true,
    button: 0,
    detail: 1,
    target: { id: 'terminal-control', tagName: 'BUTTON' }
  }, () => {
    wrongInstance = fixture.api.host.openTerminal('instance-b', payload)
  })
  await assert.rejects(wrongInstance, hasCode('USER_ACTIVATION_REQUIRED'))
  assert.deepEqual(redemptions, [])

  fixture.ipcRenderer.emit(ACTIVATION_NONCE_CHANNEL, {}, {
    protocolVersion: 1,
    generation: 1,
    challengeId: 'private-challenge-3',
    activationControlId: 'terminal-control',
    method: 'host.openTerminal',
    instanceId: 'instance-a',
    requestPayload: payload
  })
  let wrongPayload
  fixture.document.dispatchClick({
    isTrusted: true,
    button: 0,
    detail: 1,
    target: { id: 'terminal-control', tagName: 'BUTTON' }
  }, () => {
    wrongPayload = fixture.api.host.openTerminal('instance-a', {
      ...payload,
      workspaceId: 'workspace-other'
    })
  })
  await assert.rejects(wrongPayload, hasCode('USER_ACTIVATION_REQUIRED'))
  assert.deepEqual(redemptions, [])

  fixture.ipcRenderer.emit(ACTIVATION_NONCE_CHANNEL, {}, {
    protocolVersion: 1,
    generation: 1,
    challengeId: 'private-challenge-4',
    activationControlId: 'terminal-control',
    method: 'host.openTerminal',
    instanceId: 'instance-a',
    requestPayload: payload
  })
  let activated
  fixture.document.dispatchClick({
    isTrusted: true,
    button: 0,
    detail: 1,
    target: { id: 'terminal-control', tagName: 'BUTTON' }
  }, () => {
    activated = fixture.api.host.openTerminal('instance-a', payload)
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(fixture.port.sent.length, 1)
  assert.equal(fixture.port.sent[0].method, 'host.openTerminal')
  assert.equal(JSON.stringify(fixture.port.sent[0]).includes('challenge'), false)
  assert.equal(JSON.stringify(fixture.port.sent[0]).includes('nonce'), false)
  assert.deepEqual(Object.keys(redemptions[0]).sort(), [
    'activationControlId',
    'challengeId',
    'clickNonce',
    'generation',
    'instanceId',
    'method',
    'requestPayload',
    'sessionId'
  ])
  fixture.port.deliver(responsePacket(1, fixture.port.sent[0], { accepted: true }))
  assert.deepEqual(await outcomeWithin(activated), {
    state: 'fulfilled',
    value: { accepted: true }
  })

  await assert.rejects(
    fixture.api.host.openTerminal('instance-a', payload),
    hasCode('USER_ACTIVATION_REQUIRED')
  )
})

test('dispose and reload clear listeners, pending work, tombstones, and both sequence states', async () => {
  const first = await bootstrap()
  const pending = first.api.runtime.status('instance-a', {})
  await first.controller.dispose('reload')
  await assert.rejects(pending, hasCode('PORT_CLOSED'))
  assert.deepEqual(first.controller.snapshot(), {
    state: 'CLOSED',
    pendingRequestCount: 0,
    completedRequestCount: 0,
    completedRequestIds: [],
    nextExpectedInboundSequence: null,
    nextOutboundSequence: null
  })
  assert.equal(first.port.closed, 1)
  assert.equal(first.ipcRenderer.listenerCount(manifest.bootstrapChannel), 0)
  assert.equal(first.ipcRenderer.listenerCount(ACTIVATION_NONCE_CHANNEL), 0)

  const second = await bootstrap({ descriptor: { generation: 2, sessionId: 'session-2' } })
  const next = second.api.runtime.status('instance-a', {})
  assert.equal(second.port.sent[0].sequence, 2)
  second.port.deliver(responsePacket(1, second.port.sent[0]))
  assert.equal((await outcomeWithin(next)).state, 'fulfilled')
})

test('never exposes the raw port, bootstrap descriptor, private challenge, channel, or nonce', async () => {
  const fixture = await bootstrap()
  const serializedApi = JSON.stringify(fixture.api)
  const snapshot = fixture.controller.snapshot()

  assert.equal(Object.values(fixture.api).includes(fixture.port), false)
  assert.equal(Object.values(snapshot).includes(fixture.port), false)
  assert.doesNotMatch(
    serializedApi,
    /session-1|paperclip-world:bootstrap|nonce|challenge|endpoint|"port"|rawPort|messagePort/i
  )
  assert.doesNotMatch(
    JSON.stringify(snapshot),
    /session-1|nonce|challenge|endpoint|"port"|rawPort|messagePort/i
  )
  assert.equal(Object.hasOwn(fixture.api, 'descriptor'), false)
})
