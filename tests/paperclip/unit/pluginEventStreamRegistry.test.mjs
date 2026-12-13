import assert from 'node:assert/strict'
import crypto from 'node:crypto'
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
  'src/main/paperclip/PluginEventStreamRegistry.js'
)

assert.equal(
  existsSync(implementationPath),
  true,
  'P2-08 RED: PluginEventStreamRegistry.js must implement the adjacent GREEN'
)

const implementationSource = readFileSync(implementationPath, 'utf8')
const { PluginEventStreamRegistry, createSseFrameParser } = await import(
  pathToFileURL(implementationPath).href
)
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
const PLUGIN_OPERATION = 'paperclip.embedded.plugins.subscribe.v2'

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

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function serverPlugin(executionSurface = 'server') {
  const module = {
    moduleId: 'index.mjs',
    sha256: sha256('export const plugin = true\n'),
    size: 27,
    dependencies: []
  }
  const closure = {
    format: 'single-file-esm-v1',
    modules: [module]
  }
  return {
    id: 'plugin-1',
    version: '1.0.0',
    executionSurface,
    sourceLockEntry: 'plugin-1@1.0.0',
    platform: 'darwin',
    arch: 'arm64',
    license: 'MIT',
    provenance: 'fixture-only-immutable-source',
    closure: {
      ...closure,
      digest: sha256(`${JSON.stringify(closure)}\n`)
    }
  }
}

function pluginAuthority(plugins) {
  return {
    sourceLock: structuredClone(plugins),
    runtimeLock: structuredClone(plugins),
    runtimeManifest: structuredClone(plugins)
  }
}

function requestPacket(requestId, pluginId = 'plugin-1', streamId = 'stream-1') {
  return {
    protocolVersion: 1,
    generation: 7,
    sequence: 1,
    kind: 'request',
    requestId,
    instanceId: 'instance-a',
    method: 'transport.subscribePlugin',
    payload: {
      operationId: PLUGIN_OPERATION,
      input: { pluginId, streamId }
    },
    deadlineMs: 41_000
  }
}

function context() {
  return {
    generation: 7,
    instanceId: 'instance-a',
    sessionId: 'session-7'
  }
}

function fakeScheduler() {
  let nextId = 0
  const tasks = []
  return {
    cancel(id) {
      const task = tasks.find((candidate) => candidate.id === id)
      if (task) task.cancelled = true
    },
    schedule(callback, delayMs) {
      const task = { id: ++nextId, callback, delayMs, cancelled: false, ran: false }
      tasks.push(task)
      return task.id
    },
    async runNext() {
      const task = tasks.find((candidate) => !candidate.cancelled && !candidate.ran)
      assert.ok(task)
      task.ran = true
      await task.callback()
      return task
    },
    tasks
  }
}

function fakeEventSource() {
  let handlers
  const calls = []
  return {
    calls,
    handle: {
      close(reason) {
        calls.push(['close', reason])
      },
      setHandlers(value) {
        assert.equal(handlers, undefined)
        handlers = value
      }
    },
    bytes(value) {
      handlers.onBytes(value)
    },
    close(reason = 'connection-lost') {
      handlers.onClose(reason)
    },
    open() {
      handlers.onOpen()
    }
  }
}

function createFixture({ plugins = [serverPlugin()], sources } = {}) {
  const eventSources = sources ?? [fakeEventSource()]
  const connections = []
  const scheduler = fakeScheduler()
  const streams = new PluginEventStreamRegistry({
    manifest,
    operationAuthority: operationAuthority(),
    pluginAuthority: pluginAuthority(plugins),
    connectEventSource(descriptor) {
      connections.push(descriptor)
      const source = eventSources[connections.length - 1]
      assert.ok(source)
      return source.handle
    },
    scheduleReconnect: scheduler.schedule,
    cancelReconnect: scheduler.cancel,
    defaultRetryMs: 100,
    maxRetryMs: 1_000,
    maxSubscriptions: 4
  })
  return { connections, eventSources, scheduler, streams }
}

test('parses EventSource frames, multiline data, id, retry, and half-frame disconnect', () => {
  const parser = createSseFrameParser({ maxFrameBytes: 4096, defaultRetryMs: 100 })
  assert.deepEqual(
    parser.push(': heartbeat\r\nid: event-1\r\nretry: 250\r\ndata: {"entityId":"issue-1",'),
    []
  )
  assert.deepEqual(parser.push('\r\ndata: "eventId":"event-1","eventType":"updated"}\r\n\r\n'), [
    {
      data: '{"entityId":"issue-1",\n"eventId":"event-1","eventType":"updated"}',
      id: 'event-1',
      retryMs: 250
    }
  ])
  assert.deepEqual(parser.snapshot(), {
    bufferedBytes: 0,
    lastEventId: 'event-1',
    retryMs: 250
  })
  assert.deepEqual(parser.push('id: event-2\ndata: {"entityId":"partial"'), [])
  assert.deepEqual(parser.disconnect(), {
    kind: 'reconcile_required',
    lastEventId: 'event-1',
    reason: 'partial_sse_frame'
  })
})

