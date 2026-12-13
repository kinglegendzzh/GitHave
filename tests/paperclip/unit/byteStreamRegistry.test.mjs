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
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/ByteStreamRegistry.js')

assert.equal(
  existsSync(implementationPath),
  true,
  'P2-04 RED: ByteStreamRegistry.js must implement the adjacent GREEN'
)

const { ByteStreamRegistry } = await import(pathToFileURL(implementationPath).href)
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
const BOARD_CHAT = 'paperclip.embedded.boardchat.open.v2'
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

function streamRequest(sequence, requestId, overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence,
    kind: 'request',
    requestId,
    instanceId: 'instance-a',
    method: 'transport.openByteStream',
    payload: {
      operationId: BOARD_CHAT,
      input: {
        companyId: 'company-1',
        issueId: 'issue-1',
        prompt: 'Summarize the issue'
      }
    },
    deadlineMs: NOW + 1_000,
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

function createRegistryFixture(overrides = {}) {
  const upstreamCalls = []
  const openUpstream =
    overrides.openUpstream ??
    ((descriptor) => {
      upstreamCalls.push(descriptor)
      return {
        async read() {
          return { kind: 'eof' }
        },
        cancel() {}
      }
    })
  const byteStreams = new ByteStreamRegistry({
    manifest,
    operationAuthority: operationAuthority(),
    openUpstream,
    maxActiveStreams: overrides.maxActiveStreams ?? 2
  })
  return { byteStreams, openUpstream, upstreamCalls }
}

function createReadySession(byteStreams, overrides = {}) {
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
      return byteStreams.open(packet, context, (frame) => session.send(frame))
    },
    dispatchPacket(packet, context) {
      if (packet.kind !== 'credit') throw new Error('unexpected packet kind')
      return byteStreams.grantCredit(packet, context)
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

test('streams a fixed POST body in order and stops reading until credit is granted', async () => {
  const halfCredit = INITIAL_CREDIT / 2
  const firstBytes = 'a'.repeat(halfCredit)
  const secondBytes = 'b'.repeat(halfCredit)
  const reads = []
  const fixture = createRegistryFixture({
    openUpstream(descriptor) {
      fixture.upstreamCalls.push(descriptor)
      let index = 0
      const frames = [
        { kind: 'data', bytes: firstBytes },
        { kind: 'data', bytes: secondBytes },
        { kind: 'data', bytes: 'done' },
        { kind: 'eof' }
      ]
      return {
        async read(maxBytes) {
          reads.push(maxBytes)
          return frames[index++]
        },
        cancel() {}
      }
    }
  })
  const world = createReadySession(fixture.byteStreams)
  const opened = world.session.receive(streamRequest(1, 'stream-1'), source(world.port))
  await new Promise((resolve) => setImmediate(resolve))

  assert.deepEqual(reads, [INITIAL_CREDIT, halfCredit])
  assert.equal(world.port.sent.length, 2)
  assert.equal(world.port.sent[0].kind, 'stream')
  assert.equal(world.port.sent[0].streamId, 'stream-1')
  assert.equal(world.port.sent[0].frameType, 'data')
  assert.equal(world.port.sent[0].payload.bytes.length, halfCredit)
  assert.equal(world.port.sent[1].payload.bytes.length, halfCredit)
  assert.deepEqual(fixture.byteStreams.snapshot(), {
    schemaVersion: 1,
    activeStreams: 1,
    capacity: 2
  })

  await world.session.receive(creditPacket(2, 'stream-1', 5), source(world.port))
  await opened

  assert.deepEqual(reads, [INITIAL_CREDIT, halfCredit, 5, 1])
  assert.deepEqual(
    world.port.sent.slice(2).map((packet) => ({
      kind: packet.kind,
      frameType: packet.frameType,
      sequence: packet.sequence,
      status: packet.status,
      payload: packet.frameType === 'data' ? packet.payload : undefined
    })),
    [
      {
        kind: 'stream',
        frameType: 'data',
        sequence: 3,
        status: undefined,
        payload: { bytes: 'done' }
      },
      {
        kind: 'stream',
        frameType: 'eof',
        sequence: 4,
        status: undefined,
        payload: undefined
      },
      {
        kind: 'response',
        frameType: undefined,
        sequence: 5,
        status: 'ok',
        payload: undefined
      }
    ]
  )
  assert.deepEqual(world.port.sent.at(-1).payload, { accepted: true })
  assert.deepEqual(fixture.byteStreams.snapshot(), {
    schemaVersion: 1,
    activeStreams: 0,
    capacity: 2
  })

  assert.equal(fixture.upstreamCalls.length, 1)
  const descriptor = fixture.upstreamCalls[0]
  assert.deepEqual(Object.keys(descriptor).sort(), [
    'body',
    'deadlineMs',
    'method',
    'operationId',
    'path',
    'signal'
  ])
  assert.equal(descriptor.operationId, BOARD_CHAT)
  assert.equal(descriptor.method, 'POST')
  assert.equal(descriptor.path, '/board/chat/stream')
  assert.deepEqual(descriptor.body, {
    companyId: 'company-1',
    issueId: 'issue-1',
    prompt: 'Summarize the issue'
  })
  assert.doesNotMatch(JSON.stringify(world.port.sent), /\/board\/chat|POST|prompt|token|secret/i)
})

test('synchronously cancels the upstream handle on 009 cancel and owner destroy', async () => {
  const pendingReads = []
  const cancels = []
  const fixture = createRegistryFixture({
    openUpstream() {
      const pending = deferred()
      pendingReads.push(pending)
      return {
        read() {
          return pending.promise
        },
        cancel(reason) {
          cancels.push(reason)
          pending.reject(reason)
        }
      }
    }
  })
  const world = createReadySession(fixture.byteStreams)
  const opened = world.session.receive(streamRequest(1, 'cancel-stream'), source(world.port))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(fixture.byteStreams.snapshot().activeStreams, 1)

  await world.session.receive(cancelPacket(2, 'cancel-stream'), source(world.port))
  assert.equal(fixture.byteStreams.snapshot().activeStreams, 0)
  assert.equal(cancels.length, 1)
  await opened

  const owner = createReadySession(fixture.byteStreams, {
    generation: 8,
    sessionId: 'session-8'
  })
  const ownerOpened = owner.session.receive(
    streamRequest(1, 'owner-stream', { generation: 8 }),
    source(owner.port, 8, 'session-8')
  )
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(fixture.byteStreams.snapshot().activeStreams, 1)
  const disposing = owner.session.dispose('owner-destroy')
  assert.equal(fixture.byteStreams.snapshot().activeStreams, 0)
  assert.equal(cancels.length, 2)
  await Promise.all([ownerOpened, disposing])
})

test('emits a closed terminal error without leaking upstream details', async () => {
  const fixture = createRegistryFixture({
    openUpstream() {
      return {
        async read() {
          return { kind: 'error', code: 'INVALID_MESSAGE' }
        },
        cancel() {}
      }
    }
  })
  const world = createReadySession(fixture.byteStreams)
  await world.session.receive(streamRequest(1, 'error-stream'), source(world.port))

  assert.equal(world.port.sent[0].kind, 'stream')
  assert.equal(world.port.sent[0].frameType, 'error')
  assert.deepEqual(world.port.sent[0].payload, {
    code: 'INVALID_MESSAGE',
    message: 'The message is invalid.'
  })
  assert.equal(world.port.sent[1].kind, 'response')
  assert.equal(world.port.sent[1].status, 'ok')
  assert.doesNotMatch(JSON.stringify(world.port.sent), /path|url|token|secret|authorization/i)
})

test('rejects credit from another accepted instance before another read', async () => {
  const pending = deferred()
  let reads = 0
  const fixture = createRegistryFixture({
    openUpstream() {
      return {
        read() {
          reads += 1
          return pending.promise
        },
        cancel(reason) {
          pending.reject(reason)
        }
      }
    }
  })
  const world = createReadySession(fixture.byteStreams)
  const opened = world.session.receive(streamRequest(1, 'owned-stream'), source(world.port))
  await Promise.resolve()
  await Promise.resolve()

  await assert.rejects(
    world.session.receive(
      creditPacket(2, 'owned-stream', 1, { instanceId: 'instance-b' }),
      source(world.port)
    ),
    hasCode('INSTANCE_MISMATCH')
  )
  assert.equal(reads, 1)
  assert.equal(fixture.byteStreams.snapshot().activeStreams, 1)
  const disposing = world.session.dispose('fixture-complete')
  assert.equal(fixture.byteStreams.snapshot().activeStreams, 0)
  await Promise.all([opened, disposing])
})
