import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  canonicalCatalogDigest,
  canonicalRegistryDigest
} from '../../../scripts/paperclip/verify-operation-catalog.mjs'
import { canonicalSourceLockDigest } from '../../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url))
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/PaperclipTransportRouter.js'
)

assert.equal(
  existsSync(implementationPath),
  true,
  'P2-12 RED: PaperclipTransportRouter.js must implement the adjacent GREEN'
)

const implementationSource = readFileSync(implementationPath, 'utf8')
const { PaperclipTransportRouter } = await import(pathToFileURL(implementationPath).href)
const require = createRequire(import.meta.url)
const { PaperclipWorldSession } = require('../../../src/main/security/PaperclipWorldSession.js')
const {
  loadCapabilityManifest,
  verifyOperationAuthority
} = require('../../../src/main/security/paperclipWorldProtocol.js')

const manifest = loadCapabilityManifest()
const catalog = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-operations.json'), 'utf8')
)
const registry = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-schemas.json'), 'utf8')
)
const sourceLock = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'), 'utf8')
)
const NOW = 30_000
const OPERATIONS = Object.freeze({
  request: 'paperclip.embedded.companies.list.v2',
  byte: 'paperclip.embedded.boardchat.open.v2',
  live: 'paperclip.embedded.live.subscribe.v2',
  plugin: 'paperclip.embedded.plugins.subscribe.v2',
  terminal: 'paperclip.embedded.terminal.open.v2'
})

