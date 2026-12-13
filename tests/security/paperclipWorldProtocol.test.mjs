import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { MessageChannel } from 'node:worker_threads'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  canonicalCatalogDigest,
  canonicalRegistryDigest
} from '../../scripts/paperclip/verify-operation-catalog.mjs'
import { canonicalSourceLockDigest } from '../../scripts/paperclip/verify-source-lock.mjs'

const require = createRequire(import.meta.url)
const {
  PROTOCOL_ERROR_CODES,
  ProtocolError,
  acceptSequence,
  allocateSequence,
  decodePortPacket,
  encodePortPacket,
  encodeSafeError,
  loadCapabilityManifest,
  utf8ByteLength
} = require('../../src/main/security/paperclipWorldProtocol.js')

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
const protocolSource = readFileSync(
  `${REPOSITORY_ROOT}/src/main/security/paperclipWorldProtocol.js`,
  'utf8'
)
const NOW = 10_000
const GENERATION = 7
const INSTANCE_ID = 'instance-a'
const COMPANIES_OPERATION_ID = 'paperclip.embedded.companies.list.v2'
const BOARD_CHAT_OPERATION_ID = 'paperclip.embedded.boardchat.open.v2'
const LIVE_OPERATION_ID = 'paperclip.embedded.live.subscribe.v2'

function operationAuthority(overrides = {}) {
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
    },
    ...overrides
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

function requestPacket(overrides = {}) {
  return {
    protocolVersion: 1,
    generation: GENERATION,
    sequence: 1,
    kind: 'request',
    requestId: 'request-1',
    instanceId: INSTANCE_ID,
    method: 'transport.request',
    payload: {
      operationId: COMPANIES_OPERATION_ID,
      input: {}
    },
    deadlineMs: NOW + 500,
    ...overrides
  }
}

function boardChatRequestPacket(overrides = {}) {
  return requestPacket({
    requestId: 'stream-1',
    method: 'transport.openByteStream',
    payload: {
      operationId: BOARD_CHAT_OPERATION_ID,
      input: {
        companyId: 'company-1',
        issueId: 'issue-1',
        prompt: 'Summarize the issue'
      }
    },
    ...overrides
  })
}

function responsePacket(overrides = {}) {
  return {
    protocolVersion: 1,
    generation: GENERATION,
    sequence: 1,
    kind: 'response',
    requestId: 'request-1',
    instanceId: INSTANCE_ID,
    status: 'ok',
    payload: [{ id: 'company-1', issuePrefix: 'GH', name: 'Company 1', status: 'active' }],
    ...overrides
  }
}

function eventPacket(overrides = {}) {
  return {
    protocolVersion: 1,
    generation: GENERATION,
    sequence: 1,
    kind: 'event',
    eventId: 'event-1',
    instanceId: INSTANCE_ID,
    eventType: LIVE_OPERATION_ID,
    payload: {
      entityId: 'issue-1',
      eventId: 'change-1',
      eventType: 'updated'
    },
    ...overrides
  }
}

function lifecycleEventPacket(eventType, payload, overrides = {}) {
  return eventPacket({
    eventId: `${eventType}-event`,
    eventType,
    payload,
    ...overrides
  })
}

function lifecycleLocation(revision = 1, overrides = {}) {
  return {
    entityIds: {
      companyId: 'company-1',
      projectId: 'project-1',
      issueId: 'issue-1',
      runId: 'run-1',
      skillId: 'skill-1'
    },
    revision,
    view: 'tasks',
    ...overrides
  }
}

