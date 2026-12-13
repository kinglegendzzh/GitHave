import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { canonicalSourceLockDigest } from '../../scripts/paperclip/verify-source-lock.mjs'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const MANIFEST_PATH = path.join(REPO_ROOT, 'config/paperclip-world-capabilities.json')
const CATALOG_PATH = path.join(REPO_ROOT, 'config/paperclip-transport-operations.json')
const REGISTRY_PATH = path.join(REPO_ROOT, 'config/paperclip-transport-schemas.json')
const SOURCE_LOCK_PATH = path.join(REPO_ROOT, 'vendor/paperclip/source-locks/epoch-30.json')
const RUNTIME_MANIFEST_PATH = path.join(
  REPO_ROOT,
  `.paperclip-dist/darwin-${process.arch}/runtime/runtime-manifest.json`
)
const EXPECTED_TOP_LEVEL_KEYS = [
  'bootstrapChannel',
  'bundle',
  'dynamicScript',
  'globalName',
  'localSubscriptions',
  'maxPacketBytes',
  'methods',
  'operationCatalog',
  'operationSchemaRegistry',
  'operations',
  'packetContracts',
  'protocolVersion',
  'schemaVersion',
  'schemas',
  'unknownUiPlugins',
  'worldId'
]

const EXPECTED_METHODS = [
  'host.notify',
  'host.openFile',
  'host.openOrFocusTab',
  'host.openReview',
  'host.openTerminal',
  'host.setTabState',
  'lifecycle.dispose',
  'lifecycle.mountReady',
  'runtime.ensureReady',
  'runtime.status',
  'transport.openByteStream',
  'transport.openTerminal',
  'transport.request',
  'transport.subscribeLive',
  'transport.subscribePlugin'
]

const EXPECTED_METHOD_KEYS = [
  'direction',
  'maxPayloadBytes',
  'maxResponseBytes',
  'method',
  'payloadSchemaId',
  'responseSchemaId',
  'timeoutMs',
  'userActivation'
]

const opaqueIdSchema = () => ({ type: 'string', maxLength: 128 })
const revisionSchema = () => ({
  type: 'integer',
  minimum: 0,
  maximum: Number.MAX_SAFE_INTEGER
})
const enumStringSchema = (values, maxLength) => ({
  type: 'string',
  maxLength,
  enum: values
})
const closedObjectSchema = (required, properties) => ({
  type: 'object',
  additionalProperties: false,
  required,
  properties
})

