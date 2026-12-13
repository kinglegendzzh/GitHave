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
  PaperclipWorldSession,
  SESSION_STATES
} = require('../../src/main/security/PaperclipWorldSession.js')
const {
  ProtocolError,
  decodePortPacket,
  encodePortPacket,
  loadCapabilityManifest
} = require('../../src/main/security/paperclipWorldProtocol.js')

const manifest = loadCapabilityManifest()
const REPOSITORY_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const catalog = JSON.parse(
  readFileSync(`${REPOSITORY_ROOT}/config/paperclip-transport-operations.json`, 'utf8')
)
const registry = JSON.parse(
  readFileSync(`${REPOSITORY_ROOT}/config/paperclip-transport-schemas.json`, 'utf8')
)
const sourceLock = JSON.parse(
  readFileSync(`${REPOSITORY_ROOT}/vendor/paperclip/source-locks/epoch-30.json`, 'utf8')
)
const currentSourceLockDigest = canonicalSourceLockDigest(sourceLock)
assert.equal(manifest.bundle.sourceLockDigest, currentSourceLockDigest)
assert.equal(manifest.operationCatalog.sourceLockDigest, currentSourceLockDigest)
const NOW = 10_000
const COMPANIES_OPERATION_ID = 'paperclip.embedded.companies.list.v2'
const BOARD_CHAT_OPERATION_ID = 'paperclip.embedded.boardchat.open.v2'

function operationAuthority() {
  return {
    catalog,
    registry,
    sourceLock,
    runtimeManifest: {
      protocolVersion: catalog.protocolVersion,
      source: structuredClone(sourceLock.source),
      sourceLockDigest: canonicalSourceLockDigest(sourceLock),
      operationCatalog: {
        canonicalSha256: canonicalCatalogDigest(catalog),
        catalogVersion: catalog.catalogVersion,
        coverageEvidenceDigest: sourceLock.operationCatalog.coverageEvidenceDigest,
        path: sourceLock.operationCatalog.path
      },
      operationSchemaRegistry: {
        canonicalSha256: canonicalRegistryDigest(registry),
        catalogVersion: registry.catalogVersion,
        path: sourceLock.operationSchemaRegistry.path,
        schemaVersion: registry.schemaVersion
      }
    }
  }
}

function operationAuthorityDescriptor() {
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

  postMessage(packet) {
    this.sent.push(structuredClone(packet))
  }

  start() {
    this.started += 1
  }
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

function requestPacket(sequence, requestId, overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'request',
    requestId,
    instanceId: 'instance-a',
    method: 'transport.request',
    payload: { operationId: COMPANIES_OPERATION_ID, input: {} },
    deadlineMs: NOW + 1000,
    ...overrides
  }
}

function receiptPacket(sequence, instanceId = 'instance-a', overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'event',
    eventId: `receipt-${sequence}`,
    eventType: 'lifecycle.receipt.v1',
    instanceId,
    payload: {
      action: 'theme',
      code: 'OK',
      commandEventId: `command-${sequence}`,
      revision: sequence,
      status: 'ok'
    },
    ...overrides
  }
}

function lifecycleCommand(action, instanceId, revision, overrides = {}) {
  const payload = action === 'theme'
    ? { revision, theme: 'dark' }
    : { revision }
  return {
    kind: 'event',
    eventId: `${action}-command-${revision}`,
    eventType: `lifecycle.${action}.command.v1`,
    instanceId,
    payload,
    ...overrides
  }
}

function cancelPacket(sequence, requestId, instanceId = 'instance-a') {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'cancel',
    requestId,
    instanceId,
    reasonCode: 'caller-cancelled'
  }
}

function creditPacket(sequence, instanceId = 'instance-a') {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'credit',
    streamId: 'stream-1',
    instanceId,
    creditBytes: 1024
  }
}

function identity(port, overrides = {}) {
  return {
    port,
    webContentsId: 41,
    ownerWindowId: 9,
    sessionId: 'session-7',
    generation: 7,
    ...overrides
  }
}

