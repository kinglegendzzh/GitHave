import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { canonicalRegistryDigest } from '../../scripts/paperclip/verify-operation-catalog.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const registryPath = path.join(repositoryRoot, 'config/paperclip-transport-schemas.json')
const historicalRegistryPath = path.join(
  repositoryRoot,
  'specs/012-paperclip-product-parity/evidence/epoch-23-core-authority/paperclip-transport-schemas.json'
)
const generatorPath = path.join(
  repositoryRoot,
  'scripts/paperclip/build-operation-transport-authority.mjs'
)
const sourceTree = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const dialect = 'https://json-schema.org/draft/2020-12/schema'

const requestOperations = [
  'paperclip.embedded.agents.get.v2',
  'paperclip.embedded.agents.list.v2',
  'paperclip.embedded.approvals.approve.v2',
  'paperclip.embedded.approvals.get.v2',
  'paperclip.embedded.approvals.list.v2',
  'paperclip.embedded.approvals.reject.v2',
  'paperclip.embedded.companies.list.v2',
  'paperclip.embedded.costs.summary.v2',
  'paperclip.embedded.issues.comments.add.v2',
  'paperclip.embedded.issues.comments.list.v2',
  'paperclip.embedded.issues.create.v2',
  'paperclip.embedded.issues.get.v2',
  'paperclip.embedded.issues.list.v2',
  'paperclip.embedded.issues.update.v2',
  'paperclip.embedded.projects.get.v2',
  'paperclip.embedded.projects.list.v2',
  'paperclip.embedded.runs.list.v2',
  'paperclip.embedded.sessions.list.v2',
  'paperclip.embedded.skills.list.v2'
]
const streamingOperations = [
  'paperclip.embedded.boardchat.open.v2',
  'paperclip.embedded.live.subscribe.v2',
  'paperclip.embedded.plugins.subscribe.v2',
  'paperclip.embedded.terminal.open.v2'
]
const expectedSchemaIds = [
  ...requestOperations.flatMap((operationId) => [
    `${operationId}.request.v2`,
    `${operationId}.response.v2`
  ]),
  ...streamingOperations.flatMap((operationId) => [
    `${operationId}.event.v2`,
    `${operationId}.request.v2`
  ])
].sort(compareCodePoints)

// The successor registry inserted six request/response pairs before the terminal stream.
const terminalIndex = expectedSchemaIds.indexOf('paperclip.embedded.terminal.open.v2.event.v2')
const currentSchemaIds = [
  ...expectedSchemaIds.slice(0, terminalIndex),
  ...[
    'paperclip.embedded.projects.update.v2',
    'paperclip.embedded.agents.create.v2',
    'paperclip.embedded.agents.update.v2',
    'paperclip.embedded.agents.pause.v2',
    'paperclip.embedded.agents.resume.v2',
    'paperclip.embedded.agents.wakeup.v2'
  ].flatMap((id) => [`${id}.request.v2`, `${id}.response.v2`]),
  ...expectedSchemaIds.slice(terminalIndex)
]

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value, expected, label) {
  assert.equal(isPlainObject(value), true, `${label} must be an object`)
  assert.deepEqual(Object.keys(value).sort(compareCodePoints), [...expected].sort(compareCodePoints))
}

function canonicalText(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}

function validateRegistry(registry, validateDefinition, expectedIds = expectedSchemaIds) {
  exactKeys(
    registry,
    [
      'catalogVersion',
      'definitions',
      'dialect',
      'protocolVersion',
      'schemaVersion',
      'sourceTree'
    ],
    'registry'
  )
  assert.equal(registry.schemaVersion, 1)
  assert.equal(registry.catalogVersion, 2)
  assert.equal(registry.protocolVersion, 1)
  assert.equal(registry.sourceTree, sourceTree)
  assert.equal(registry.dialect, dialect)
  assert.equal(isPlainObject(registry.definitions), true)
  const schemaIds = Object.keys(registry.definitions)
  assert.ok(schemaIds.length > 0, 'schema registry must not be empty')
  assert.deepEqual(schemaIds, expectedIds, 'definitions must match the exact locked sequence')
  assert.equal(new Set(schemaIds.map((schemaId) => schemaId.normalize('NFC'))).size, schemaIds.length)
  for (const schemaId of schemaIds) {
    assert.equal(validateDefinition(registry.definitions[schemaId], schemaId), true)
  }
  return registry
}

function validateRegistryText(raw, validateDefinition) {
  const parsed = JSON.parse(raw)
  assert.equal(raw, canonicalText(parsed), 'registry bytes must be canonical and duplicate-free')
  return validateRegistry(parsed, validateDefinition)
}