function lifecyclePackets() {
  return [
    {
      direction: 'main-to-world',
      packet: lifecycleEventPacket('lifecycle.mount.command.v1', {
        initialLocation: lifecycleLocation(1),
        portalId: 'portal-1',
        revision: 1,
        rootId: 'root-1',
        theme: 'system'
      })
    },
    {
      direction: 'main-to-world',
      packet: lifecycleEventPacket('lifecycle.navigate.command.v1', {
        location: lifecycleLocation(2, { view: 'agents' }),
        revision: 2
      })
    },
    {
      direction: 'main-to-world',
      packet: lifecycleEventPacket('lifecycle.theme.command.v1', {
        revision: 3,
        theme: 'dark'
      })
    },
    {
      direction: 'main-to-world',
      packet: lifecycleEventPacket('lifecycle.dispose.command.v1', {
        revision: 4
      })
    },
    {
      direction: 'world-to-main',
      packet: lifecycleEventPacket('lifecycle.receipt.v1', {
        action: 'mount',
        code: 'OK',
        commandEventId: 'lifecycle.mount.command.v1-event',
        revision: 1,
        status: 'ok'
      })
    }
  ]
}

function streamPacket(overrides = {}) {
  return {
    protocolVersion: 1,
    generation: GENERATION,
    sequence: 1,
    kind: 'stream',
    streamId: 'stream-1',
    instanceId: INSTANCE_ID,
    frameType: 'data',
    payload: { bytes: 'cGluZw==' },
    ...overrides
  }
}

function cancelPacket(overrides = {}) {
  return {
    protocolVersion: 1,
    generation: GENERATION,
    sequence: 1,
    kind: 'cancel',
    requestId: 'request-1',
    instanceId: INSTANCE_ID,
    reasonCode: 'caller_cancelled',
    ...overrides
  }
}

function creditPacket(overrides = {}) {
  return {
    protocolVersion: 1,
    generation: GENERATION,
    sequence: 1,
    kind: 'credit',
    streamId: 'stream-1',
    instanceId: INSTANCE_ID,
    creditBytes: 1024,
    ...overrides
  }
}

function decoderContext(overrides = {}) {
  const request = requestPacket()
  const boardChatRequest = boardChatRequestPacket()
  return {
    manifest,
    operationAuthority: operationAuthority(),
    expectedProtocolVersion: 1,
    expectedGeneration: GENERATION,
    expectedInstanceIds: new Set([INSTANCE_ID]),
    sequenceState: { expectedSequence: 1 },
    pendingRequestIds: new Set(),
    pendingRequestContracts: new Map([
      [request.requestId, { method: request.method, payload: request.payload }],
      [boardChatRequest.requestId, {
        method: boardChatRequest.method,
        payload: boardChatRequest.payload
      }]
    ]),
    completedRequestIds: new Set(),
    now: () => NOW,
    maxPacketBytes: 1024 * 1024,
    ...overrides
  }
}

function expectProtocolError(fn, code, teardown = false) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ProtocolError)
    assert.equal(error.code, code)
    assert.equal(error.teardown, teardown)
    return true
  })
}

test('exports the complete stable protocol error-code set', () => {
  assert.deepEqual(PROTOCOL_ERROR_CODES, [
    'PROTOCOL_MISMATCH',
    'INVALID_MESSAGE',
    'UNKNOWN_METHOD',
    'INVALID_PAYLOAD',
    'PAYLOAD_TOO_LARGE',
    'DEADLINE_EXCEEDED',
    'OWNER_MISMATCH',
    'INSTANCE_MISMATCH',
    'STALE_GENERATION',
    'SEQUENCE_MISMATCH',
    'SEQUENCE_EXHAUSTED',
    'USER_ACTIVATION_REQUIRED',
    'PORT_CLOSED',
    'BUNDLE_INTEGRITY_FAILED'
  ])
})