function createSession(options = {}) {
  const port = options.port || new FakePort()
  const transitions = []
  const session = new PaperclipWorldSession({
    ...identity(port),
    manifest,
    operationAuthority: operationAuthority(),
    operationAuthorityDescriptor: operationAuthorityDescriptor(),
    now: () => NOW,
    createRequestId: (() => {
      let next = 0
      return () => `main-request-${++next}`
    })(),
    dispatchRequest: async () => [{ id: 'company-1', label: 'Company 1' }],
    dispatchPacket: async () => undefined,
    maxInFlightRequests: 2,
    maxCompletedRequestIds: 2,
    onStateChange: (state) => transitions.push(state),
    ...options,
    port
  })
  return { port, session, transitions }
}

function readySession(options = {}) {
  const fixture = createSession(options)
  fixture.session.bootstrap()
  fixture.session.registerInstance('instance-a')
  fixture.session.markReady()
  return fixture
}

function hasCode(code) {
  return (error) => error?.code === code
}

test('enforces the exact session state machine and rejects illegal transitions', async () => {
  const { port, session, transitions } = createSession()

  assert.equal(session.state, SESSION_STATES.NEW)
  assert.equal(session.bootstrap(), undefined)
  assert.equal(session.state, SESSION_STATES.BOOTSTRAPPED)
  assert.equal(port.started, 1)
  session.registerInstance('instance-a')
  session.markReady()
  assert.equal(session.state, SESSION_STATES.READY)

  await session.dispose('fixture-complete')
  assert.equal(session.state, SESSION_STATES.CLOSED)
  assert.deepEqual(transitions, [
    SESSION_STATES.BOOTSTRAPPED,
    SESSION_STATES.READY,
    SESSION_STATES.DISPOSING,
    SESSION_STATES.CLOSED
  ])
  assert.equal(port.closed, 1)
  await session.dispose('idempotent')
  assert.equal(port.closed, 1)
  assert.throws(() => session.markReady(), hasCode('PORT_CLOSED'))

  const illegal = createSession().session
  assert.throws(() => illegal.markReady(), hasCode('INVALID_MESSAGE'))
})

test('binds the exact port, webContents, owner window, session, and generation', async () => {
  for (const wrongSource of [
    () => identity(new FakePort()),
    (port) => identity(port, { webContentsId: 42 }),
    (port) => identity(port, { ownerWindowId: 10 }),
    (port) => identity(port, { sessionId: 'session-other' })
  ]) {
    const dispatched = []
    const { port, session } = readySession({
      dispatchRequest: async (packet) => dispatched.push(packet)
    })
    await assert.rejects(
      session.receive(requestPacket(1, 'owner-check'), wrongSource(port)),
      hasCode('OWNER_MISMATCH')
    )
    assert.equal(session.state, SESSION_STATES.CLOSED)
    assert.deepEqual(dispatched, [])
  }

  const { port, session } = readySession()
  await assert.rejects(
    session.receive(requestPacket(1, 'stale', { generation: 6 }), identity(port)),
    hasCode('STALE_GENERATION')
  )
  assert.equal(session.state, SESSION_STATES.CLOSED)
})

