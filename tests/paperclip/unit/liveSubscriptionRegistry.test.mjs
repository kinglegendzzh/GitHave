import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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
  'src/main/paperclip/LiveSubscriptionRegistry.js'
)

assert.equal(
  existsSync(implementationPath),
  true,
  'P2-06 RED: LiveSubscriptionRegistry.js must implement the adjacent GREEN'
)

const { LiveSubscriptionRegistry } = await import(pathToFileURL(implementationPath).href)
const manifest = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'config/paperclip-world-capabilities.json'), 'utf8')
)
const catalog = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-operations.json'), 'utf8')
)
const schemaRegistry = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-schemas.json'), 'utf8')
)
const sourceLock = JSON.parse(
  readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'), 'utf8')
)
const LIVE_OPERATION = 'paperclip.embedded.live.subscribe.v2'

function operationAuthority() {
  return {
    catalog: structuredClone(catalog),
    registry: structuredClone(schemaRegistry),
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
        canonicalSha256: canonicalRegistryDigest(schemaRegistry),
        catalogVersion: schemaRegistry.catalogVersion,
        path: sourceLock.operationSchemaRegistry.path,
        schemaVersion: schemaRegistry.schemaVersion
      }
    }
  }
}

function requestPacket(requestId, companyId = 'company-1', overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence: 1,
    kind: 'request',
    requestId,
    instanceId: 'instance-a',
    method: 'transport.subscribeLive',
    payload: {
      operationId: LIVE_OPERATION,
      input: { companyId }
    },
    deadlineMs: 31_000,
    ...overrides
  }
}

function context(instanceId = 'instance-a', overrides = {}) {
  return {
    generation: 7,
    instanceId,
    sessionId: 'session-7',
    ...overrides
  }
}

function fakeReconnectScheduler() {
  let nextId = 0
  const scheduled = []
  return {
    cancelReconnect(id) {
      const task = scheduled.find((candidate) => candidate.id === id)
      if (task) task.cancelled = true
    },
    scheduleReconnect(callback, delayMs) {
      const task = { id: ++nextId, callback, delayMs, cancelled: false }
      scheduled.push(task)
      return task.id
    },
    async runNext() {
      const task = scheduled.find((candidate) => !candidate.cancelled && !candidate.ran)
      assert.ok(task, 'expected one scheduled reconnect')
      task.ran = true
      await task.callback()
      return task
    },
    scheduled
  }
}

function fakeSocket(id) {
  let handlers
  const calls = []
  return {
    calls,
    handle: {
      close(reason) {
        calls.push(['close', reason])
      },
      ping() {
        calls.push(['ping'])
      },
      setHandlers(value) {
        assert.equal(handlers, undefined)
        handlers = value
      }
    },
    emitEvent(event) {
      handlers.onEvent(event)
    },
    emitPong() {
      handlers.onPong()
    },
    emitClose(reason = 'socket-closed') {
      handlers.onClose(reason)
    },
    id
  }
}

function createFixture(overrides = {}) {
  const connections = []
  const sockets = overrides.sockets ?? [fakeSocket('socket-1')]
  const scheduler = overrides.scheduler ?? fakeReconnectScheduler()
  const connectCompany =
    overrides.connectCompany ??
    ((descriptor) => {
      connections.push(descriptor)
      const socket = sockets[connections.length - 1]
      assert.ok(socket, 'fixture needs another socket')
      return socket.handle
    })
  const live = new LiveSubscriptionRegistry({
    manifest,
    operationAuthority: operationAuthority(),
    connectCompany,
    scheduleReconnect: scheduler.scheduleReconnect,
    cancelReconnect: scheduler.cancelReconnect,
    maxReconnectAttempts: overrides.maxReconnectAttempts ?? 2,
    reconnectDelaysMs: overrides.reconnectDelaysMs ?? [10, 20],
    maxSubscriptions: overrides.maxSubscriptions ?? 8
  })
  return { connections, live, scheduler, sockets }
}

function subscribe(live, packet, ownerContext) {
  const events = []
  const controls = []
  const result = live.subscribe(packet, ownerContext, {
    sendEvent(event) {
      events.push(event)
    },
    sendControl(control) {
      controls.push(control)
    }
  })
  return { controls, events, result }
}