test('keeps canonical authority hashing compatible with sandboxed preload', () => {
  assert.doesNotMatch(protocolSource, /require\(['"](?:node:)?crypto['"]\)|createHash\s*\(/)
  const full = operationAuthority()
  const projected = publicOperationAuthority()
  assert.equal(full.runtimeManifest.operationCatalog.canonicalSha256, canonicalCatalogDigest(catalog))
  assert.equal(projected.registry.canonicalSha256, canonicalRegistryDigest(registry))
})

test('accepts one registry-compiled payload for each locked transport method', () => {
  const cases = [
    {
      method: 'transport.request',
      operationId: COMPANIES_OPERATION_ID,
      input: {}
    },
    {
      method: 'transport.openByteStream',
      operationId: BOARD_CHAT_OPERATION_ID,
      input: {
        companyId: 'company-1',
        issueId: 'issue-1',
        prompt: 'Summarize the issue'
      }
    },
    {
      method: 'transport.subscribeLive',
      operationId: LIVE_OPERATION_ID,
      input: { companyId: 'company-1' }
    },
    {
      method: 'transport.subscribePlugin',
      operationId: 'paperclip.embedded.plugins.subscribe.v2',
      input: { pluginId: 'plugin-1', streamId: 'plugin-stream-1' }
    },
    {
      method: 'transport.openTerminal',
      operationId: 'paperclip.embedded.terminal.open.v2',
      input: { setupSessionId: 'setup-1' }
    }
  ]

  cases.forEach((entry, index) => {
    const packet = requestPacket({
      requestId: `transport-${index + 1}`,
      method: entry.method,
      payload: { operationId: entry.operationId, input: entry.input }
    })
    assert.deepEqual(decodePortPacket(packet, decoderContext()), packet)
  })
})

test('accepts the same real packets through a closed public authority projection', () => {
  const authority = publicOperationAuthority()
  assert.doesNotMatch(
    JSON.stringify(authority.catalog),
    /mainTarget|actorScopes|sideEffect|sourceAnchorId|path|url|auth/i
  )

  const request = requestPacket()
  assert.deepEqual(
    decodePortPacket(request, decoderContext({ operationAuthority: authority })),
    request
  )
  const response = responsePacket()
  assert.deepEqual(
    decodePortPacket(response, decoderContext({
      operationAuthority: authority,
      pendingRequestIds: new Set(['request-1'])
    })),
    response
  )
  const event = eventPacket()
  assert.deepEqual(
    decodePortPacket(event, decoderContext({ operationAuthority: authority })),
    event
  )
  const stream = streamPacket()
  assert.deepEqual(
    decodePortPacket(stream, decoderContext({ operationAuthority: authority })),
    stream
  )
})

test('rejects public authority field, operation, schema, and digest drift', () => {
  for (const field of [
    'mainTarget',
    'actorScopes',
    'sideEffect',
    'sourceAnchorId',
    'path',
    'url',
    'auth'
  ]) {
    const authority = publicOperationAuthority()
    authority.catalog.operations[0][field] = 'forbidden'
    expectProtocolError(
      () => decodePortPacket(requestPacket(), decoderContext({ operationAuthority: authority })),
      'BUNDLE_INTEGRITY_FAILED'
    )
  }

  const operationDrift = publicOperationAuthority()
  operationDrift.catalog.operations[0].operationId = 'paperclip.embedded.unlocked.v2'
  expectProtocolError(
    () => decodePortPacket(requestPacket(), decoderContext({ operationAuthority: operationDrift })),
    'BUNDLE_INTEGRITY_FAILED'
  )

  const schemaDrift = publicOperationAuthority()
  schemaDrift.registry.document.definitions[
    'paperclip.embedded.companies.list.v2.request.v2'
  ].properties.unlocked = { type: 'boolean' }
  expectProtocolError(
    () => decodePortPacket(requestPacket(), decoderContext({ operationAuthority: schemaDrift })),
    'BUNDLE_INTEGRITY_FAILED'
  )

  const digestDrift = publicOperationAuthority()
  digestDrift.catalog.canonicalSha256 = '0'.repeat(64)
  expectProtocolError(
    () => decodePortPacket(requestPacket(), decoderContext({ operationAuthority: digestDrift })),
    'BUNDLE_INTEGRITY_FAILED'
  )
})

test('round-trips exact request, response, event, stream, cancel, and credit variants', () => {
  const preloadToMain = decoderContext({
    sequenceState: { expectedSequence: 1 }
  })
  const mainToPreload = decoderContext({
    sequenceState: { expectedSequence: 1 },
    pendingRequestIds: new Set(['request-1'])
  })

  const outbound = [
    requestPacket({ sequence: 1 }),
    eventPacket({ sequence: 2 }),
    streamPacket({ sequence: 3 }),
    cancelPacket({ sequence: 4 }),
    creditPacket({ sequence: 5 })
  ]

  for (const packet of outbound) {
    const encoded = encodePortPacket(packet, {
      manifest,
      now: () => NOW,
      operationAuthority: operationAuthority(),
      pendingRequestContracts: preloadToMain.pendingRequestContracts
    })
    assert.notEqual(encoded, packet)
    assert.deepEqual(decodePortPacket(encoded, preloadToMain), packet)
  }

  const inbound = [
    responsePacket({ sequence: 1 }),
    eventPacket({ sequence: 2, eventId: 'event-2' })
  ]
  for (const packet of inbound) {
    const encodeOptions = packet.kind === 'response'
      ? {
          manifest,
          now: () => NOW,
          operationAuthority: operationAuthority(),
          responseRequest: {
            method: 'transport.request',
            payload: requestPacket().payload
          }
        }
      : { manifest, now: () => NOW, operationAuthority: operationAuthority() }
    assert.deepEqual(
      decodePortPacket(encodePortPacket(packet, encodeOptions), mainToPreload),
      packet
    )
  }

  assert.equal(preloadToMain.sequenceState.expectedSequence, 6)
  assert.equal(mainToPreload.sequenceState.expectedSequence, 3)
})

test('binds lifecycle events to trusted local direction, closed payloads, and one sequence', () => {
  const [, , themeCase, , receiptCase] = lifecyclePackets()

  expectProtocolError(
    () => encodePortPacket(themeCase.packet, {
      direction: 'world-to-main',
      manifest,
      now: () => NOW,
      operationAuthority: operationAuthority()
    }),
    'INVALID_MESSAGE'
  )
  expectProtocolError(
    () => decodePortPacket(
      receiptCase.packet,
      decoderContext({ direction: 'main-to-world' })
    ),
    'INVALID_MESSAGE'
  )

  for (const { direction, packet } of lifecyclePackets()) {
    const encoded = encodePortPacket(packet, {
      direction,
      manifest,
      now: () => NOW,
      operationAuthority: operationAuthority()
    })
    assert.equal(Object.hasOwn(encoded, 'direction'), false)
    assert.deepEqual(
      decodePortPacket(encoded, decoderContext({ direction })),
      packet
    )
  }

  const invalidCases = [
    {
      code: 'INVALID_PAYLOAD',
      direction: 'world-to-main',
      packet: lifecycleEventPacket('lifecycle.receipt.v1', {
        ...receiptCase.packet.payload,
        action: 'execute'
      })
    },
    {
      code: 'INVALID_PAYLOAD',
      direction: 'world-to-main',
      packet: lifecycleEventPacket('lifecycle.receipt.v1', {
        ...receiptCase.packet.payload,
        code: 'ARBITRARY'
      })
    },
    {
      code: 'INVALID_PAYLOAD',
      direction: 'main-to-world',
      packet: lifecycleEventPacket('lifecycle.theme.command.v1', {
        revision: -1,
        theme: 'dark'
      })
    },
    {
      code: 'INVALID_PAYLOAD',
      direction: 'main-to-world',
      packet: lifecycleEventPacket('lifecycle.dispose.command.v1', {
        revision: 4,
        unknown: true
      })
    },
    {
      code: 'INSTANCE_MISMATCH',
      direction: 'main-to-world',
      packet: lifecycleEventPacket(
        'lifecycle.theme.command.v1',
        { revision: 3, theme: 'dark' },
        { instanceId: 'instance-b' }
      )
    },
    {
      code: 'PAYLOAD_TOO_LARGE',
      direction: 'main-to-world',
      packet: lifecycleEventPacket('lifecycle.navigate.command.v1', {
        location: lifecycleLocation(5, {
          entityIds: {
            companyId: '界'.repeat(128),
            projectId: '界'.repeat(128),
            issueId: '界'.repeat(128),
            runId: '界'.repeat(128),
            skillId: '界'.repeat(128)
          }
        }),
        revision: 5
      })
    }
  ]
  for (const { code, direction, packet } of invalidCases) {
    expectProtocolError(
      () => decodePortPacket(packet, decoderContext({ direction })),
      code
    )
  }

  const sharedDirection = decoderContext({
    direction: 'main-to-world',
    sequenceState: { expectedSequence: 1 }
  })
  decodePortPacket(themeCase.packet, sharedDirection)
  decodePortPacket(
    streamPacket({ sequence: 2, frameType: 'eof', payload: {} }),
    sharedDirection
  )
  assert.equal(sharedDirection.sequenceState.expectedSequence, 3)
})

test('keeps one exact-next sequence space per injected direction state', () => {
  const directionA = { expectedSequence: 1 }
  const directionB = { expectedSequence: 1 }

  assert.equal(acceptSequence(directionA, 1), 1)
  assert.equal(acceptSequence(directionA, 2), 2)
  assert.equal(acceptSequence(directionB, 1), 1)
  assert.equal(directionA.expectedSequence, 3)
  assert.equal(directionB.expectedSequence, 2)

  for (const sequence of [0, 2, -1, 1.5, Number.NaN]) {
    expectProtocolError(
      () => acceptSequence({ expectedSequence: 1 }, sequence),
      'SEQUENCE_MISMATCH',
      true
    )
  }

  expectProtocolError(
    () => acceptSequence({ expectedSequence: Number.MAX_SAFE_INTEGER }, Number.MAX_SAFE_INTEGER),
    'SEQUENCE_EXHAUSTED',
    true
  )
  expectProtocolError(
    () => acceptSequence({ expectedSequence: 1 }, Number.MAX_SAFE_INTEGER + 1),
    'SEQUENCE_EXHAUSTED',
    true
  )

  const outbound = { nextSequence: 1 }
  assert.equal(allocateSequence(outbound), 1)
  assert.equal(allocateSequence(outbound), 2)
  assert.equal(outbound.nextSequence, 3)
  expectProtocolError(
    () => allocateSequence({ nextSequence: Number.MAX_SAFE_INTEGER }),
    'SEQUENCE_EXHAUSTED',
    true
  )
})

test('rejects replay, gap, and out-of-order packets without request-id bypass', () => {
  const context = decoderContext()
  decodePortPacket(requestPacket({ sequence: 1 }), context)

  expectProtocolError(
    () => decodePortPacket(eventPacket({ sequence: 1, eventId: 'different-id' }), context),
    'SEQUENCE_MISMATCH',
    true
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket({ sequence: 3, requestId: 'request-2' }), context),
    'SEQUENCE_MISMATCH',
    true
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket({ sequence: 0, requestId: 'request-3' }), decoderContext()),
    'SEQUENCE_MISMATCH',
    true
  )
})

test('rejects a second envelope, public ordering fields, and non-exact variant keys', () => {
  const additions = [
    { PortEnvelope: requestPacket() },
    { envelope: requestPacket() },
    { operationId: COMPANIES_OPERATION_ID },
    { routeId: COMPANIES_OPERATION_ID },
    { ownerId: 'owner-a' },
    { direction: 'preload-to-main' },
    { unknown: true }
  ]

  for (const extra of additions) {
    expectProtocolError(
      () => decodePortPacket(requestPacket(extra), decoderContext()),
      'INVALID_MESSAGE'
    )
  }

  const missingSequence = requestPacket()
  delete missingSequence.sequence
  expectProtocolError(
    () => decodePortPacket(missingSequence, decoderContext()),
    'INVALID_MESSAGE'
  )

  const polluted = requestPacket({
    payload: JSON.parse(`{"operationId":"${COMPANIES_OPERATION_ID}","input":{"__proto__":{"polluted":true}}}`)
  })
  expectProtocolError(() => decodePortPacket(polluted, decoderContext()), 'INVALID_MESSAGE')
  assert.equal({}.polluted, undefined)
})

test('returns stable codes for identity, method, deadline, size, and correlation failures', () => {
  expectProtocolError(
    () => decodePortPacket(requestPacket({ protocolVersion: 2 }), decoderContext()),
    'PROTOCOL_MISMATCH',
    true
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket({ generation: GENERATION - 1 }), decoderContext()),
    'STALE_GENERATION',
    true
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket({ instanceId: 'instance-b' }), decoderContext()),
    'INSTANCE_MISMATCH'
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket({ method: 'transport.unknown' }), decoderContext()),
    'UNKNOWN_METHOD'
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket({
      payload: {
        operationId: 'paperclip.embedded.unknown.v2',
        input: {}
      }
    }), decoderContext()),
    'UNKNOWN_METHOD'
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket({ deadlineMs: NOW }), decoderContext()),
    'DEADLINE_EXCEEDED'
  )
  expectProtocolError(
    () =>
      decodePortPacket(
        requestPacket({
          method: 'transport.openByteStream',
          payload: {
            operationId: BOARD_CHAT_OPERATION_ID,
            input: {
              companyId: 'company-1',
              issueId: 'issue-1',
              prompt: 'x'.repeat(1048577)
            }
          }
        }),
        decoderContext()
      ),
    'INVALID_PAYLOAD'
  )
  expectProtocolError(
    () =>
      decodePortPacket(
        requestPacket(),
        decoderContext({ maxPacketBytes: 64 })
      ),
    'PAYLOAD_TOO_LARGE'
  )
  expectProtocolError(
    () =>
      decodePortPacket(
        requestPacket({ requestId: 'duplicate' }),
        decoderContext({ pendingRequestIds: new Set(['duplicate']) })
      ),
    'INVALID_MESSAGE'
  )
  expectProtocolError(
    () =>
      decodePortPacket(
        requestPacket({ requestId: 'complete' }),
        decoderContext({ pendingRequestIds: new Set(), completedRequestIds: new Set(['complete']) })
      ),
    'INVALID_MESSAGE'
  )
  expectProtocolError(
    () =>
      decodePortPacket(
        responsePacket({ requestId: 'unknown' }),
        decoderContext({ pendingRequestIds: new Set() })
      ),
    'INVALID_MESSAGE'
  )
})