test('binds full and public operation authority identities before schema dispatch', async () => {
  const expectedDescriptor = operationAuthorityDescriptor()
  const { session } = createSession()
  assert.deepEqual(session.getOperationAuthorityDescriptor(), expectedDescriptor)
  assert.doesNotMatch(
    JSON.stringify(session.getOperationAuthorityDescriptor().catalog),
    /mainTarget|actorScopes|sideEffect|sourceAnchorId|path|url|auth/i
  )

  const descriptorDigestDrift = operationAuthorityDescriptor()
  descriptorDigestDrift.catalog.sourceLockDigest = '0'.repeat(64)
  assert.throws(
    () => createSession({ operationAuthorityDescriptor: descriptorDigestDrift }),
    hasCode('BUNDLE_INTEGRITY_FAILED')
  )

  const catalogDigestDrift = operationAuthority()
  catalogDigestDrift.catalog = structuredClone(catalogDigestDrift.catalog)
  catalogDigestDrift.catalog.operations[0].timeoutMs += 1
  assert.throws(
    () => createSession({ operationAuthority: catalogDigestDrift }),
    hasCode('BUNDLE_INTEGRITY_FAILED')
  )

  const registryDigestDrift = operationAuthority()
  registryDigestDrift.registry = structuredClone(registryDigestDrift.registry)
  registryDigestDrift.registry.definitions[
    'paperclip.embedded.companies.list.v2.request.v2'
  ].properties.unlocked = { type: 'boolean' }
  assert.throws(
    () => createSession({ operationAuthority: registryDigestDrift }),
    hasCode('BUNDLE_INTEGRITY_FAILED')
  )
})

test('dispatches A1 then B2 then A3 through one allocator and rejects unknown instance first', async () => {
  const dispatched = []
  const { port, session } = readySession({
    dispatchRequest: async (packet) => {
      dispatched.push(`${packet.instanceId}:${packet.sequence}`)
      return [{ id: packet.instanceId, label: packet.requestId }]
    }
  })
  session.registerInstance('instance-b')

  await session.receive(requestPacket(1, 'a-1'), identity(port))
  await session.receive(requestPacket(2, 'b-2', { instanceId: 'instance-b' }), identity(port))
  await session.receive(requestPacket(3, 'a-3'), identity(port))
  assert.deepEqual(dispatched, ['instance-a:1', 'instance-b:2', 'instance-a:3'])
  assert.equal(session.snapshot().nextExpectedInboundSequence, 4)
  assert.deepEqual(
    port.sent.map((packet) => packet.sequence),
    [1, 2, 3]
  )

  const freshDispatches = []
  const fresh = readySession({
    generation: 8,
    sessionId: 'session-8',
    dispatchRequest: async (packet) => {
      freshDispatches.push(packet.instanceId)
      return [{ id: packet.instanceId, label: packet.requestId }]
    }
  })
  const freshIdentity = identity(fresh.port, { generation: 8, sessionId: 'session-8' })
  await assert.rejects(
    fresh.session.receive(
      requestPacket(1, 'unknown-instance', {
        generation: 8,
        instanceId: 'instance-unknown'
      }),
      freshIdentity
    ),
    hasCode('INSTANCE_MISMATCH')
  )
  assert.deepEqual(freshDispatches, [])
  assert.equal(fresh.session.snapshot().nextExpectedInboundSequence, 1)
  await fresh.session.receive(requestPacket(1, 'fresh-a-1', { generation: 8 }), freshIdentity)
  assert.deepEqual(freshDispatches, ['instance-a'])
  assert.equal(fresh.session.snapshot().nextExpectedInboundSequence, 2)
})

test('rejects unknown operations and schema-invalid input before business dispatch', async () => {
  const dispatched = []
  const fixture = readySession({
    dispatchRequest: async (packet) => dispatched.push(packet)
  })
  await assert.rejects(
    fixture.session.receive(
      requestPacket(1, 'unknown-operation', {
        payload: { operationId: 'paperclip.embedded.unknown.v2', input: {} }
      }),
      identity(fixture.port)
    ),
    hasCode('UNKNOWN_METHOD')
  )
  await assert.rejects(
    fixture.session.receive(
      requestPacket(1, 'invalid-schema', {
        payload: { operationId: COMPANIES_OPERATION_ID, input: { unexpected: true } }
      }),
      identity(fixture.port)
    ),
    hasCode('INVALID_PAYLOAD')
  )
  assert.deepEqual(dispatched, [])
  assert.equal(fixture.session.snapshot().nextExpectedInboundSequence, 1)
})