test('reuses one company and actor-scope socket with exact owner refs', () => {
  const fixture = createFixture()
  const first = subscribe(fixture.live, requestPacket('subscription-a'), context())
  const second = subscribe(
    fixture.live,
    requestPacket('subscription-b', 'company-1', {
      instanceId: 'instance-b',
      sequence: 2
    }),
    context('instance-b')
  )

  assert.equal(fixture.connections.length, 1)
  assert.deepEqual(Object.keys(fixture.connections[0]).sort(), [
    'actorScope',
    'companyId',
    'method',
    'operationId',
    'path'
  ])
  assert.deepEqual(fixture.connections[0], {
    operationId: LIVE_OPERATION,
    companyId: 'company-1',
    actorScope: 'board',
    method: 'GET',
    path: '/companies/company-1/events/ws'
  })
  assert.doesNotMatch(
    JSON.stringify(fixture.connections[0]),
    /url|host|port|token|secret|header|lastEventId|replay/i
  )
  assert.deepEqual(first.result.response, { accepted: true })
  assert.deepEqual(second.result.response, { accepted: true })
  assert.notEqual(first.result.dispose, second.result.dispose)
  assert.deepEqual(fixture.live.snapshot(), {
    schemaVersion: 1,
    activeCompanies: 1,
    activeSubscriptions: 2,
    reconnectingCompanies: 0
  })

  first.result.dispose()
  assert.deepEqual(fixture.sockets[0].calls, [])
  assert.equal(fixture.live.snapshot().activeSubscriptions, 1)
  second.result.dispose()
  assert.deepEqual(fixture.sockets[0].calls, [['close', 'last-subscriber-closed']])
  assert.equal(fixture.live.snapshot().activeCompanies, 0)
})

test('fans out closed events and performs deterministic ping/pong health checks', () => {
  const fixture = createFixture()
  const first = subscribe(fixture.live, requestPacket('subscription-a'), context())
  const second = subscribe(
    fixture.live,
    requestPacket('subscription-b', 'company-1', { instanceId: 'instance-b' }),
    context('instance-b')
  )

  fixture.sockets[0].emitEvent({
    entityId: 'issue-1',
    eventId: 'event-1',
    eventType: 'updated'
  })
  assert.deepEqual(first.events, [
    {
      kind: 'event',
      eventId: 'event-1',
      eventType: LIVE_OPERATION,
      instanceId: 'instance-a',
      payload: { entityId: 'issue-1', eventId: 'event-1', eventType: 'updated' }
    }
  ])
  assert.equal(second.events[0].instanceId, 'instance-b')

  fixture.live.heartbeat()
  assert.deepEqual(fixture.sockets[0].calls, [['ping']])
  fixture.sockets[0].emitPong()
  fixture.live.heartbeat()
  assert.deepEqual(fixture.sockets[0].calls, [['ping'], ['ping']])
  first.result.dispose()
  second.result.dispose()
})

test('bounds reconnect and requires cache reconciliation without replay state', async () => {
  const sockets = [fakeSocket('socket-1'), fakeSocket('socket-2'), fakeSocket('socket-3')]
  const fixture = createFixture({ sockets, maxReconnectAttempts: 2 })
  const subscription = subscribe(fixture.live, requestPacket('subscription-a'), context())

  sockets[0].emitClose('network-lost')
  assert.deepEqual(
    fixture.scheduler.scheduled.map((task) => task.delayMs),
    [10]
  )
  assert.equal(fixture.live.snapshot().reconnectingCompanies, 1)
  await fixture.scheduler.runNext()
  assert.equal(fixture.connections.length, 2)
  assert.deepEqual(subscription.controls, [
    {
      kind: 'reconcile_required',
      companyId: 'company-1',
      reason: 'connection_reestablished'
    }
  ])

  sockets[1].emitClose('network-lost-again')
  await fixture.scheduler.runNext()
  assert.equal(fixture.connections.length, 3)
  sockets[2].emitClose('network-lost-final')
  assert.equal(fixture.scheduler.scheduled.filter((task) => !task.cancelled).length, 2)
  assert.deepEqual(subscription.controls.at(-1), {
    kind: 'reconcile_required',
    companyId: 'company-1',
    reason: 'reconnect_exhausted'
  })
  assert.equal(fixture.live.snapshot().reconnectingCompanies, 0)
  assert.equal(
    fixture.connections.every(
      (descriptor) =>
        !Object.hasOwn(descriptor, 'lastEventId') && !Object.hasOwn(descriptor, 'replayFrom')
    ),
    true
  )
  subscription.result.dispose()
})

test('missed pong reconnects and owner dispose cancels pending reconnect', () => {
  const sockets = [fakeSocket('socket-1'), fakeSocket('socket-2')]
  const fixture = createFixture({ sockets })
  const subscription = subscribe(fixture.live, requestPacket('subscription-a'), context())

  fixture.live.heartbeat()
  fixture.live.heartbeat()
  assert.deepEqual(sockets[0].calls, [['ping'], ['close', 'pong-timeout']])
  assert.equal(fixture.scheduler.scheduled.length, 1)
  subscription.result.dispose()
  assert.equal(fixture.scheduler.scheduled[0].cancelled, true)
  assert.equal(fixture.live.snapshot().activeCompanies, 0)
})
