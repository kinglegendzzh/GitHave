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
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/TerminalStreamRegistry.js')

assert.equal(
  existsSync(implementationPath),
  true,
  'P2-10 RED: TerminalStreamRegistry.js must implement the adjacent GREEN'
)

const { TerminalStreamRegistry } = await import(pathToFileURL(implementationPath).href)
const require = createRequire(import.meta.url)
const { PaperclipWorldSession } = require('../../../src/main/security/PaperclipWorldSession.js')
const { loadCapabilityManifest } = require('../../../src/main/security/paperclipWorldProtocol.js')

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
const NOW = 20_000
const TERMINAL = 'paperclip.embedded.terminal.open.v2'
const INITIAL_CREDIT = 1024 * 1024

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

class FakePort extends EventEmitter {
  constructor() {
    super()
    this.closed = 0
    this.sent = []
  }

  close() {
    this.closed += 1
  }

  postMessage(packet) {
    this.sent.push(structuredClone(packet))
  }

  start() {}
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

function source(port, generation = 7, sessionId = 'session-7') {
  return {
    port,
    webContentsId: 51,
    ownerWindowId: 11,
    sessionId,
    generation
  }
}

function terminalRequest(sequence, requestId, overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'request',
    requestId,
    instanceId: 'instance-a',
    method: 'transport.openTerminal',
    payload: {
      operationId: TERMINAL,
      input: { setupSessionId: 'setup-1' }
    },
    deadlineMs: NOW + 1_000,
    ...overrides
  }
}

function dataPacket(sequence, streamId, bytes, overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'stream',
    streamId,
    instanceId: 'instance-a',
    frameType: 'data',
    payload: { bytes },
    ...overrides
  }
}

function creditPacket(sequence, streamId, creditBytes, overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'credit',
    streamId,
    instanceId: 'instance-a',
    creditBytes,
    ...overrides
  }
}

function cancelPacket(sequence, requestId, overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'cancel',
    requestId,
    instanceId: 'instance-a',
    reasonCode: 'caller-cancelled',
    ...overrides
  }
}

function createFixture(openTerminal, maxActiveStreams = 2) {
  const connections = []
  const terminals = new TerminalStreamRegistry({
    manifest,
    operationAuthority: operationAuthority(),
    openTerminal(descriptor) {
      connections.push(descriptor)
      return openTerminal(descriptor)
    },
    maxActiveStreams
  })
  return { connections, terminals }
}

function createReadySession(terminals, overrides = {}) {
  const port = new FakePort()
  const generation = overrides.generation ?? 7
  const sessionId = overrides.sessionId ?? 'session-7'
  let session
  session = new PaperclipWorldSession({
    ...source(port, generation, sessionId),
    manifest,
    operationAuthority: operationAuthority(),
    operationAuthorityDescriptor: publicOperationAuthority(),
    now: () => NOW,
    createRequestId: () => 'unused-main-request',
    dispatchRequest(packet, context) {
      return terminals.open(packet, context, (frame) => session.send(frame))
    },
    dispatchPacket(packet, context) {
      if (packet.kind === 'credit') return terminals.grantCredit(packet, context)
      if (packet.kind === 'stream') return terminals.receiveFrame(packet, context)
      throw new Error('unexpected packet kind')
    },
    maxInFlightRequests: 4,
    maxCompletedRequestIds: 8
  })
  session.bootstrap()
  session.registerInstance('instance-a')
  session.registerInstance('instance-b')
  session.markReady()
  return { generation, port, session, sessionId }
}

function hasCode(code) {
  return (error) => error?.code === code
}