test('rejects disabled operations and catalog or registry digest drift before payload dispatch', () => {
  const disabledManifest = structuredClone(manifest)
  disabledManifest.operations = disabledManifest.operations.filter(
    (operationId) => operationId !== COMPANIES_OPERATION_ID
  )
  expectProtocolError(
    () => decodePortPacket(requestPacket(), decoderContext({ manifest: disabledManifest })),
    'UNKNOWN_METHOD'
  )

  const catalogTamper = operationAuthority()
  catalogTamper.catalog = structuredClone(catalogTamper.catalog)
  catalogTamper.catalog.operations[0].timeoutMs += 1
  expectProtocolError(
    () => decodePortPacket(requestPacket(), decoderContext({ operationAuthority: catalogTamper })),
    'BUNDLE_INTEGRITY_FAILED'
  )

  const registryTamper = operationAuthority()
  registryTamper.registry = structuredClone(registryTamper.registry)
  registryTamper.registry.definitions[
    'paperclip.embedded.companies.list.v2.request.v2'
  ].properties.unlocked = { type: 'boolean' }
  expectProtocolError(
    () => decodePortPacket(requestPacket(), decoderContext({ operationAuthority: registryTamper })),
    'BUNDLE_INTEGRITY_FAILED'
  )
})

test('requires closed response, event, and stream payload contracts with a production packet cap', () => {
  expectProtocolError(
    () => decodePortPacket(eventPacket({ eventType: 'totally.unknown' }), decoderContext()),
    'UNKNOWN_METHOD'
  )
  expectProtocolError(
    () => decodePortPacket(eventPacket({ payload: { value: 1, filesystemLocation: '/tmp/private' } }), decoderContext()),
    'INVALID_PAYLOAD'
  )
  expectProtocolError(
    () => decodePortPacket(streamPacket({ payload: { bytesBase64: 'cGluZw==' } }), decoderContext()),
    'INVALID_PAYLOAD'
  )
  expectProtocolError(
    () => decodePortPacket(
      responsePacket({
        payload: [{
          id: 'company-1',
          issuePrefix: 'GH',
          name: 'Company 1',
          status: 'active',
          extra: true
        }]
      }),
      decoderContext({ pendingRequestIds: new Set(['request-1']) })
    ),
    'INVALID_PAYLOAD'
  )
  expectProtocolError(
    () => decodePortPacket(
      responsePacket(),
      decoderContext({
        pendingRequestIds: new Set(['request-1']),
        pendingRequestContracts: new Map()
      })
    ),
    'INVALID_MESSAGE'
  )

  const smallManifest = structuredClone(manifest)
  smallManifest.maxPacketBytes = 64
  expectProtocolError(
    () => decodePortPacket(eventPacket(), decoderContext({ manifest: smallManifest })),
    'PAYLOAD_TOO_LARGE'
  )

  const errorResponse = responsePacket({
    status: 'error',
    payload: {
      code: 'DEADLINE_EXCEEDED',
      message: 'attacker-controlled diagnostic'
    }
  })
  expectProtocolError(
    () => decodePortPacket(
      errorResponse,
      decoderContext({ pendingRequestIds: new Set(['request-1']) })
    ),
    'INVALID_PAYLOAD'
  )
})

