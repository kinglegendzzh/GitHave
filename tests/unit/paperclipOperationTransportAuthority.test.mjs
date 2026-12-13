import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const generatorPath = path.join(
  repositoryRoot,
  'scripts/paperclip/build-operation-transport-authority.mjs'
)

const sourceTree = '43c60f4c1a0b1610070ce407addbed2482d9ee68'

function expectCode(code) {
  return (error) => error?.code === code
}

function boundedIdSchema() {
  return {
    type: 'string',
    minLength: 1,
    maxLength: 128,
    pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]*$'
  }
}

function closedObject(properties, required = Object.keys(properties)) {
  return {
    type: 'object',
    additionalProperties: false,
    required,
    properties
  }
}

function operation({ capabilityMethod, eventSchemaId = null, operationId, stream }) {
  const streaming = stream !== 'none'
  return {
    operationId,
    capabilityMethod,
    requestSchemaId: `${operationId}.request.v1`,
    responseSchemaId: `${operationId}.response.v1`,
    eventSchemaId: streaming ? eventSchemaId : null,
    mainTarget: {
      method: 'GET',
      pathTemplate: streaming ? '/companies/{companyId}/events/ws' : '/tasks/{taskId}'
    },
    idBindings: streaming ? ['companyId'] : ['taskId'],
    actorScopes: ['board'],
    sideEffect: 'read_only',
    stream,
    maxRequestBytes: 4096,
    maxResponseBytes: 65536,
    maxFrameBytes: streaming ? 65536 : 0,
    timeoutMs: 30000,
    initialCreditBytes: streaming ? 65536 : 0,
    sourceAnchorId: streaming
      ? 'live-ws:get:/companies/{companyId}/events/ws'
      : 'http:get:/tasks/{taskId}'
  }
}

function createFixture() {
  const requestOperation = operation({
    capabilityMethod: 'transport.request',
    operationId: 'paperclip.task.get.v1',
    stream: 'none'
  })
  const liveOperation = operation({
    capabilityMethod: 'transport.subscribeLive',
    eventSchemaId: 'paperclip.company.events.event.v1',
    operationId: 'paperclip.company.events.v1',
    stream: 'websocket'
  })
  const definitions = {
    [requestOperation.requestSchemaId]: closedObject({ taskId: boundedIdSchema() }),
    [requestOperation.responseSchemaId]: closedObject({
      taskId: boundedIdSchema(),
      title: { type: 'string', minLength: 0, maxLength: 512 }
    }),
    [liveOperation.requestSchemaId]: closedObject({ companyId: boundedIdSchema() }),
    [liveOperation.responseSchemaId]: closedObject({ subscriptionId: boundedIdSchema() }),
    [liveOperation.eventSchemaId]: closedObject({
      eventId: boundedIdSchema(),
      eventType: {
        type: 'string',
        enum: ['task.created', 'task.updated']
      }
    })
  }
  return {
    catalog: {
      catalogVersion: 2,
      protocolVersion: 1,
      sourceTree,
      operations: [requestOperation, liveOperation],
      disabled: []
    },
    definitions,
    embeddedSources: {
      'ui/src/embed/task-api.ts': [
        'export function getTask(transport, taskId) {',
        "  return transport.request({ operationId: 'paperclip.task.get.v1', input: { taskId } })",
        '}',
        'export function subscribe(transport, companyId) {',
        "  return transport.subscribeLive({ operationId: 'paperclip.company.events.v1', input: { companyId } })",
        '}',
        ''
      ].join('\n')
    },
    serverHandlers: [
      {
        operationId: requestOperation.operationId,
        sourceAnchorId: requestOperation.sourceAnchorId
      },
      {
        operationId: liveOperation.operationId,
        sourceAnchorId: liveOperation.sourceAnchorId
      }
    ]
  }
}

test('provides the deterministic authoring-only operation authority generator', async () => {
  assert.equal(
    fs.existsSync(generatorPath),
    true,
    'scripts/paperclip/build-operation-transport-authority.mjs must exist'
  )
  const generator = await import(pathToFileURL(generatorPath).href)
  for (const exported of [
    'buildOperationTransportAuthority',
    'collectLiteralOperationCallsites',
    'loadLockedAuthoringInputs',
    'parseArguments',
    'validateClosedSchemaDefinition'
  ]) {
    assert.equal(typeof generator[exported], 'function', `${exported} export is required`)
  }
})