test('default-denies empty, unknown, UI, or mismatched executable plugin authority', () => {
  let connects = 0
  const scheduler = fakeScheduler()
  const empty = new PluginEventStreamRegistry({
    manifest,
    operationAuthority: operationAuthority(),
    pluginAuthority: pluginAuthority([]),
    connectEventSource() {
      connects += 1
    },
    scheduleReconnect: scheduler.schedule,
    cancelReconnect: scheduler.cancel,
    defaultRetryMs: 100,
    maxRetryMs: 1_000,
    maxSubscriptions: 4
  })
  assert.throws(
    () =>
      empty.subscribe(requestPacket('subscription-1'), context(), {
        sendControl() {},
        sendEvent() {}
      }),
    (error) => error?.code === 'UNKNOWN_METHOD'
  )
  assert.equal(connects, 0)

  assert.throws(
    () =>
      new PluginEventStreamRegistry({
        manifest,
        operationAuthority: operationAuthority(),
        pluginAuthority: pluginAuthority([serverPlugin('ui')]),
        connectEventSource() {},
        scheduleReconnect: scheduler.schedule,
        cancelReconnect: scheduler.cancel,
        defaultRetryMs: 100,
        maxRetryMs: 1_000,
        maxSubscriptions: 4
      }),
    (error) => error?.code === 'BUNDLE_INTEGRITY_FAILED'
  )

  const mismatched = pluginAuthority([serverPlugin()])
  mismatched.runtimeManifest = []
  assert.throws(
    () =>
      new PluginEventStreamRegistry({
        manifest,
        operationAuthority: operationAuthority(),
        pluginAuthority: mismatched,
        connectEventSource() {},
        scheduleReconnect() {},
        cancelReconnect() {},
        defaultRetryMs: 100,
        maxRetryMs: 1_000,
        maxSubscriptions: 4
      }),
    (error) => error?.code === 'BUNDLE_INTEGRITY_FAILED'
  )
})

test('reconnects with Last-Event-ID, emits reconciliation, and never executes event data', async () => {
  const sources = [fakeEventSource(), fakeEventSource()]
  const fixture = createFixture({ sources })
  const events = []
  const controls = []
  const subscription = fixture.streams.subscribe(requestPacket('subscription-1'), context(), {
    sendControl(control) {
      controls.push(control)
    },
    sendEvent(event) {
      events.push(event)
    }
  })
  assert.deepEqual(subscription.response, { accepted: true })
  assert.deepEqual(fixture.connections[0], {
    operationId: PLUGIN_OPERATION,
    pluginId: 'plugin-1',
    streamId: 'stream-1',
    method: 'GET',
    path: '/plugins/plugin-1/bridge/stream/stream-1',
    lastEventId: null
  })
  sources[0].open()
  sources[0].bytes(
    'id: event-1\nretry: 25\ndata: {"entityId":"issue-1","eventId":"event-1","eventType":"created"}\n\n'
  )
  assert.equal(events.length, 1)
  assert.equal(events[0].eventType, PLUGIN_OPERATION)
  assert.equal(events[0].payload.eventId, 'event-1')

  sources[0].bytes('data: {"entityId":"half"')
  sources[0].close()
  assert.deepEqual(controls, [
    {
      kind: 'reconcile_required',
      pluginId: 'plugin-1',
      streamId: 'stream-1',
      reason: 'partial_sse_frame'
    }
  ])
  assert.equal(fixture.scheduler.tasks[0].delayMs, 25)
  await fixture.scheduler.runNext()
  assert.equal(fixture.connections[1].lastEventId, 'event-1')

  sources[1].open()
  sources[1].bytes(
    'id: event-2\ndata: {"entityId":"issue-2","eventId":"event-2","eventType":"updated"}\n\n'
  )
  assert.equal(events.at(-1).payload.eventId, 'event-2')
  assert.deepEqual(fixture.streams.snapshot(), {
    schemaVersion: 1,
    activeSubscriptions: 1,
    reconnectingSubscriptions: 0
  })
  assert.doesNotMatch(implementationSource, /\b(?:eval|Function)\s*\(|\bimport\s*\(/)
  assert.doesNotMatch(JSON.stringify(events), /<script|javascript:/i)

  subscription.dispose()
  assert.deepEqual(sources[1].calls, [['close', 'owner-dispose']])
  assert.equal(fixture.streams.snapshot().activeSubscriptions, 0)
})