test('rejects forbidden authority-shaped payload fields at any depth', () => {
  const forbidden = [
    'path',
    'absolutePath',
    'cwd',
    'shell',
    'command',
    'url',
    'env',
    'token',
    'headers',
    'routeId'
  ]

  for (const key of forbidden) {
    const packet = eventPacket({
      payload: { safe: { nested: { [key]: 'forbidden' } } }
    })
    expectProtocolError(() => decodePortPacket(packet, decoderContext()), 'INVALID_MESSAGE')
  }
})

test('rejects functions, symbols, buffers, MessagePorts, and class instances', () => {
  class CustomValue {
    constructor() {
      this.value = 'custom'
    }
  }

  const { port1, port2 } = new MessageChannel()
  const unsafeValues = [() => {}, Symbol('unsafe'), Buffer.from('unsafe'), port1, new CustomValue()]

  try {
    for (const value of unsafeValues) {
      expectProtocolError(
        () => decodePortPacket(eventPacket({ payload: { value } }), decoderContext()),
        'INVALID_MESSAGE'
      )
    }

    const symbolKeyPacket = eventPacket({ payload: { safe: true } })
    symbolKeyPacket.payload[Symbol('hidden')] = 'unsafe'
    expectProtocolError(
      () => decodePortPacket(symbolKeyPacket, decoderContext()),
      'INVALID_MESSAGE'
    )
  } finally {
    port1.close()
    port2.close()
  }
})

test('encodes redacted stable errors and measures UTF-8 bytes', () => {
  const sourceError = new Error('secret token at /Users/example/private-file')
  sourceError.stack = 'STACK /Users/example/private-file secret-token'
  sourceError.payload = { token: 'secret-token' }
  sourceError.port = { private: true }

  const encoded = encodeSafeError(sourceError, 'INVALID_MESSAGE')
  assert.deepEqual(encoded, {
    code: 'INVALID_MESSAGE',
    message: 'The message is invalid.'
  })
  assert.doesNotMatch(JSON.stringify(encoded), /secret|token|Users|private|stack|port/i)
  assert.equal(utf8ByteLength('hello'), 5)
  assert.equal(utf8ByteLength('你好'), 6)
})