test('rejects the fixed complete epoch-2 lock after authoring without mutating pristine source', async () => {
  const generator = await import(pathToFileURL(generatorPath).href)
  const beforeStats = fs.statSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'))
  const lock = JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-2.json'),
      'utf8'
    )
  )
  assert.equal(lock.state, 'complete')
  assert.equal(lock.patches.length, 9)
  assert.throws(
    () =>
      generator.loadLockedAuthoringInputs({
        repositoryRoot,
        sourceLockPath: 'vendor/paperclip/source-locks/epoch-2.json'
      }),
    expectCode('INVALID_AUTHORING_INPUT')
  )
  const afterStats = fs.statSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'))
  assert.equal(afterStats.mtimeMs, beforeStats.mtimeMs)

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/epoch-1.json',
    'vendor/paperclip/source-locks/epoch-3.json',
    'vendor/paperclip/source-locks',
    '../epoch-2.json'
  ]) {
    assert.throws(
      () => generator.loadLockedAuthoringInputs({ repositoryRoot, sourceLockPath }),
      expectCode('INVALID_AUTHORING_INPUT')
    )
  }
})

test('collects literal facade operation IDs and rejects dynamic browser authority', async () => {
  const generator = await import(pathToFileURL(generatorPath).href)
  const { embeddedSources } = createFixture()
  const callsites = generator.collectLiteralOperationCallsites(embeddedSources)
  assert.deepEqual(
    callsites.map(({ capabilityMethod, operationId }) => ({ capabilityMethod, operationId })),
    [
      { capabilityMethod: 'transport.request', operationId: 'paperclip.task.get.v1' },
      {
        capabilityMethod: 'transport.subscribeLive',
        operationId: 'paperclip.company.events.v1'
      }
    ]
  )

  for (const source of [
    'transport.request({ operationId, input: {} })',
    "fetch('/api/tasks')",
    "new WebSocket('/api/companies/c/events/ws')",
    "new EventSource('/api/plugins/p/bridge/stream/s')"
  ]) {
    assert.throws(
      () => generator.collectLiteralOperationCallsites({ 'ui/src/embed/bad.ts': source }),
      expectCode('UNSAFE_EMBEDDED_AUTHORITY')
    )
  }
})

test('rejects open, unknown and unbounded schema definitions', async () => {
  const generator = await import(pathToFileURL(generatorPath).href)
  generator.validateClosedSchemaDefinition(
    closedObject({ taskId: boundedIdSchema() }),
    'paperclip.task.request.v1'
  )

  for (const schema of [
    {},
    { type: 'object', additionalProperties: true, properties: {}, required: [] },
    { type: 'object', additionalProperties: {}, properties: {}, required: [] },
    { type: 'string' },
    { type: 'array', items: boundedIdSchema() },
    { $ref: '#/definitions/recursive' },
    { anyOf: [{ type: 'string', maxLength: 4 }, {}] }
  ]) {
    assert.throws(
      () => generator.validateClosedSchemaDefinition(schema, 'paperclip.invalid.v1'),
      expectCode('OPEN_OPERATION_SCHEMA')
    )
  }
})

test('writes reviewed candidate artifacts only into the requested empty directory', async (t) => {
  const generator = await import(pathToFileURL(generatorPath).href)
  const outputDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-authority-'))
  t.after(() => fs.rmSync(outputDirectory, { recursive: true, force: true }))
  const fixture = createFixture()
  const report = generator.buildOperationTransportAuthority({
    ...fixture,
    outputDirectory,
    sourceTree
  })

  assert.deepEqual(Object.keys(report).sort(), [
    'artifacts',
    'callsiteCount',
    'catalogVersion',
    'operationCount',
    'schemaDefinitionCount',
    'schemaVersion',
    'sourceTree',
    'status'
  ])
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.status, 'candidate')
  assert.equal(report.operationCount, 2)
  assert.equal(report.callsiteCount, 2)
  assert.equal(report.schemaDefinitionCount, 5)
  assert.deepEqual(
    fs.readdirSync(outputDirectory).sort(),
    [
      '1001-locked-operation-transport.patch',
      'authority-report.json',
      'paperclip-transport-operations.json',
      'paperclip-transport-schemas.json'
    ]
  )
  const patchBytes = fs.readFileSync(
    path.join(outputDirectory, '1001-locked-operation-transport.patch'),
    'utf8'
  )
  assert.match(patchBytes, /paperclip\.task\.get\.v1/)
  assert.match(patchBytes, /paperclip\.company\.events\.v1/)
  assert.doesNotMatch(patchBytes, /https?:|fetch\(|new WebSocket|new EventSource/)

  assert.throws(
    () => generator.buildOperationTransportAuthority({ ...fixture, outputDirectory, sourceTree }),
    expectCode('AUTHORING_OUTPUT_NOT_EMPTY')
  )
  assert.throws(
    () => generator.parseArguments(['--release']),
    expectCode('INVALID_AUTHORING_ARGUMENTS')
  )
})