const EXPECTED_LIFECYCLE_SCHEMAS = {
  'runtime.bootstrap.receipt.v1': closedObjectSchema(
    ['status'],
    { status: enumStringSchema(['ready'], 8) }
  ),
  'lifecycle.location.v1': closedObjectSchema(
    ['entityIds', 'revision', 'view'],
    {
      entityIds: closedObjectSchema([], {
        companyId: opaqueIdSchema(),
        projectId: opaqueIdSchema(),
        issueId: opaqueIdSchema(),
        runId: opaqueIdSchema(),
        skillId: opaqueIdSchema()
      }),
      revision: revisionSchema(),
      view: enumStringSchema(
        ['tasks', 'agents', 'skills', 'approvals', 'costs', 'activity', 'project', 'settings'],
        32
      )
    }
  ),
  'lifecycle.mount.command.v1': closedObjectSchema(
    ['initialLocation', 'portalId', 'revision', 'rootId', 'theme'],
    {
      initialLocation: { $ref: 'lifecycle.location.v1' },
      portalId: opaqueIdSchema(),
      revision: revisionSchema(),
      rootId: opaqueIdSchema(),
      theme: enumStringSchema(['dark', 'light', 'system'], 16)
    }
  ),
  'lifecycle.navigate.command.v1': closedObjectSchema(
    ['location', 'revision'],
    {
      location: { $ref: 'lifecycle.location.v1' },
      revision: revisionSchema()
    }
  ),
  'lifecycle.locale.command.v1': closedObjectSchema(
    ['locale', 'revision'],
    {
      locale: enumStringSchema(['en', 'zh-CN'], 8),
      revision: revisionSchema()
    }
  ),
  'lifecycle.theme.command.v1': closedObjectSchema(
    ['revision', 'theme'],
    {
      revision: revisionSchema(),
      theme: enumStringSchema(['dark', 'light', 'system'], 16)
    }
  ),
  'lifecycle.dispose.command.v1': closedObjectSchema(
    ['revision'],
    { revision: revisionSchema() }
  ),
  'lifecycle.receipt.v1': closedObjectSchema(
    ['action', 'code', 'commandEventId', 'revision', 'status'],
    {
      action: enumStringSchema(['mount', 'navigate', 'locale', 'theme', 'dispose'], 16),
      code: enumStringSchema(
        ['OK', 'INVALID_LIFECYCLE', 'UNKNOWN_INSTANCE', 'STALE_REVISION', 'MOUNT_FAILED'],
        32
      ),
      commandEventId: opaqueIdSchema(),
      revision: revisionSchema(),
      status: enumStringSchema(['ok', 'error'], 8)
    }
  ),
  'lifecycle.host.event.v1': {
    oneOf: [
      ['mount', 'lifecycle.mount.command.v1'],
      ['navigate', 'lifecycle.navigate.command.v1'],
      ['locale', 'lifecycle.locale.command.v1'],
      ['theme', 'lifecycle.theme.command.v1'],
      ['dispose', 'lifecycle.dispose.command.v1']
    ].map(([action, payloadSchemaId]) => closedObjectSchema(
      ['action', 'commandEventId', 'instanceId', 'payload'],
      {
        action: enumStringSchema([action], 16),
        commandEventId: opaqueIdSchema(),
        instanceId: opaqueIdSchema(),
        payload: { $ref: payloadSchemaId }
      }
    ))
  },
  'lifecycle.result.v1': closedObjectSchema(
    ['action', 'code', 'revision', 'status'],
    {
      action: enumStringSchema(['mount', 'navigate', 'locale', 'theme', 'dispose'], 16),
      code: enumStringSchema(
        ['OK', 'INVALID_LIFECYCLE', 'UNKNOWN_INSTANCE', 'STALE_REVISION', 'MOUNT_FAILED'],
        32
      ),
      revision: revisionSchema(),
      status: enumStringSchema(['ok', 'error'], 8)
    }
  )
}

const FORBIDDEN_AUTHORITY_NAMES = new Set([
  'absolutepath',
  'command',
  'cwd',
  'env',
  'headers',
  'path',
  'routeid',
  'shell',
  'token',
  'url'
])

