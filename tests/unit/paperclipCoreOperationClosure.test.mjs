import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { buildCoreCapabilityClosure } from '../../scripts/paperclip/build-core-capability-closure.mjs'
import {
  PROJECTED_OPERATION_IDS,
  createProjectedPaperclipRequest
} from '../../src/main/paperclip/PaperclipOperationResponseProjector.js'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const registryPath = path.join(
  repositoryRoot,
  'src/main/paperclip/PaperclipCoreOperationRegistry.js'
)
const mainSourcePath = path.join(repositoryRoot, 'src/main/index.js')
const catalog = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-operations.json'), 'utf8')
)
const schemas = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-schemas.json'), 'utf8')
)
const profile = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-core-profile.json'), 'utf8')
)
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-24.json'), 'utf8')
)
const cacheRoot = os.tmpdir()

const legacyMinimumDefinitions = Object.freeze([
  Object.freeze({
    actorScopes: Object.freeze(['board']),
    bodyAllowlist: Object.freeze([]),
    budget: Object.freeze({
      maxRequestBytes: 1048576,
      maxResponseBytes: 16777216,
      timeoutMs: 120000
    }),
    capabilityMethod: 'transport.request',
    idBindings: Object.freeze([]),
    method: 'GET',
    operationId: 'paperclip.embedded.companies.list.v2',
    pathTemplate: '/companies',
    profileFamily: 'companies',
    requestSchemaId: 'paperclip.embedded.companies.list.v2.request.v2',
    responseAllowlist: Object.freeze(['id', 'label']),
    responseSchemaId: 'paperclip.embedded.companies.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/companies.ts:264:3',
    sideEffect: 'read_only',
    uiAnchors: Object.freeze(['ui:get:ui/src/api/companies.ts:67:15'])
  }),
  Object.freeze({
    actorScopes: Object.freeze(['board']),
    bodyAllowlist: Object.freeze(['title']),
    budget: Object.freeze({
      maxRequestBytes: 1048576,
      maxResponseBytes: 16777216,
      timeoutMs: 120000
    }),
    capabilityMethod: 'transport.request',
    idBindings: Object.freeze(['id']),
    method: 'PATCH',
    operationId: 'paperclip.embedded.issues.update.v2',
    pathTemplate: '/issues/{id}',
    profileFamily: 'issues',
    requestSchemaId: 'paperclip.embedded.issues.update.v2.request.v2',
    responseAllowlist: Object.freeze(['id', 'label']),
    responseSchemaId: 'paperclip.embedded.issues.update.v2.response.v2',
    serverAnchor: 'server:patch:server/src/routes/issues.ts:8421:3',
    sideEffect: 'mutating',
    uiAnchors: Object.freeze(['ui:patch:ui/src/api/issues.ts:168:5'])
  }),
  Object.freeze({
    actorScopes: Object.freeze(['board']),
    bodyAllowlist: Object.freeze([]),
    budget: Object.freeze({
      maxRequestBytes: 1048576,
      maxResponseBytes: 16777216,
      timeoutMs: 120000
    }),
    capabilityMethod: 'transport.request',
    idBindings: Object.freeze(['companyId']),
    method: 'GET',
    operationId: 'paperclip.embedded.agents.list.v2',
    pathTemplate: '/companies/{companyId}/agents',
    profileFamily: 'agents',
    requestSchemaId: 'paperclip.embedded.agents.list.v2.request.v2',
    responseAllowlist: Object.freeze(['id', 'label']),
    responseSchemaId: 'paperclip.embedded.agents.list.v2.response.v2',
    serverAnchor: 'server:get:server/src/routes/agents.ts:2171:3',
    sideEffect: 'read_only',
    uiAnchors: Object.freeze([
      'ui:get:ui/src/api/agents.ts:101:32',
      'ui:get:ui/src/api/agents.ts:123:28'
    ])
  })
])

const expectedOperationIds = Object.freeze([
  'paperclip.embedded.companies.list.v2',
  'paperclip.embedded.projects.list.v2',
  'paperclip.embedded.projects.get.v2',
  'paperclip.embedded.projects.update.v2',
  'paperclip.embedded.issues.list.v2',
  'paperclip.embedded.issues.get.v2',
  'paperclip.embedded.issues.create.v2',
  'paperclip.embedded.issues.update.v2',
  'paperclip.embedded.issues.comments.list.v2',
  'paperclip.embedded.issues.comments.add.v2',
  'paperclip.embedded.agents.list.v2',
  'paperclip.embedded.agents.get.v2',
  'paperclip.embedded.agents.create.v2',
  'paperclip.embedded.agents.update.v2',
  'paperclip.embedded.agents.pause.v2',
  'paperclip.embedded.agents.resume.v2',
  'paperclip.embedded.agents.wakeup.v2',
  'paperclip.embedded.approvals.list.v2',
  'paperclip.embedded.approvals.get.v2',
  'paperclip.embedded.approvals.approve.v2',
  'paperclip.embedded.approvals.reject.v2'
])