test('binds outbound data frames to the pending locked operation contract', async () => {
  let aborted = false
  const { port, session } = readySession({
    dispatchRequest: async (_packet, context) =>
      await new Promise((_resolve, reject) => {
        context.signal.addEventListener(
          'abort',
          () => {
            aborted = true
            reject(context.signal.reason)
          },
          { once: true }
        )
      })
  })
  const requestId = 'board-stream'
  const pending = session.receive(
    requestPacket(1, requestId, {
      method: 'transport.openByteStream',
      payload: {
        operationId: BOARD_CHAT_OPERATION_ID,
        input: {
          companyId: 'company-a',
          issueId: 'issue-a',
          prompt: 'one'
        }
      }
    }),
    identity(port)
  )
  await Promise.resolve()
  assert.equal(session.snapshot().pendingRequestCount, 1)

  assert.doesNotThrow(() =>
    session.send({
      kind: 'stream',
      streamId: requestId,
      frameType: 'data',
      instanceId: 'instance-a',
      payload: { bytes: 'one' }
    })
  )
  assert.throws(
    () =>
      session.send({
        kind: 'stream',
        streamId: requestId,
        frameType: 'data',
        instanceId: 'instance-a',
        payload: { chunk: 'generic-fixture' }
      }),
    hasCode('INVALID_PAYLOAD')
  )
  assert.deepEqual(Object.keys(port.sent[0]).sort(), [
    'frameType',
    'generation',
    'instanceId',
    'kind',
    'payload',
    'protocolVersion',
    'sequence',
    'streamId'
  ])

  await session.receive(cancelPacket(2, requestId), identity(port))
  await pending
  assert.equal(aborted, true)
})

test('shares one exact-next sequence allocator per direction across kinds and instances', async () => {
  const dispatched = []
  const { port, session } = readySession({
    dispatchPacket: async (packet) => dispatched.push(`${packet.kind}:${packet.instanceId}`)
  })
  session.registerInstance('instance-b')

  await session.receive(requestPacket(1, 'one'), identity(port))
  await session.receive(creditPacket(2, 'instance-b'), identity(port))
  await session.receive(creditPacket(3), identity(port))
  assert.deepEqual(dispatched, ['credit:instance-b', 'credit:instance-a'])
  assert.equal(session.snapshot().nextExpectedInboundSequence, 4)

  session.send({
    kind: 'stream',
    streamId: 'out-stream',
    frameType: 'data',
    instanceId: 'instance-b',
    payload: { chunk: 'one' }
  })
  session.send({
    kind: 'cancel',
    requestId: 'cancelled-request',
    reasonCode: 'fixture',
    instanceId: 'instance-a'
  })
  session.send({
    kind: 'credit',
    streamId: 'out-stream',
    instanceId: 'instance-b',
    creditBytes: 1024
  })

  assert.deepEqual(
    port.sent.map((packet) => packet.sequence),
    [1, 2, 3, 4]
  )
  assert.deepEqual(
    port.sent.map((packet) => packet.kind),
    ['response', 'stream', 'cancel', 'credit']
  )
  assert.throws(
    () => session.send({ ...receiptPacket(99), sequence: 99 }),
    hasCode('INVALID_MESSAGE')
  )
})