function replaceFirstDefinition(registry, schema) {
  const candidate = structuredClone(registry)
  candidate.definitions[expectedSchemaIds[0]] = schema
  return candidate
}

test('locks the canonical epoch-23 registry to the R11 literal operation projection', async () => {
  assert.equal(
    fs.existsSync(historicalRegistryPath),
    true,
    'missing epoch-23 schema registry'
  )
  const generator = await import(pathToFileURL(generatorPath).href)
  assert.equal(typeof generator.validateClosedSchemaDefinition, 'function')
  const raw = fs.readFileSync(historicalRegistryPath, 'utf8')
  const registry = validateRegistryText(raw, generator.validateClosedSchemaDefinition)
  assert.equal(
    canonicalRegistryDigest(registry),
    '78d9886abbbee10482902b6d258e10a85ab21a70e1706734bc9bc95c7b594d01'
  )
  assert.equal(Object.keys(registry.definitions).length, 46)

  for (const candidate of [
    { ...registry, extra: true },
    { ...registry, schemaVersion: 2 },
    { ...registry, catalogVersion: 1 },
    { ...registry, protocolVersion: 2 },
    { ...registry, sourceTree: '0'.repeat(40) },
    { ...registry, dialect: 'http://json-schema.org/draft-07/schema#' },
    { ...registry, definitions: {} },
    {
      ...registry,
      definitions: Object.fromEntries(
        Object.entries(registry.definitions).filter(([schemaId]) => schemaId !== expectedSchemaIds[0])
      )
    },
    {
      ...registry,
      definitions: {
        ...registry.definitions,
        'paperclip.embedded.orphan.request.v2': registry.definitions[expectedSchemaIds[0]]
      }
    }
  ]) {
    assert.throws(() => validateRegistry(candidate, generator.validateClosedSchemaDefinition))
  }

  for (const schema of [
    {},
    { type: 'object', additionalProperties: true, properties: {}, required: [] },
    { type: 'object', additionalProperties: {}, properties: {}, required: [] },
    {
      type: 'object',
      additionalProperties: { type: 'string', maxLength: 32 },
      maxProperties: 8,
      properties: {},
      required: []
    },
    { type: 'array', items: { type: 'string', maxLength: 32 } },
    { type: 'string' },
    { type: 'number', minimum: 0 },
    { type: 'object', additionalProperties: false, properties: {}, required: [], unknown: true },
    { $ref: 'https://network.invalid/schema.json' },
    { $ref: '#/definitions/missing' },
    { $ref: '#/definitions/recursive' },
    { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 32 }] },
    { oneOf: [{ type: 'null' }] },
    { oneOf: [{ type: 'null' }, { type: 'null' }] },
    {
      oneOf: [{ type: 'null' }, { type: 'string', maxLength: 32 }],
      extra: true
    }
  ]) {
    assert.throws(() =>
      validateRegistry(
        replaceFirstDefinition(registry, schema),
        generator.validateClosedSchemaDefinition
      )
    )
  }

  const firstSchemaId = expectedSchemaIds[0]
  const duplicateKeyRaw = raw.replace(
    '  "definitions": {\n',
    `  "definitions": {\n    ${JSON.stringify(firstSchemaId)}: ${JSON.stringify(
      registry.definitions[firstSchemaId]
    )},\n`
  )
  assert.throws(() => validateRegistryText(duplicateKeyRaw, generator.validateClosedSchemaDefinition))
})

test('locks all 58 current schemas to epoch-26 bytes and the epoch-30 authority', async () => {
  const { validateClosedSchemaDefinition } = await import(pathToFileURL(generatorPath).href)
  const raw = fs.readFileSync(registryPath, 'utf8')
  // The locked file uses compact inline definitions, so verify its bytes before JSON.parse.
  const verifyBytes = (text) => {
    assert.equal(
      createHash('sha256').update(text).digest('hex'),
      '1e60200953e48469e836ef815e7aeb2781fa6749d16d4b917ec35576a1c23212'
    )
  }
  verifyBytes(raw)
  const registry = validateRegistry(JSON.parse(raw), validateClosedSchemaDefinition, currentSchemaIds)
  assert.equal(Object.keys(registry.definitions).length, 58)
  assert.equal(
    canonicalRegistryDigest(registry),
    '268df50eedf2634bbea17945aed068b15a979b679e3dd38f00208f49288d0f86'
  )
  const duplicate = raw.replace('"definitions": {', '"definitions": {}, "definitions": {')
  assert.deepEqual(JSON.parse(duplicate), registry)
  assert.throws(() => verifyBytes(duplicate), { code: 'ERR_ASSERTION' })
})