test('keeps the token hidden and preserves ordered writes and credit-bounded reads', async () => {
  const firstWrite = deferred()
  const writes = []
  const reads = []
  let readIndex = 0
  const fixture = createFixture(() => ({
    async read(maxBytes) {
      reads.push(maxBytes)
      readIndex += 1
      if (readIndex === 1) return { kind: 'data', bytes: 'o'.repeat(INITIAL_CREDIT / 2) }
      if (readIndex === 2) return { kind: 'data', bytes: 'p'.repeat(INITIAL_CREDIT / 2) }
      if (readIndex === 3) return { kind: 'data', bytes: 'done' }
      return { kind: 'eof' }
    },
    async write(bytes) {
      writes.push(bytes)
      if (writes.length === 1) await firstWrite.promise
    },
    close() {}
  }))
  const world = createReadySession(fixture.terminals)
  const opened = world.session.receive(terminalRequest(1, 'terminal-1'), source(world.port))
  await new Promise((resolve) => setImmediate(resolve))

  assert.deepEqual(reads, [INITIAL_CREDIT, INITIAL_CREDIT / 2])
  assert.equal(world.port.sent[0].payload.bytes.length, INITIAL_CREDIT / 2)
  assert.equal(world.port.sent[1].payload.bytes.length, INITIAL_CREDIT / 2)
  const writeOne = world.session.receive(dataPacket(2, 'terminal-1', 'input-1'), source(world.port))
  const writeTwo = world.session.receive(dataPacket(3, 'terminal-1', 'input-2'), source(world.port))
  await Promise.resolve()
  assert.deepEqual(writes, ['input-1'])
  firstWrite.resolve()
  await Promise.all([writeOne, writeTwo])
  assert.deepEqual(writes, ['input-1', 'input-2'])

  await world.session.receive(creditPacket(4, 'terminal-1', 5), source(world.port))
  await opened
  assert.deepEqual(reads, [INITIAL_CREDIT, INITIAL_CREDIT / 2, 5, 1])
  assert.deepEqual(
    world.port.sent.slice(2).map((packet) => [packet.kind, packet.frameType]),
    [
      ['stream', 'data'],
      ['stream', 'eof'],
      ['response', undefined]
    ]
  )
  assert.deepEqual(fixture.terminals.snapshot(), {
    schemaVersion: 1,
    activeStreams: 0,
    capacity: 2
  })

  assert.equal(fixture.connections.length, 1)
  assert.deepEqual(Object.keys(fixture.connections[0]).sort(), [
    'deadlineMs',
    'method',
    'operationId',
    'path',
    'signal'
  ])
  assert.equal(
    fixture.connections[0].path,
    '/environment-custom-image-setup-sessions/setup-1/terminal/ws'
  )
  assert.doesNotMatch(
    JSON.stringify({ connections: fixture.connections, packets: world.port.sent }),
    /authorization|bearer|header|secret|token|url/i
  )
})

test('synchronously closes on cancel and owner teardown', async () => {
  const pendingReads = []
  const closes = []
  const fixture = createFixture(() => {
    const pending = deferred()
    pendingReads.push(pending)
    return {
      read() {
        return pending.promise
      },
      async write() {},
      close(reason) {
        closes.push(reason)
        pending.reject(reason)
      }
    }
  })
  const world = createReadySession(fixture.terminals)
  const opened = world.session.receive(terminalRequest(1, 'cancel-terminal'), source(world.port))
  await Promise.resolve()
  await Promise.resolve()
  await world.session.receive(cancelPacket(2, 'cancel-terminal'), source(world.port))
  assert.equal(fixture.terminals.snapshot().activeStreams, 0)
  assert.equal(closes.length, 1)
  await opened

  const owner = createReadySession(fixture.terminals, {
    generation: 8,
    sessionId: 'session-8'
  })
  const ownerOpened = owner.session.receive(
    terminalRequest(1, 'owner-terminal', { generation: 8 }),
    source(owner.port, 8, 'session-8')
  )
  await Promise.resolve()
  await Promise.resolve()
  const disposing = owner.session.dispose('owner-destroy')
  assert.equal(fixture.terminals.snapshot().activeStreams, 0)
  assert.equal(closes.length, 2)
  await Promise.all([ownerOpened, disposing])
})

test('rejects cross-instance frames and stale generation before terminal writes', async () => {
  const pending = deferred()
  const writes = []
  const fixture = createFixture(() => ({
    read() {
      return pending.promise
    },
    async write(bytes) {
      writes.push(bytes)
    },
    close(reason) {
      pending.reject(reason)
    }
  }))
  const world = createReadySession(fixture.terminals)
  const opened = world.session.receive(terminalRequest(1, 'owned-terminal'), source(world.port))
  await Promise.resolve()
  await Promise.resolve()

  await assert.rejects(
    world.session.receive(
      dataPacket(2, 'owned-terminal', 'foreign', { instanceId: 'instance-b' }),
      source(world.port)
    ),
    hasCode('INSTANCE_MISMATCH')
  )
  assert.deepEqual(writes, [])
  assert.equal(fixture.terminals.snapshot().activeStreams, 1)

  await assert.rejects(
    world.session.receive(
      dataPacket(3, 'owned-terminal', 'stale', { generation: 6 }),
      source(world.port)
    ),
    hasCode('STALE_GENERATION')
  )
  assert.deepEqual(writes, [])
  assert.equal(fixture.terminals.snapshot().activeStreams, 0)
  await opened
})
