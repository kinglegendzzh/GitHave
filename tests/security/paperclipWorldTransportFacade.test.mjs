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
const { installPaperclipWorldBootstrap } = require('../../src/preload/paperclipWorld.js')
const { loadCapabilityManifest } = require('../../src/main/security/paperclipWorldProtocol.js')

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url))
const manifest = loadCapabilityManifest()
const catalog = JSON.parse(
  readFileSync(`${repositoryRoot}/config/paperclip-transport-operations.json`, 'utf8')
)
const registry = JSON.parse(
  readFileSync(`${repositoryRoot}/config/paperclip-transport-schemas.json`, 'utf8')
)
const sourceLock = JSON.parse(
  readFileSync(`${repositoryRoot}/vendor/paperclip/source-locks/epoch-8.json`, 'utf8')
)
const epoch8SourceLockDigest = canonicalSourceLockDigest(sourceLock)
manifest.bundle.sourceLockDigest = epoch8SourceLockDigest
manifest.operationCatalog.sourceLockDigest = epoch8SourceLockDigest
const NOW = 70_000
const OPERATIONS = Object.freeze({
  byte: 'paperclip.embedded.boardchat.open.v2',
  live: 'paperclip.embedded.live.subscribe.v2',
  plugin: 'paperclip.embedded.plugins.subscribe.v2',
  terminal: 'paperclip.embedded.terminal.open.v2'
})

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

  deliver(packet) {
    this.emit('message', { data: structuredClone(packet) })
  }

  postMessage(packet) {
    this.sent.push(structuredClone(packet))
  }

  start() {}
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

function hasCode(code) {
  return (error) => error?.code === code
}

async function bootstrap() {
  const ipcRenderer = new EventEmitter()
  const exposed = []
  let requestCounter = 0
  const controller = installPaperclipWorldBootstrap({
    contextBridge: {
      exposeInIsolatedWorld(worldId, globalName, api) {
        exposed.push({ api, globalName, worldId })
      }
    },
    ipcRenderer,
    manifest,
    document: null,
    now: () => NOW,
    createRequestId: () => `request-${++requestCounter}`,
    createClickNonce: () => 'unused-click',
    readUserActivation: () => false,
    redeemActivationChallenge: async () => false,
    maxInFlightRequests: 8,
    maxCompletedRequestIds: 8
  })
  const port = new FakePort()
  ipcRenderer.emit(
    manifest.bootstrapChannel,
    { ports: [port] },
    {
      bootstrapInstanceId: 'githave-paperclip-bootstrap',
      protocolVersion: 1,
      worldId: 1001,
      globalName: 'paperclipHost',
      sessionId: 'session-1',
      generation: 1,
      operationAuthority: publicOperationAuthority()
    }
  )
  await controller.ready
  const bootstrapReceipt = port.sent.shift()
  assert.equal(bootstrapReceipt.eventType, 'runtime.bootstrap.receipt.v1')
  assert.equal(bootstrapReceipt.sequence, 1)
  return { api: exposed[0].api, controller, port }
}

test('byte read returns bytes and acknowledges only the consumed frame in the shared sequence', async (t) => {
  const fixture = await bootstrap()
  t.after(() => fixture.controller.dispose('fixture-cleanup'))
  const byte = fixture.api.transport.openByteStream('instance-a', {
    operationId: OPERATIONS.byte,
    input: {
      companyId: 'company-1',
      issueId: 'issue-1',
      prompt: 'Summarize'
    }
  })
  assert.deepEqual(Object.keys(byte).sort(), ['cancel', 'read'])
  const outbound = fixture.port.sent[0]
  const reading = byte.read()
  fixture.port.deliver(streamPacket(1, outbound, 'data', { bytes: 'one' }))
  assert.deepEqual(Array.from(await reading), [111, 110, 101])
  assert.deepEqual(
    fixture.port.sent.map((packet) => [packet.sequence, packet.kind, packet.creditBytes]),
    [
      [2, 'request', undefined],
      [3, 'credit', 3]
    ]
  )

  const ending = byte.read()
  fixture.port.deliver(streamPacket(2, outbound, 'eof', {}))
  assert.equal(await ending, null)
  await fixture.controller.dispose('fixture-complete')
})

test('live and plugin expose correlated close and next readers without a new packet kind', async (t) => {
  const fixture = await bootstrap()
  t.after(() => fixture.controller.dispose('fixture-cleanup'))
  const live = fixture.api.transport.subscribeLive('instance-a', {
    operationId: OPERATIONS.live,
    input: { companyId: 'company-1' }
  })
  const plugin = fixture.api.transport.subscribePlugin('instance-a', {
    operationId: OPERATIONS.plugin,
    input: { pluginId: 'plugin-1', streamId: 'plugin-stream-1' }
  })
  assert.deepEqual(Object.keys(live).sort(), ['close', 'next'])
  assert.deepEqual(Object.keys(plugin).sort(), ['close', 'next'])

  const event = { entityId: 'issue-1', eventId: 'event-1', eventType: 'updated' }
  const next = live.next()
  fixture.port.deliver(streamPacket(1, fixture.port.sent[0], 'data', event))
  assert.deepEqual(await next, event)
  live.close()
  plugin.close()
  assert.deepEqual(
    fixture.port.sent.map((packet) => [packet.sequence, packet.kind]),
    [
      [2, 'request'],
      [3, 'request'],
      [4, 'cancel'],
      [5, 'cancel']
    ]
  )
  await fixture.controller.dispose('fixture-complete')
})

test('terminal writes and reads correlated frames, then rejects use after terminal error', async (t) => {
  const fixture = await bootstrap()
  t.after(() => fixture.controller.dispose('fixture-cleanup'))
  const terminal = fixture.api.transport.openTerminal('instance-a', {
    operationId: OPERATIONS.terminal,
    input: { setupSessionId: 'setup-1' }
  })
  assert.deepEqual(Object.keys(terminal).sort(), ['close', 'read', 'write'])
  await terminal.write(new Uint8Array([105, 110]))
  assert.deepEqual(fixture.port.sent[1], {
    protocolVersion: 1,
    generation: 1,
    sequence: 3,
    kind: 'stream',
    streamId: fixture.port.sent[0].requestId,
    instanceId: 'instance-a',
    frameType: 'data',
    payload: { bytes: 'in' }
  })

  const reading = terminal.read()
  fixture.port.deliver(streamPacket(1, fixture.port.sent[0], 'data', { bytes: 'out' }))
  assert.deepEqual(Array.from(await reading), [111, 117, 116])
  assert.deepEqual(
    fixture.port.sent.map((packet) => [packet.sequence, packet.kind]),
    [
      [2, 'request'],
      [3, 'stream'],
      [4, 'credit']
    ]
  )

  const terminalRead = terminal.read()
  fixture.port.deliver(
    streamPacket(2, fixture.port.sent[0], 'error', {
      code: 'PORT_CLOSED',
      message: 'The port is closed.'
    })
  )
  await assert.rejects(terminalRead, hasCode('PORT_CLOSED'))
  await assert.rejects(terminal.write(new Uint8Array([120])), hasCode('PORT_CLOSED'))
  assert.equal(fixture.port.sent.length, 3)
  await fixture.controller.dispose('fixture-complete')
})