function applyPatch(root, patchPath) {
  const result = spawnSync('git', ['apply', '--whitespace=nowarn', patchPath], {
    cwd: root,
    encoding: 'utf8',
    shell: false
  })
  assert.equal(
    result.status,
    0,
    `patch replay failed for ${path.basename(patchPath)}: ${result.stderr || result.stdout}`
  )
}

function responseProperties(schema) {
  return schema.type === 'array' ? schema.items?.properties : schema.properties
}

test('freezes the minimal official Core operation closure before Main can invoke it', async () => {
  assert.equal(
    fs.existsSync(registryPath),
    true,
    'T066 RED: epoch24 Core operation registry is not implemented'
  )

  const registryModule = await import(pathToFileURL(registryPath).href)
  const expectedDefinitions = registryModule.CORE_OPERATION_DEFINITIONS
  assert.deepEqual(
    expectedDefinitions.map(({ operationId }) => operationId),
    expectedOperationIds
  )
  assert.deepEqual(
    legacyMinimumDefinitions.map(({ operationId }) => operationId),
    [
      'paperclip.embedded.companies.list.v2',
      'paperclip.embedded.issues.update.v2',
      'paperclip.embedded.agents.list.v2'
    ],
    'the expanded closure must retain the original minimum operations'
  )
  assert.equal(Object.isFrozen(registryModule.CORE_OPERATION_DEFINITIONS), true)
  assert.equal(JSON.stringify(registryModule.CORE_OPERATION_DEFINITIONS).includes('routeId'), false)

  const operationRegistry = registryModule.createPaperclipCoreOperationRegistry({
    catalog,
    schemas
  })
  assert.deepEqual(
    operationRegistry.operationIds,
    expectedDefinitions.map(({ operationId }) => operationId)
  )
  assert.deepEqual(PROJECTED_OPERATION_IDS, operationRegistry.operationIds)

  for (const definition of expectedDefinitions) {
    const operation = catalog.operations.find(
      ({ operationId }) => operationId === definition.operationId
    )
    assert.ok(operation, `catalog operation is missing: ${definition.operationId}`)
    assert.equal(operation.capabilityMethod, definition.capabilityMethod)
    assert.deepEqual(operation.mainTarget, {
      method: definition.method,
      pathTemplate: definition.pathTemplate
    })
    assert.deepEqual(operation.idBindings, definition.idBindings)
    assert.deepEqual(operation.actorScopes, definition.actorScopes)
    assert.equal(operation.sideEffect, definition.sideEffect)
    assert.equal(operation.requestSchemaId, definition.requestSchemaId)
    assert.equal(operation.responseSchemaId, definition.responseSchemaId)
    assert.deepEqual(
      {
        maxRequestBytes: operation.maxRequestBytes,
        maxResponseBytes: operation.maxResponseBytes,
        timeoutMs: operation.timeoutMs
      },
      definition.budget
    )

    const requestSchema = schemas.definitions[definition.requestSchemaId]
    assert.ok(requestSchema, `request schema is missing: ${definition.requestSchemaId}`)
    assert.equal(requestSchema.additionalProperties, false)
    assert.deepEqual(
      Object.keys(requestSchema.properties).sort(),
      [
        ...definition.idBindings,
        ...definition.bodyAllowlist,
        ...(definition.queryAllowlist ?? [])
      ].sort()
    )
    assert.deepEqual([...requestSchema.required].sort(), [...definition.requestRequired].sort())

    const responseSchema = schemas.definitions[definition.responseSchemaId]
    assert.ok(responseSchema, `response schema is missing: ${definition.responseSchemaId}`)
    assert.deepEqual(
      Object.keys(responseProperties(responseSchema)).sort(),
      [...definition.responseAllowlist].sort()
    )
  }

  const mainSource = fs.readFileSync(mainSourcePath, 'utf8')
  assert.match(mainSource, /createPaperclipCoreOperationRegistry/)
  assert.match(mainSource, /coreOperationRegistry/)

  let upstreamCalls = 0
  const projectedRequest = createProjectedPaperclipRequest(() => {
    upstreamCalls += 1
    return { cancel() {}, response: Promise.resolve([]) }
  }, operationRegistry)
  assert.throws(
    () => projectedRequest({ operationId: 'paperclip.embedded.goals.list.v2' }),
    (error) => error?.code === 'UNKNOWN_CORE_OPERATION'
  )
  assert.equal(upstreamCalls, 0, 'Main must reject operations outside the frozen Core set')

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch24-core-operations-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of sourceLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }
    const report = buildCoreCapabilityClosure({ profile, sourceRoot: scratchRoot })
    for (const definition of expectedDefinitions) {
      const matches = report.matches.filter(
        ({ method, pathTemplate }) =>
          method === definition.method && pathTemplate === definition.pathTemplate
      )
      assert.deepEqual(
        matches.map(({ uiAnchor }) => uiAnchor),
        definition.uiAnchors,
        `official UI callsite closure drifted: ${definition.operationId}`
      )
      assert.deepEqual(
        [...new Set(matches.map(({ serverAnchor }) => serverAnchor))],
        [definition.serverAnchor],
        `official server route closure drifted: ${definition.operationId}`
      )
    }
  } finally {
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
