import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync, existsSync } from 'node:fs'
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
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/PaperclipTransport.js')

assert.equal(
  existsSync(implementationPath),
  true,
  'P2-02 RED: PaperclipTransport.js must implement the adjacent GREEN'
)

const { PaperclipTransport } = await import(pathToFileURL(implementationPath).href)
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
const NOW = 10_000
const COMPANIES = 'paperclip.embedded.companies.list.v2'
const UPDATE_ISSUE = 'paperclip.embedded.issues.update.v2'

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
    this.sent = []
  }

  close() {}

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

function fakeScheduler(start = NOW) {
  let clock = start
  let nextId = 0
  const tasks = new Map()
  return {
    cancelTimeout(id) {
      tasks.delete(id)
    },
    now: () => clock,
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

function source(port, generation = 7, sessionId = 'session-7') {
  return {
    port,
    webContentsId: 41,
    ownerWindowId: 9,
    sessionId,
    generation
  }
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
    payload: { operationId: COMPANIES, input: {} },
    deadlineMs: NOW + 1_000,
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

function createTransportFixture(overrides = {}) {
  const managerCalls = []
  const upstreamCalls = []
  const manager = {
    async ensureReady() {
      managerCalls.push('ensureReady')
      return { state: 'ready', mode: 'read_write' }
    },
    ...overrides.manager
  }
  const requestUpstream =
    overrides.requestUpstream ??
    ((descriptor) => {
      upstreamCalls.push(descriptor)
      const id = descriptor.body?.id ?? descriptor.instanceId ?? 'company-1'
      return {
        response: Promise.resolve([
          { id, issuePrefix: 'GH', name: 'Company 1', status: 'active' }
        ]),
        cancel() {}
      }
    })
  const transport = new PaperclipTransport({
    manifest,
    operationAuthority: operationAuthority(),
    manager,
    requestUpstream,
    maxActiveHandles: overrides.maxActiveHandles ?? 2
  })
  return { managerCalls, requestUpstream, transport, upstreamCalls }
}

function createReadySession(transport, overrides = {}) {
  const port = new FakePort()
  const scheduler = overrides.scheduler ?? fakeScheduler()
  const generation = overrides.generation ?? 7
  const sessionId = overrides.sessionId ?? 'session-7'
  const session = new PaperclipWorldSession({
    ...source(port, generation, sessionId),
    manifest,
    operationAuthority: operationAuthority(),
    operationAuthorityDescriptor: publicOperationAuthority(),
    now: scheduler.now,
    scheduleTimeout: scheduler.scheduleTimeout,
    cancelTimeout: scheduler.cancelTimeout,
    createRequestId: () => 'unused-main-request',
    dispatchRequest: (packet, context) => transport.request(packet, context),
    dispatchPacket: async () => undefined,
    maxInFlightRequests: 4,
    maxCompletedRequestIds: 8
  })
  session.bootstrap()
  session.registerInstance('instance-a')
  session.markReady()
  return { generation, port, scheduler, session, sessionId }
}

function hasCode(code) {
  return (error) => error?.code === code
}

test('dispatches accepted A1 then B2 then A3 through catalog-only HTTP authority', async () => {
  const fixture = createTransportFixture()
  const world = createReadySession(fixture.transport)
  world.session.registerInstance('instance-b')

  await world.session.receive(requestPacket(1, 'a-1'), source(world.port))
  await world.session.receive(
    requestPacket(2, 'b-2', { instanceId: 'instance-b' }),
    source(world.port)
  )
  await world.session.receive(requestPacket(3, 'a-3'), source(world.port))

  assert.equal(fixture.managerCalls.length, 3)
  assert.equal(fixture.upstreamCalls.length, 3)
  for (const descriptor of fixture.upstreamCalls) {
    assert.deepEqual(Object.keys(descriptor).sort(), [
      'body',
      'deadlineMs',
      'method',
      'operationId',
      'path',
      'signal'
    ])
    assert.equal(descriptor.operationId, COMPANIES)
    assert.equal(descriptor.method, 'GET')
    assert.equal(descriptor.path, '/companies')
    assert.equal(descriptor.body, null)
    assert.equal(descriptor.deadlineMs, NOW + 1_000)
    assert.equal(descriptor.signal instanceof AbortSignal, true)
    assert.doesNotMatch(
      JSON.stringify({ ...descriptor, signal: undefined }),
      /token|secret|authorization|header|host|url|port|owner|webContents|command|cwd|shell/i
    )
  }
  assert.deepEqual(
    world.port.sent.map((packet) => ({
      instanceId: packet.instanceId,
      kind: packet.kind,
      sequence: packet.sequence,
      status: packet.status
    })),
    [
      { instanceId: 'instance-a', kind: 'response', sequence: 1, status: 'ok' },
      { instanceId: 'instance-b', kind: 'response', sequence: 2, status: 'ok' },
      { instanceId: 'instance-a', kind: 'response', sequence: 3, status: 'ok' }
    ]
  )
  assert.deepEqual(fixture.transport.snapshot(), {
    schemaVersion: 1,
    activeHandles: 0,
    capacity: 2
  })
})

test('renders ID bindings in Main and sends only the closed non-ID body upstream', async () => {
  const calls = []
  const fixture = createTransportFixture({
    requestUpstream(descriptor) {
      calls.push(descriptor)
      return {
        response: Promise.resolve({ id: 'issue-1', label: 'Renamed' }),
        cancel() {}
      }
    }
  })
  const world = createReadySession(fixture.transport)
  await world.session.receive(
    requestPacket(1, 'update-1', {
      payload: {
        operationId: UPDATE_ISSUE,
        input: { id: 'issue-1', title: 'Renamed' }
      }
    }),
    source(world.port)
  )

  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'PATCH')
  assert.equal(calls[0].path, '/issues/issue-1')
  assert.deepEqual(calls[0].body, { title: 'Renamed' })
  assert.equal(Object.hasOwn(calls[0].body, 'id'), false)
  assert.doesNotMatch(JSON.stringify(world.port.sent), /\/issues|PATCH|title|token|secret|port/i)
})

test('keeps unknown instance, owner, generation, and closed schema at the 009 boundary', async () => {
  const fixture = createTransportFixture()
  const fresh = createReadySession(fixture.transport, {
    generation: 8,
    sessionId: 'session-8'
  })
  const freshSource = source(fresh.port, 8, 'session-8')

  await assert.rejects(
    fresh.session.receive(
      requestPacket(1, 'unknown-instance', {
        generation: 8,
        instanceId: 'instance-unknown'
      }),
      freshSource
    ),
    hasCode('INSTANCE_MISMATCH')
  )
  assert.equal(fixture.upstreamCalls.length, 0)
  assert.equal(fresh.session.snapshot().nextExpectedInboundSequence, 1)

  const badOwner = createReadySession(fixture.transport, {
    generation: 9,
    sessionId: 'session-9'
  })
  await assert.rejects(
    badOwner.session.receive(
      requestPacket(1, 'wrong-owner', { generation: 9 }),
      source(badOwner.port, 9, 'other-session')
    ),
    hasCode('OWNER_MISMATCH')
  )
  assert.equal(fixture.upstreamCalls.length, 0)

  const badSchema = createReadySession(fixture.transport, {
    generation: 10,
    sessionId: 'session-10'
  })
  await assert.rejects(
    badSchema.session.receive(
      requestPacket(1, 'bad-schema', {
        generation: 10,
        payload: { operationId: COMPANIES, input: { unexpected: true } }
      }),
      source(badSchema.port, 10, 'session-10')
    ),
    hasCode('INVALID_PAYLOAD')
  )
  assert.equal(fixture.upstreamCalls.length, 0)
})

test('validates the bounded response before it crosses the port', async () => {
  const fixture = createTransportFixture({
    requestUpstream() {
      return {
        response: Promise.resolve([
          { id: 'company-1', label: 'Company 1', unexpected: 'not closed' }
        ]),
        cancel() {}
      }
    }
  })
  const world = createReadySession(fixture.transport)
  await world.session.receive(requestPacket(1, 'invalid-response'), source(world.port))
  assert.equal(world.port.sent.length, 1)
  assert.equal(world.port.sent[0].status, 'error')
  assert.deepEqual(world.port.sent[0].payload, {
    code: 'INVALID_PAYLOAD',
    message: 'The capability payload is invalid.'
  })
  assert.doesNotMatch(JSON.stringify(world.port.sent[0]), /unexpected|not closed/)
})

test('synchronously releases the bounded upstream handle on 009 cancel and deadline', async () => {
  const pendingHandles = []
  const cancelReasons = []
  const fixture = createTransportFixture({
    maxActiveHandles: 1,
    requestUpstream() {
      const pending = deferred()
      pendingHandles.push(pending)
      return {
        response: pending.promise,
        cancel(reason) {
          cancelReasons.push(reason)
          pending.reject(reason)
        }
      }
    }
  })
  const world = createReadySession(fixture.transport)
  const first = world.session.receive(requestPacket(1, 'cancel-me'), source(world.port))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(fixture.transport.snapshot().activeHandles, 1)

  await world.session.receive(cancelPacket(2, 'cancel-me'), source(world.port))
  assert.equal(fixture.transport.snapshot().activeHandles, 0)
  assert.equal(cancelReasons.length, 1)
  await first

  const deadlineScheduler = fakeScheduler()
  const deadlineWorld = createReadySession(fixture.transport, {
    generation: 8,
    sessionId: 'session-8',
    scheduler: deadlineScheduler
  })
  const timed = deadlineWorld.session.receive(
    requestPacket(1, 'time-out', { generation: 8, deadlineMs: NOW + 20 }),
    source(deadlineWorld.port, 8, 'session-8')
  )
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(fixture.transport.snapshot().activeHandles, 1)
  deadlineScheduler.advance(20)
  assert.equal(fixture.transport.snapshot().activeHandles, 0)
  assert.equal(cancelReasons.length, 2)
  await timed
})