function sortedKeys(value) {
  return Object.keys(value).sort()
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function assertPlainObject(value, label) {
  assert.equal(
    Object.prototype.toString.call(value),
    '[object Object]',
    `${label} must be a plain object`
  )
}

function assertBoundedSchema(schema, label, registryDefinitions = {}) {
  assertPlainObject(schema, label)

  if (Object.hasOwn(schema, '$ref')) {
    assert.deepEqual(sortedKeys(schema), ['$ref'], `${label} reference fields must be exact`)
    assert.match(schema.$ref, /^[a-z][a-z0-9.-]*\.v[1-9][0-9]*$/)
    assert.ok(Object.hasOwn(registryDefinitions, schema.$ref), `${label} must resolve in the locked registry`)
    return
  }

  if (Object.hasOwn(schema, 'oneOf')) {
    assert.deepEqual(sortedKeys(schema), ['oneOf'], `${label} union fields must be exact`)
    assert.ok(Array.isArray(schema.oneOf) && schema.oneOf.length > 0, `${label}.oneOf is non-empty`)
    schema.oneOf.forEach((entry, index) => {
      assertBoundedSchema(entry, `${label}.oneOf[${index}]`, registryDefinitions)
    })
    return
  }

  assert.equal(typeof schema.type, 'string', `${label}.type must be declared`)

  if (schema.type === 'object') {
    assert.equal(schema.additionalProperties, false, `${label} must reject unknown fields`)
    assertPlainObject(schema.properties, `${label}.properties`)
    assert.ok(Array.isArray(schema.required), `${label}.required must be an array`)
    assert.equal(new Set(schema.required).size, schema.required.length, `${label}.required is unique`)

    for (const requiredKey of schema.required) {
      assert.ok(
        Object.hasOwn(schema.properties, requiredKey),
        `${label}.required references unknown property ${requiredKey}`
      )
    }

    for (const [key, child] of Object.entries(schema.properties)) {
      assertBoundedSchema(child, `${label}.properties.${key}`, registryDefinitions)
    }
    return
  }

  if (schema.type === 'string') {
    assert.ok(
      Number.isSafeInteger(schema.maxLength) && schema.maxLength > 0,
      `${label}.maxLength must be a positive safe integer`
    )
    if (schema.enum !== undefined) {
      assert.ok(Array.isArray(schema.enum) && schema.enum.length > 0, `${label}.enum is non-empty`)
      assert.equal(new Set(schema.enum).size, schema.enum.length, `${label}.enum is unique`)
    }
    return
  }

  if (schema.type === 'array') {
    assert.ok(
      Number.isSafeInteger(schema.maxItems) && schema.maxItems >= 0,
      `${label}.maxItems must be a non-negative safe integer`
    )
    assertBoundedSchema(schema.items, `${label}.items`, registryDefinitions)
    return
  }

  if (schema.type === 'integer' || schema.type === 'number') {
    assert.ok(Number.isFinite(schema.minimum), `${label}.minimum must be finite`)
    assert.ok(Number.isFinite(schema.maximum), `${label}.maximum must be finite`)
    assert.ok(schema.maximum >= schema.minimum, `${label} bounds are ordered`)
    return
  }

  assert.equal(schema.type, 'boolean', `${label}.type must be a supported closed primitive`)
}

function collectForbiddenAuthorityNames(value, location = '$', findings = []) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => collectForbiddenAuthorityNames(entry, `${location}[${index}]`, findings))
    return findings
  }

  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_AUTHORITY_NAMES.has(key.toLowerCase())) {
        findings.push(`${location}.${key}`)
      }
      collectForbiddenAuthorityNames(child, `${location}.${key}`, findings)
    }
  }

  return findings
}

async function readManifest() {
  const source = await readFile(MANIFEST_PATH, 'utf8')
  return JSON.parse(source)
}

async function readOperationAuthority() {
  const [catalogSource, registrySource, sourceLockSource] = await Promise.all([
    readFile(CATALOG_PATH, 'utf8'),
    readFile(REGISTRY_PATH, 'utf8'),
    readFile(SOURCE_LOCK_PATH, 'utf8')
  ])
  return {
    catalog: JSON.parse(catalogSource),
    registry: JSON.parse(registrySource),
    sourceLock: JSON.parse(sourceLockSource)
  }
}

test('aligns the transport request envelope with every locked operation byte budget', async () => {
  const manifest = await readManifest()
  const { catalog } = await readOperationAuthority()
  const requestMethod = manifest.methods.find(({ method }) => method === 'transport.request')

  assert.equal(manifest.maxPacketBytes, 16781312)
  assert.equal(requestMethod.maxPayloadBytes, 1048576)
  assert.equal(requestMethod.maxResponseBytes, 16777216)
  for (const operation of catalog.operations.filter(
    ({ capabilityMethod }) => capabilityMethod === 'transport.request'
  )) {
    assert.ok(operation.maxRequestBytes <= requestMethod.maxPayloadBytes)
    assert.ok(operation.maxResponseBytes <= requestMethod.maxResponseBytes)
  }
})