function operationAuthority() {
  return {
    catalog: structuredClone(catalog),
    registry: structuredClone(registry),
    sourceLock: structuredClone(sourceLock),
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

function waitForAbort(signal, onAbort) {
  return new Promise((_resolve, reject) => {
    const abort = () => {
      onAbort?.()
      reject(signal.reason)
    }
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
}

function context(instanceId = 'instance-a', generation = 7, sessionId = 'session-7') {
  return {
    generation,
    instanceId,
    sessionId,
    signal: new AbortController().signal
  }
}

function packetContext(instanceId = 'instance-a', generation = 7, sessionId = 'session-7') {
  return { generation, instanceId, sessionId }
}

function requestPacket(method, operationId, requestId, sequence = 1, overrides = {}) {
  const inputs = {
    [OPERATIONS.request]: {},
    [OPERATIONS.byte]: {
      companyId: 'company-1',
      issueId: 'issue-1',
      prompt: 'Summarize'
    },
    [OPERATIONS.live]: { companyId: 'company-1' },
    [OPERATIONS.plugin]: { pluginId: 'plugin-1', streamId: 'plugin-stream-1' },
    [OPERATIONS.terminal]: { setupSessionId: 'setup-1' }
  }
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'request',
    requestId,
    instanceId: 'instance-a',
    method,
    payload: { operationId, input: inputs[operationId] ?? {} },
    deadlineMs: NOW + 1_000,
    ...overrides
  }
}

function creditPacket(sequence, streamId, instanceId = 'instance-a', generation = 7) {
  return {
    protocolVersion: 1,
    generation,
    sequence,
    kind: 'credit',
    streamId,
    instanceId,
    creditBytes: 1
  }
}

function streamPacket(sequence, streamId, instanceId = 'instance-a', generation = 7) {
  return {
    protocolVersion: 1,
    generation,
    sequence,
    kind: 'stream',
    streamId,
    instanceId,
    frameType: 'data',
    payload: { bytes: 'input' }
  }
}

function createAdapters({ pendingRequest = false } = {}) {
  const calls = []
  const disposals = []
  const requestTransport = {
    request(packet, requestContext) {
      calls.push(['request', packet.requestId, requestContext])
      if (pendingRequest) {
        return waitForAbort(requestContext.signal, () => disposals.push('request'))
      }
      return Promise.resolve([
        {
          id: 'company-1',
          issuePrefix: 'GH',
          name: 'Company 1',
          status: 'active'
        }
      ])
    }
  }
  const byteStreams = {
    open(packet, requestContext, sendFrame) {
      calls.push(['byte.open', packet.requestId, requestContext, sendFrame])
      return waitForAbort(requestContext.signal, () => disposals.push('byte'))
    },
    grantCredit(packet, ownerContext) {
      calls.push(['byte.credit', packet.streamId, ownerContext])
    }
  }
  const liveSubscriptions = {
    subscribe(packet, ownerContext, handlers) {
      calls.push(['live', packet.requestId, ownerContext, handlers])
      return {
        response: { accepted: true },
        dispose() {
          disposals.push('live')
        }
      }
    }
  }
  const pluginEventStreams = {
    subscribe(packet, ownerContext, handlers) {
      calls.push(['plugin', packet.requestId, ownerContext, handlers])
      return {
        response: { accepted: true },
        dispose() {
          disposals.push('plugin')
        }
      }
    }
  }
  const terminalStreams = {
    open(packet, requestContext, sendFrame) {
      calls.push(['terminal.open', packet.requestId, requestContext, sendFrame])
      return waitForAbort(requestContext.signal, () => disposals.push('terminal'))
    },
    grantCredit(packet, ownerContext) {
      calls.push(['terminal.credit', packet.streamId, ownerContext])
    },
    receiveFrame(packet, ownerContext) {
      calls.push(['terminal.frame', packet.streamId, ownerContext])
    }
  }
  return {
    byteStreams,
    calls,
    disposals,
    liveSubscriptions,
    pluginEventStreams,
    requestTransport,
    terminalStreams
  }
}

function createRouter(options = {}) {
  const adapters = options.adapters ?? createAdapters()
  const sent = []
  const router = new PaperclipTransportRouter({
    manifest,
    operationAuthority: operationAuthority(),
    requestTransport: adapters.requestTransport,
    byteStreams: adapters.byteStreams,
    liveSubscriptions: adapters.liveSubscriptions,
    pluginEventStreams: adapters.pluginEventStreams,
    terminalStreams: adapters.terminalStreams,
    sendPacket(packet) {
      sent.push(packet)
      options.sendPacket?.(packet)
    },
    maxActiveCorrelations: options.maxActiveCorrelations ?? 8
  })
  return { adapters, router, sent }
}

class FakePort extends EventEmitter {
  constructor() {
    super()
    this.sent = []
  }

  close() {}

  postMessage(packet) {
    this.sent.push(structuredClone(packet))
  }

  start() {}
}

function source(port, generation = 7, sessionId = 'session-7') {
  return {
    port,
    webContentsId: 61,
    ownerWindowId: 13,
    sessionId,
    generation
  }
}

function createReadySession(router, overrides = {}) {
  const port = new FakePort()
  const generation = overrides.generation ?? 7
  const sessionId = overrides.sessionId ?? 'session-7'
  const session = new PaperclipWorldSession({
    ...source(port, generation, sessionId),
    manifest,
    operationAuthority: operationAuthority(),
    operationAuthorityDescriptor: publicOperationAuthority(),
    now: () => NOW,
    createRequestId: () => 'unused-main-request',
    dispatchRequest: (packet, requestContext) => router.dispatchRequest(packet, requestContext),
    dispatchPacket: (packet, ownerContext) => router.dispatchPacket(packet, ownerContext),
    maxInFlightRequests: 8,
    maxCompletedRequestIds: 8
  })
  session.bootstrap()
  session.registerInstance('instance-a')
  session.registerInstance('instance-b')
  session.markReady()
  return { port, session }
}

function hasCode(code) {
  return (error) => error?.code === code
}

test('rejects the historical epoch-22 lock paired with the epoch-30 transport manifest', () => {
  const current = verifyOperationAuthority(manifest, operationAuthority())
  assert.equal(
    current.sourceLockDigest,
    'adbd188417c9f43e909247948b7b7317fc8ad1a1afb40ae425b7c953afbc58b3'
  )
  const mixed = operationAuthority()
  mixed.sourceLock = JSON.parse(
    readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-22.json'), 'utf8')
  )
  mixed.runtimeManifest.sourceLockDigest = canonicalSourceLockDigest(mixed.sourceLock)
  assert.equal(
    mixed.runtimeManifest.sourceLockDigest,
    'aeec5b085744a14dae477a4cd48ced4f06ff24c3992c742b917a12a67a6288eb'
  )
  assert.throws(() => verifyOperationAuthority(manifest, mixed), hasCode('BUNDLE_INTEGRITY_FAILED'))
})

test('dispatches all five catalog methods and routes stream packets by exact correlation', async () => {
  const fixture = createRouter()
  const request = requestPacket('transport.request', OPERATIONS.request, 'request-1')
  assert.deepEqual(await fixture.router.dispatchRequest(request, context()), [
    {
      id: 'company-1',
      issuePrefix: 'GH',
      name: 'Company 1',
      status: 'active'
    }
  ])

  const byte = fixture.router.dispatchRequest(
    requestPacket('transport.openByteStream', OPERATIONS.byte, 'byte-1'),
    context()
  )
  const live = fixture.router.dispatchRequest(
    requestPacket('transport.subscribeLive', OPERATIONS.live, 'live-1'),
    context()
  )
  const plugin = fixture.router.dispatchRequest(
    requestPacket('transport.subscribePlugin', OPERATIONS.plugin, 'plugin-1'),
    context()
  )
  const terminal = fixture.router.dispatchRequest(
    requestPacket('transport.openTerminal', OPERATIONS.terminal, 'terminal-1'),
    context()
  )
  await Promise.resolve()

  await fixture.router.dispatchPacket(creditPacket(2, 'byte-1'), packetContext())
  await fixture.router.dispatchPacket(creditPacket(3, 'terminal-1'), packetContext())
  await fixture.router.dispatchPacket(streamPacket(4, 'terminal-1'), packetContext())
  assert.deepEqual(
    fixture.adapters.calls.map((call) => call[0]),
    [
      'request',
      'byte.open',
      'live',
      'plugin',
      'terminal.open',
      'byte.credit',
      'terminal.credit',
      'terminal.frame'
    ]
  )
  for (const call of fixture.adapters.calls.slice(1, 5)) {
    assert.equal(Object.hasOwn(call[2], 'signal'), call[0].endsWith('.open'))
  }

  const liveHandlers = fixture.adapters.calls.find((call) => call[0] === 'live')[3]
  const pluginHandlers = fixture.adapters.calls.find((call) => call[0] === 'plugin')[3]
  liveHandlers.sendEvent({
    kind: 'event',
    eventId: 'live-event-1',
    eventType: OPERATIONS.live,
    instanceId: 'instance-a',
    payload: { entityId: 'issue-1', eventId: 'live-event-1', eventType: 'updated' }
  })
  pluginHandlers.sendEvent({
    kind: 'event',
    eventId: 'plugin-event-1',
    eventType: OPERATIONS.plugin,
    instanceId: 'instance-a',
    payload: { entityId: 'issue-2', eventId: 'plugin-event-1', eventType: 'created' }
  })
  liveHandlers.sendControl({
    kind: 'reconcile_required',
    companyId: 'company-1',
    reason: 'reconnect_exhausted'
  })
  assert.deepEqual(fixture.sent, [
    {
      kind: 'stream',
      streamId: 'live-1',
      instanceId: 'instance-a',
      frameType: 'data',
      payload: { entityId: 'issue-1', eventId: 'live-event-1', eventType: 'updated' }
    },
    {
      kind: 'stream',
      streamId: 'plugin-1',
      instanceId: 'instance-a',
      frameType: 'data',
      payload: { entityId: 'issue-2', eventId: 'plugin-event-1', eventType: 'created' }
    },
    {
      kind: 'stream',
      streamId: 'live-1',
      instanceId: 'instance-a',
      frameType: 'error',
      payload: { code: 'PORT_CLOSED', message: 'The port is closed.' }
    }
  ])
  assert.doesNotMatch(JSON.stringify(fixture.sent), /reconcile_required/)

  await fixture.router.dispose('fixture-complete')
  await fixture.router.dispose('duplicate-dispose')
  await Promise.allSettled([byte, live, plugin, terminal])
  assert.deepEqual(fixture.adapters.disposals.sort(), ['byte', 'live', 'plugin', 'terminal'])
  assert.deepEqual(fixture.router.snapshot(), {
    schemaVersion: 1,
    state: 'closed',
    activeCorrelations: 0,
    capacity: 8
  })
})

test('preserves the one 009 A1 to B2 to A3 sequence and rejects a fresh unknown instance', async () => {
  const fixture = createRouter()
  const world = createReadySession(fixture.router)
  await world.session.receive(
    requestPacket('transport.request', OPERATIONS.request, 'a-1', 1),
    source(world.port)
  )
  await world.session.receive(
    requestPacket('transport.request', OPERATIONS.request, 'b-2', 2, {
      instanceId: 'instance-b'
    }),
    source(world.port)
  )
  await world.session.receive(
    requestPacket('transport.request', OPERATIONS.request, 'a-3', 3),
    source(world.port)
  )
  assert.deepEqual(
    world.port.sent.map((packet) => [packet.sequence, packet.instanceId, packet.status]),
    [
      [1, 'instance-a', 'ok'],
      [2, 'instance-b', 'ok'],
      [3, 'instance-a', 'ok']
    ]
  )

  const freshFixture = createRouter()
  const fresh = createReadySession(freshFixture.router, {
    generation: 8,
    sessionId: 'session-8'
  })
  await assert.rejects(
    fresh.session.receive(
      requestPacket('transport.request', OPERATIONS.request, 'unknown', 1, {
        generation: 8,
        instanceId: 'instance-unknown'
      }),
      source(fresh.port, 8, 'session-8')
    ),
    hasCode('INSTANCE_MISMATCH')
  )
  assert.equal(freshFixture.adapters.calls.length, 0)
  assert.equal(fresh.session.snapshot().nextExpectedInboundSequence, 1)
})

test('rejects unknown fields, operations, packet kinds, owners, generations, and capacity', async () => {
  const fixture = createRouter({ maxActiveCorrelations: 1 })
  await assert.rejects(
    fixture.router.dispatchRequest(
      {
        ...requestPacket('transport.request', OPERATIONS.request, 'extra'),
        unexpected: true
      },
      context()
    ),
    hasCode('INVALID_MESSAGE')
  )
  await assert.rejects(
    fixture.router.dispatchRequest(
      requestPacket('transport.request', 'paperclip.embedded.unknown.v2', 'unknown'),
      context()
    ),
    hasCode('UNKNOWN_METHOD')
  )

  const byte = fixture.router.dispatchRequest(
    requestPacket('transport.openByteStream', OPERATIONS.byte, 'owned-byte'),
    context()
  )
  await Promise.resolve()
  await assert.rejects(
    fixture.router.dispatchRequest(
      requestPacket('transport.request', OPERATIONS.request, 'over-capacity'),
      context()
    ),
    hasCode('INVALID_MESSAGE')
  )
  await assert.rejects(
    fixture.router.dispatchPacket(
      creditPacket(2, 'owned-byte', 'instance-b'),
      packetContext('instance-b')
    ),
    hasCode('INSTANCE_MISMATCH')
  )
  await assert.rejects(
    fixture.router.dispatchPacket(
      creditPacket(3, 'owned-byte', 'instance-a', 6),
      packetContext('instance-a', 6)
    ),
    hasCode('STALE_GENERATION')
  )
  await assert.rejects(
    fixture.router.dispatchPacket(
      { ...creditPacket(4, 'owned-byte'), kind: 'mystery' },
      packetContext()
    ),
    hasCode('INVALID_MESSAGE')
  )

  await fixture.router.dispose('fixture-complete')
  await Promise.allSettled([byte])
})

test('dispose aborts every active adapter without creating sequence or replay authority', async () => {
  const adapters = createAdapters({ pendingRequest: true })
  const fixture = createRouter({ adapters, maxActiveCorrelations: 4 })
  const pending = [
    fixture.router.dispatchRequest(
      requestPacket('transport.request', OPERATIONS.request, 'request-pending'),
      context()
    ),
    fixture.router.dispatchRequest(
      requestPacket('transport.openByteStream', OPERATIONS.byte, 'byte-pending'),
      context()
    ),
    fixture.router.dispatchRequest(
      requestPacket('transport.subscribeLive', OPERATIONS.live, 'live-pending'),
      context()
    ),
    fixture.router.dispatchRequest(
      requestPacket('transport.openTerminal', OPERATIONS.terminal, 'terminal-pending'),
      context()
    )
  ]
  await Promise.resolve()
  assert.equal(fixture.router.snapshot().activeCorrelations, 4)
  await fixture.router.dispose('owner-destroy')
  await Promise.allSettled(pending)
  assert.deepEqual(adapters.disposals.sort(), ['byte', 'live', 'request', 'terminal'])
  assert.doesNotMatch(
    implementationSource,
    /PortEnvelope|routeId|allocateSequence|expectedSequence|nextSequence|tombstone|replay/iu
  )
})