test('fixes inbound and outbound lifecycle direction without a second allocator', async () => {
  const protocolCalls = []
  const protocol = {
    decodePortPacket(packet, options) {
      protocolCalls.push({ direction: options.direction, kind: 'decode' })
      return decodePortPacket(packet, options)
    },
    encodePortPacket(packet, options) {
      protocolCalls.push({ direction: options.direction, kind: 'encode' })
      return encodePortPacket(packet, options)
    }
  }
  const dispatched = []
  const { port, session } = readySession({
    protocol,
    dispatchPacket: async (packet) => dispatched.push(packet)
  })
  session.registerInstance('instance-b')

  const receipt = receiptPacket(1)
  await session.receive(receipt, identity(port))
  assert.deepEqual(dispatched, [receipt])
  assert.deepEqual(protocolCalls[0], { direction: 'world-to-main', kind: 'decode' })

  session.send(lifecycleCommand('theme', 'instance-a', 1))
  session.send(lifecycleCommand('dispose', 'instance-b', 2))
  assert.deepEqual(
    port.sent.map(({ eventType, instanceId, sequence }) => ({ eventType, instanceId, sequence })),
    [
      {
        eventType: 'lifecycle.theme.command.v1',
        instanceId: 'instance-a',
        sequence: 1
      },
      {
        eventType: 'lifecycle.dispose.command.v1',
        instanceId: 'instance-b',
        sequence: 2
      }
    ]
  )
  assert.deepEqual(
    protocolCalls.slice(1),
    [
      { direction: 'main-to-world', kind: 'encode' },
      { direction: 'main-to-world', kind: 'encode' }
    ]
  )
  assert.equal(session.snapshot().nextOutboundSequence, 3)

  await assert.rejects(
    session.receive(
      receiptPacket(2, 'instance-a', {
        payload: { ...receipt.payload, code: 'ARBITRARY', revision: 2 }
      }),
      identity(port)
    ),
    hasCode('INVALID_PAYLOAD')
  )
  assert.equal(dispatched.length, 1)
  assert.equal(session.state, SESSION_STATES.READY)

  assert.throws(
    () => session.send({
      kind: 'event',
      eventId: 'wrong-direction-receipt',
      eventType: 'lifecycle.receipt.v1',
      instanceId: 'instance-a',
      payload: {
        action: 'theme',
        code: 'OK',
        commandEventId: 'theme-command-1',
        revision: 1,
        status: 'ok'
      }
    }),
    hasCode('INVALID_MESSAGE')
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(session.state, SESSION_STATES.CLOSED)
  assert.equal(port.closed, 1)
})

test('fails closed on gap, replay, out-of-order, and sequence exhaustion before dispatch', async () => {
  for (const sequence of [2, 0, 3]) {
    const dispatched = []
    const { port, session } = readySession({
      dispatchRequest: async (packet) => dispatched.push(packet)
    })
    await assert.rejects(
      session.receive(requestPacket(sequence, `bad-${sequence}`), identity(port)),
      hasCode('SEQUENCE_MISMATCH')
    )
    assert.equal(session.state, SESSION_STATES.CLOSED)
    assert.equal(port.closed, 1)
    assert.deepEqual(dispatched, [])
  }

  const exhaustedProtocol = {
    decodePortPacket(...args) {
      decodePortPacket(...args)
      throw new ProtocolError('SEQUENCE_EXHAUSTED', { teardown: true })
    }
  }
  const dispatched = []
  const { port, session } = readySession({
    protocol: exhaustedProtocol,
    dispatchRequest: async (packet) => dispatched.push(packet)
  })
  await assert.rejects(
    session.receive(requestPacket(1, 'exhausted'), identity(port)),
    hasCode('SEQUENCE_EXHAUSTED')
  )
  assert.equal(session.state, SESSION_STATES.CLOSED)
  assert.deepEqual(dispatched, [])
})

test('bounds in-flight request IDs and recent-completed FIFO tombstones', async () => {
  const held = deferred()
  const heldFixture = readySession({
    maxInFlightRequests: 1,
    dispatchRequest: () => held.promise
  })
  const first = heldFixture.session.receive(requestPacket(1, 'same'), identity(heldFixture.port))
  await assert.rejects(
    heldFixture.session.receive(requestPacket(2, 'same'), identity(heldFixture.port)),
    hasCode('INVALID_MESSAGE')
  )
  assert.equal(heldFixture.session.snapshot().pendingRequestCount, 1)
  held.resolve({ ok: true })
  await first

  const { port, session } = readySession({ maxCompletedRequestIds: 2 })
  await session.receive(requestPacket(1, 'request-1'), identity(port))
  await session.receive(requestPacket(2, 'request-2'), identity(port))
  await session.receive(requestPacket(3, 'request-3'), identity(port))
  assert.deepEqual(session.snapshot().completedRequestIds, ['request-2', 'request-3'])
  assert.equal(session.snapshot().completedRequestCount, 2)
  await session.receive(requestPacket(4, 'request-1'), identity(port))
  assert.equal(session.snapshot().completedRequestCount, 2)

  const invalid = readySession()
  await assert.rejects(
    invalid.session.receive(
      requestPacket(1, 'expired', { deadlineMs: NOW }),
      identity(invalid.port)
    ),
    hasCode('DEADLINE_EXCEEDED')
  )
})

test('converges inbound and outbound deadlines plus matching cancel without generic dispatch', async () => {
  const inboundScheduler = fakeScheduler()
  let inboundAborted = false
  const inboundDispatches = []
  const inbound = readySession({
    now: inboundScheduler.now,
    scheduleTimeout: inboundScheduler.scheduleTimeout,
    cancelTimeout: inboundScheduler.cancelTimeout,
    dispatchPacket: async (packet) => inboundDispatches.push(packet.kind),
    dispatchRequest: async (_packet, context) =>
      new Promise((_resolve, reject) => {
        context.signal.addEventListener(
          'abort',
          () => {
            inboundAborted = true
            reject(context.signal.reason)
          },
          { once: true }
        )
      })
  })
  const inboundPending = inbound.session.receive(
    requestPacket(1, 'deadline-inbound', { deadlineMs: NOW + 5 }),
    identity(inbound.port)
  )
  inboundScheduler.advance(5)
  assert.equal((await outcomeWithin(inboundPending)).state, 'fulfilled')
  assert.equal(inboundAborted, true)
  assert.equal(inboundScheduler.pendingCount(), 0)
  assert.equal(inbound.session.snapshot().pendingRequestCount, 0)
  assert.deepEqual(inboundDispatches, [])
  assert.equal(inbound.port.sent.at(-1).status, 'error')
  assert.equal(inbound.port.sent.at(-1).payload.code, 'DEADLINE_EXCEEDED')

  const cancelScheduler = fakeScheduler()
  let cancelAborted = false
  const cancelDispatches = []
  const cancelled = readySession({
    now: cancelScheduler.now,
    scheduleTimeout: cancelScheduler.scheduleTimeout,
    cancelTimeout: cancelScheduler.cancelTimeout,
    dispatchPacket: async (packet) => cancelDispatches.push(packet.kind),
    dispatchRequest: async (_packet, context) =>
      new Promise((_resolve, reject) => {
        context.signal.addEventListener(
          'abort',
          () => {
            cancelAborted = true
            reject(context.signal.reason)
          },
          { once: true }
        )
      })
  })
  const cancelledPending = cancelled.session.receive(
    requestPacket(1, 'cancel-inbound'),
    identity(cancelled.port)
  )
  await Promise.resolve()
  await cancelled.session.receive(cancelPacket(2, 'cancel-inbound'), identity(cancelled.port))
  assert.equal((await outcomeWithin(cancelledPending)).state, 'fulfilled')
  assert.equal(cancelAborted, true)
  assert.equal(cancelScheduler.pendingCount(), 0)
  assert.equal(cancelled.session.snapshot().pendingRequestCount, 0)
  assert.deepEqual(cancelDispatches, [])

  const outboundScheduler = fakeScheduler()
  const outbound = readySession({
    now: outboundScheduler.now,
    scheduleTimeout: outboundScheduler.scheduleTimeout,
    cancelTimeout: outboundScheduler.cancelTimeout
  })
  const outboundPending = outbound.session.request({
    instanceId: 'instance-a',
    method: 'runtime.status',
    payload: {},
    deadlineMs: NOW + 5
  })
  outboundScheduler.advance(5)
  const outboundOutcome = await outcomeWithin(outboundPending)
  assert.equal(outboundOutcome.state, 'rejected')
  assert.equal(outboundOutcome.error?.code, 'DEADLINE_EXCEEDED')
  assert.equal(outboundScheduler.pendingCount(), 0)
  assert.equal(outbound.session.snapshot().pendingRequestCount, 0)
  assert.deepEqual(
    outbound.port.sent.map((packet) => packet.kind),
    ['request', 'cancel']
  )
})

test('isolates instance resources and disposal', async () => {
  const closed = []
  const { session } = readySession()
  session.registerInstance('instance-b')
  session.registerResource('instance-a', 'stream-a', async () => closed.push('a'))
  session.registerResource('instance-b', 'stream-b', async () => closed.push('b'))

  await assert.rejects(
    session.cancelResource('instance-a', 'stream-b'),
    hasCode('INSTANCE_MISMATCH')
  )
  await session.disposeInstance('instance-a')
  assert.deepEqual(closed, ['a'])
  assert.deepEqual(session.snapshot().instanceIds, ['instance-b'])
  assert.equal(session.state, SESSION_STATES.READY)

  await session.dispose()
  assert.deepEqual(closed, ['a', 'b'])
})

test('tears down pending work, resources, ledgers, and sequences on every lifecycle close', async () => {
  for (const lifecycleEvent of ['port-close', 'reload', 'render-process-gone', 'window-close']) {
    const held = deferred()
    const closed = []
    const { port, session } = readySession()
    session.registerResource('instance-a', 'resource-a', async () => closed.push('resource-a'))
    const pending = session.request({
      instanceId: 'instance-a',
      method: 'runtime.status',
      payload: {},
      deadlineMs: NOW + 1000
    })

    const lifecycle = session.handleLifecycleEvent(lifecycleEvent)
    await assert.rejects(pending, hasCode('PORT_CLOSED'))
    await lifecycle
    held.resolve()

    const snapshot = session.snapshot()
    assert.equal(snapshot.state, SESSION_STATES.CLOSED)
    assert.equal(snapshot.pendingRequestCount, 0)
    assert.equal(snapshot.completedRequestCount, 0)
    assert.equal(snapshot.nextExpectedInboundSequence, null)
    assert.equal(snapshot.nextOutboundSequence, null)
    assert.deepEqual(snapshot.instanceIds, [])
    assert.deepEqual(closed, ['resource-a'])
    assert.equal(port.closed, 1)
  }
})

test('never revives a closed session or accepts an old generation', async () => {
  const first = readySession()
  await first.session.dispose()
  await assert.rejects(
    first.session.receive(receiptPacket(1), identity(first.port)),
    hasCode('PORT_CLOSED')
  )

  const second = readySession({ generation: 8, sessionId: 'session-8' })
  await assert.rejects(
    second.session.receive(
      receiptPacket(1),
      identity(second.port, {
        generation: 8,
        sessionId: 'session-8'
      })
    ),
    hasCode('STALE_GENERATION')
  )
  assert.equal(second.session.state, SESSION_STATES.CLOSED)
})

test('does not expose the raw port or secret-shaped authority in returns and errors', async () => {
  const { port, session } = readySession()
  const bootstrapResult = createSession().session.bootstrap()
  const snapshot = session.snapshot()

  assert.equal(bootstrapResult, undefined)
  assert.equal(Object.values(snapshot).includes(port), false)
  assert.equal(
    Reflect.ownKeys(session).some((key) => /port|secret|endpoint/i.test(String(key))),
    false
  )
  assert.doesNotMatch(JSON.stringify(snapshot), /sidecar|secret|endpoint|absolutePath|cwd/i)

  let caught
  try {
    await session.receive(requestPacket(2, 'private'), identity(port))
  } catch (error) {
    caught = error
  }
  assert.equal(caught.code, 'SEQUENCE_MISMATCH')
  assert.doesNotMatch(
    JSON.stringify({ code: caught.code, message: caught.message }),
    /Users|secret|endpoint/i
  )
})