test('locks the isolated world identity and exact Paperclip capability surface', async () => {
  const manifest = await readManifest()
  const runtimeManifestBytes = await readFile(RUNTIME_MANIFEST_PATH)
  const runtimeManifest = JSON.parse(runtimeManifestBytes)
  const runtimeIife = runtimeManifest.files.find(({ kind }) => kind === 'ui-iife')
  const runtimeIifeBytes = await readFile(
    path.join(path.dirname(RUNTIME_MANIFEST_PATH), runtimeIife.path)
  )
  const expectedRuntimeManifestSha256 = sha256(runtimeManifestBytes)

  assertPlainObject(manifest, 'manifest')
  assert.deepEqual(sortedKeys(manifest), EXPECTED_TOP_LEVEL_KEYS)
  assert.equal(manifest.schemaVersion, 1)
  assert.equal(manifest.protocolVersion, 1)
  assert.equal(manifest.worldId, 1001)
  assert.equal(manifest.globalName, 'paperclipHost')
  assert.equal(manifest.bootstrapChannel, 'paperclip-world:bootstrap')
  assert.equal(manifest.maxPacketBytes, 16781312)
  assert.equal(manifest.unknownUiPlugins, false)
  assert.equal(manifest.dynamicScript, false)
  assert.deepEqual(manifest.bundle, {
    kind: 'self-contained-iife',
    runtimeScriptLoading: false,
    source: 'immutable-resource',
    sourceLockDigest: canonicalSourceLockDigest(
      JSON.parse(await readFile(SOURCE_LOCK_PATH, 'utf8'))
    ),
    runtimeManifestDigest: expectedRuntimeManifestSha256,
    sha256: sha256(runtimeIifeBytes),
    size: runtimeIifeBytes.byteLength
  })

  assert.deepEqual(manifest.localSubscriptions, [
    {
      inputSchemaId: 'lifecycle.host.event.v1',
      maxInputBytes: 2048,
      maxListeners: 1,
      maxResultBytes: 512,
      resultSchemaId: 'lifecycle.result.v1',
      subscription: 'lifecycle.onHostEvent'
    }
  ])

  assert.ok(Array.isArray(manifest.methods), 'methods must be an array')
  assert.equal(manifest.methods.length, EXPECTED_METHODS.length)
  assert.deepEqual(
    manifest.methods.map(({ method }) => method).sort(),
    EXPECTED_METHODS
  )
  assert.equal(new Set(manifest.methods.map(({ method }) => method)).size, EXPECTED_METHODS.length)

  const allowedDirections = new Set(['control', 'event', 'request', 'stream', 'subscription'])
  for (const entry of manifest.methods) {
    assertPlainObject(entry, `method ${entry.method}`)
    assert.deepEqual(sortedKeys(entry), EXPECTED_METHOD_KEYS, `${entry.method} fields must be exact`)
    assert.ok(allowedDirections.has(entry.direction), `${entry.method} has a closed direction`)
    assert.match(entry.payloadSchemaId, /^[a-z][a-z0-9.]+\.v[1-9][0-9]*$/)
    assert.match(entry.responseSchemaId, /^[a-z][a-z0-9.]+\.v[1-9][0-9]*$/)
    assert.equal(typeof entry.userActivation, 'boolean')
    assert.ok(Number.isSafeInteger(entry.maxPayloadBytes) && entry.maxPayloadBytes > 0)
    assert.ok(Number.isSafeInteger(entry.maxResponseBytes) && entry.maxResponseBytes > 0)
    assert.ok(entry.maxResponseBytes < manifest.maxPacketBytes)
    assert.ok(Number.isSafeInteger(entry.timeoutMs) && entry.timeoutMs > 0)
  }

  const activationMethods = manifest.methods
    .filter(({ userActivation }) => userActivation)
    .map(({ method }) => method)
  assert.deepEqual(activationMethods, ['host.openTerminal'])
})

test('binds every transport payload to the locked operation catalog and schema registry', async () => {
  const manifest = await readManifest()
  const { catalog, registry, sourceLock } = await readOperationAuthority()

  assert.equal(sourceLock.state, 'complete')
  assert.equal(sourceLock.schemaVersion, 30)
  assert.equal(sourceLock.lockEpoch, 30)
  assert.deepEqual(sourceLock.patches.at(-1), {
    file: 'vendor/paperclip/patches/1039-embedded-simple-dashboard-i18n-v6.patch',
    sha256: '95f0d2b184d258c3b5bab8fdb75a224307b398d274753735f9a815f86af98671'
  })
  assert.equal(catalog.catalogVersion, 2)
  assert.equal(registry.catalogVersion, catalog.catalogVersion)
  assert.equal(registry.sourceTree, catalog.sourceTree)

  assertPlainObject(manifest.schemas, 'schemas')
  for (const { method, payloadSchemaId } of manifest.methods) {
    assert.ok(Object.hasOwn(manifest.schemas, payloadSchemaId), `${method} schema must exist`)
  }
  for (const { method, responseSchemaId } of manifest.methods) {
    assert.ok(Object.hasOwn(manifest.schemas, responseSchemaId), `${method} response schema must exist`)
  }
  const schemaDefinitions = {
    ...registry.definitions,
    ...manifest.schemas
  }
  for (const [schemaId, schema] of Object.entries(manifest.schemas)) {
    assert.match(schemaId, /^[a-z][a-z0-9.]+\.v[1-9][0-9]*$/)
    assertBoundedSchema(schema, `schemas.${schemaId}`, schemaDefinitions)
  }
  for (const [schemaId, expectedSchema] of Object.entries(EXPECTED_LIFECYCLE_SCHEMAS)) {
    assert.deepEqual(manifest.schemas[schemaId], expectedSchema, `${schemaId} must be exact`)
  }

  assert.deepEqual(manifest.operations, catalog.operations.map(({ operationId }) => operationId))

  assert.deepEqual(manifest.operationCatalog, {
    canonicalSha256: sourceLock.operationCatalog.canonicalSha256,
    catalogVersion: sourceLock.operationCatalog.catalogVersion,
    coverageEvidenceDigest: sourceLock.operationCatalog.coverageEvidenceDigest,
    digestAlgorithm: 'sha256',
    genericFallback: false,
    requiredDigestBindings: ['source-lock', 'runtime-manifest'],
    sourceLockDigest: canonicalSourceLockDigest(sourceLock),
    sourceTree: sourceLock.source.tree
  })
  assert.deepEqual(manifest.operationSchemaRegistry, {
    canonicalSha256: sourceLock.operationSchemaRegistry.canonicalSha256,
    catalogVersion: sourceLock.operationSchemaRegistry.catalogVersion,
    dialect: registry.dialect,
    schemaVersion: sourceLock.operationSchemaRegistry.schemaVersion,
    sourceTree: sourceLock.source.tree
  })

  const transportMethods = new Set([
    'transport.openByteStream',
    'transport.openTerminal',
    'transport.request',
    'transport.subscribeLive',
    'transport.subscribePlugin'
  ])
  for (const method of manifest.methods.filter((entry) => transportMethods.has(entry.method))) {
    const operations = catalog.operations.filter(({ capabilityMethod }) => capabilityMethod === method.method)
    assert.ok(operations.length > 0, `${method.method} must have locked operations`)
    const payloadSchema = manifest.schemas[method.payloadSchemaId]
    assert.deepEqual(sortedKeys(payloadSchema), ['oneOf'])
    assert.equal(payloadSchema.oneOf.length, operations.length)
    operations.forEach((operation, index) => {
      const variant = payloadSchema.oneOf[index]
      assert.deepEqual(sortedKeys(variant), ['additionalProperties', 'properties', 'required', 'type'])
      assert.equal(variant.type, 'object')
      assert.equal(variant.additionalProperties, false)
      assert.deepEqual(variant.required, ['operationId', 'input'])
      assert.deepEqual(sortedKeys(variant.properties), ['input', 'operationId'])
      assert.deepEqual(variant.properties.operationId, {
        type: 'string',
        maxLength: 256,
        enum: [operation.operationId]
      })
      assert.deepEqual(variant.properties.input, { $ref: operation.requestSchemaId })
      assert.ok(Object.hasOwn(registry.definitions, operation.requestSchemaId))
    })
  }

  const requestMethod = manifest.methods.find(({ method }) => method === 'transport.request')
  assert.equal(requestMethod.maxPayloadBytes, 1048576)
  assert.equal(requestMethod.maxResponseBytes, 16777216)
  for (const operation of catalog.operations.filter(
    ({ capabilityMethod }) => capabilityMethod === 'transport.request'
  )) {
    assert.ok(operation.maxRequestBytes <= requestMethod.maxPayloadBytes)
    assert.ok(operation.maxResponseBytes <= requestMethod.maxResponseBytes)
  }
  const responseSchema = manifest.schemas[requestMethod.responseSchemaId]
  const responseSchemaIds = catalog.operations
    .filter(({ capabilityMethod }) => capabilityMethod === 'transport.request')
    .map(({ responseSchemaId }) => responseSchemaId)
  assert.deepEqual(responseSchema, {
    oneOf: responseSchemaIds.map(($ref) => ({ $ref }))
  })

  assert.deepEqual(sortedKeys(manifest.packetContracts), [
    'errorSchemaId',
    'eventTypes',
    'streamFrames'
  ])
  assert.equal(manifest.packetContracts.errorSchemaId, 'protocol.error.v1')
  assert.deepEqual(manifest.packetContracts.eventTypes, [
    {
      direction: 'world-to-main',
      eventType: 'runtime.bootstrap.receipt.v1',
      maxPayloadBytes: 64,
      payloadSchemaId: 'runtime.bootstrap.receipt.v1'
    },
    {
      direction: 'main-to-world',
      eventType: 'lifecycle.mount.command.v1',
      maxPayloadBytes: 2048,
      payloadSchemaId: 'lifecycle.mount.command.v1'
    },
    {
      direction: 'main-to-world',
      eventType: 'lifecycle.navigate.command.v1',
      maxPayloadBytes: 1024,
      payloadSchemaId: 'lifecycle.navigate.command.v1'
    },
    {
      direction: 'main-to-world',
      eventType: 'lifecycle.locale.command.v1',
      maxPayloadBytes: 256,
      payloadSchemaId: 'lifecycle.locale.command.v1'
    },
    {
      direction: 'main-to-world',
      eventType: 'lifecycle.theme.command.v1',
      maxPayloadBytes: 256,
      payloadSchemaId: 'lifecycle.theme.command.v1'
    },
    {
      direction: 'main-to-world',
      eventType: 'lifecycle.dispose.command.v1',
      maxPayloadBytes: 256,
      payloadSchemaId: 'lifecycle.dispose.command.v1'
    },
    {
      direction: 'world-to-main',
      eventType: 'lifecycle.receipt.v1',
      maxPayloadBytes: 512,
      payloadSchemaId: 'lifecycle.receipt.v1'
    }
  ])
  assert.deepEqual(manifest.packetContracts.streamFrames, [
    {
      frameType: 'data',
      maxPayloadBytes: 262144,
      payloadSchemaId: 'stream.data.v1'
    },
    {
      frameType: 'eof',
      maxPayloadBytes: 2,
      payloadSchemaId: 'empty.v1'
    },
    {
      frameType: 'error',
      maxPayloadBytes: 512,
      payloadSchemaId: 'protocol.error.v1'
    }
  ])
  for (const contract of manifest.packetContracts.eventTypes) {
    assert.deepEqual(sortedKeys(contract), [
      'direction',
      'eventType',
      'maxPayloadBytes',
      'payloadSchemaId'
    ])
    assert.ok(['main-to-world', 'world-to-main'].includes(contract.direction))
    assert.ok(Object.hasOwn(manifest.schemas, contract.payloadSchemaId))
    assert.ok(Number.isSafeInteger(contract.maxPayloadBytes) && contract.maxPayloadBytes > 0)
    assert.ok(contract.maxPayloadBytes < manifest.maxPacketBytes)
  }
  for (const contract of manifest.packetContracts.streamFrames) {
    assert.deepEqual(sortedKeys(contract), [
      'frameType',
      'maxPayloadBytes',
      'payloadSchemaId'
    ])
    assert.ok(Object.hasOwn(manifest.schemas, contract.payloadSchemaId))
    assert.ok(Number.isSafeInteger(contract.maxPayloadBytes) && contract.maxPayloadBytes > 0)
    assert.ok(contract.maxPayloadBytes < manifest.maxPacketBytes)
  }

  assert.deepEqual(collectForbiddenAuthorityNames(manifest), [])
  assert.doesNotMatch(JSON.stringify(manifest), /routeId/i)
})
