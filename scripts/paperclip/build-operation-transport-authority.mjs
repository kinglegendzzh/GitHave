#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

import { validateOperationCatalog } from './verify-operation-catalog.mjs'
import { loadSourceLock, validateSourceLock } from './verify-source-lock.mjs'

const EPOCH_TWO_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-2.json'
const SOURCE_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const PATCH_BASENAMES = Object.freeze([
  '0001-embedded-policy.patch',
  '0002-embedded-guard.patch',
  '0003-ui-embed-entry.patch',
  '0004-ui-host-adapters.patch',
  '0005-board-chat-policy.patch',
  '0006-executable-plugin-policy.patch',
  '0007-no-auto-workspace-triggers.patch',
  '0008-skill-import-copy.patch'
])
const FACADE_METHODS = new Set([
  'openByteStream',
  'openTerminal',
  'request',
  'subscribeLive',
  'subscribePlugin'
])
const SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema'
const MAX_SCHEMA_DEPTH = 32
const MAX_SCHEMA_PROPERTIES = 256

class OperationAuthorityError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'OperationAuthorityError'
    this.code = code
  }
}

function fail(code, message) {
  throw new OperationAuthorityError(code, message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, keys, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const expected = [...keys].sort(compareCodePoints)
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    fail(code, `${label} has unknown or missing keys`)
  }
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!isPlainObject(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => [key, stableValue(value[key])])
  )
}

function stableJson(value) {
  return `${JSON.stringify(stableValue(value), null, 2)}\n`
}

function resolveWithin(root, relativePath, label) {
  if (
    typeof relativePath !== 'string' ||
    relativePath.length === 0 ||
    relativePath.includes('\0') ||
    relativePath.includes('\\') ||
    path.posix.isAbsolute(relativePath) ||
    /^[A-Za-z]:/.test(relativePath) ||
    path.posix.normalize(relativePath) !== relativePath ||
    relativePath === '..' ||
    relativePath.startsWith('../')
  ) {
    fail('INVALID_AUTHORING_INPUT', `${label} must be a repository-relative POSIX path`)
  }
  const resolvedRoot = path.resolve(root)
  const resolved = path.resolve(resolvedRoot, ...relativePath.split('/'))
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    fail('INVALID_AUTHORING_INPUT', `${label} escaped the repository`)
  }
  return resolved
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.some((argument) => typeof argument !== 'string')) {
    fail('INVALID_AUTHORING_ARGUMENTS', 'Authoring arguments must be strings')
  }
  if (argv.includes('--release') || argv.includes('--mode=release')) {
    fail('INVALID_AUTHORING_ARGUMENTS', 'The authoring generator is forbidden in release mode')
  }
  if (argv.length !== 2 || new Set(argv).size !== argv.length) {
    fail(
      'INVALID_AUTHORING_ARGUMENTS',
      'Use exact --source-lock=epoch-2 and --output-dir arguments'
    )
  }
  const sourceLockArgument = argv.find((argument) => argument.startsWith('--source-lock='))
  const outputArgument = argv.find((argument) => argument.startsWith('--output-dir='))
  const sourceLockPath = sourceLockArgument?.slice('--source-lock='.length)
  const outputDirectory = outputArgument?.slice('--output-dir='.length)
  if (
    sourceLockPath !== EPOCH_TWO_SOURCE_LOCK_PATH ||
    typeof outputDirectory !== 'string' ||
    outputDirectory.length === 0 ||
    !path.isAbsolute(outputDirectory)
  ) {
    fail('INVALID_AUTHORING_ARGUMENTS', 'Authoring inputs are not exact')
  }
  return { outputDirectory, sourceLockPath }
}

export function loadLockedAuthoringInputs({ repositoryRoot, sourceLockPath } = {}) {
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    sourceLockPath !== EPOCH_TWO_SOURCE_LOCK_PATH
  ) {
    fail('INVALID_AUTHORING_INPUT', 'Only the fixed epoch-2 source lock is accepted')
  }
  const root = path.resolve(repositoryRoot)
  const absoluteLockPath = resolveWithin(root, sourceLockPath, 'sourceLockPath')
  let lockStats
  try {
    lockStats = fs.lstatSync(absoluteLockPath)
  } catch {
    fail('INVALID_AUTHORING_INPUT', 'Epoch-2 source lock is unavailable')
  }
  if (!lockStats.isFile() || lockStats.isSymbolicLink()) {
    fail('INVALID_AUTHORING_INPUT', 'Epoch-2 source lock must be a regular file')
  }
  const lock = loadSourceLock(absoluteLockPath)
  if (
    lock.schemaVersion !== 2 ||
    lock.lockEpoch !== 2 ||
    lock.state !== 'patching' ||
    lock.source?.tree !== SOURCE_TREE ||
    !Array.isArray(lock.patches) ||
    lock.patches.length !== PATCH_BASENAMES.length
  ) {
    fail('INVALID_AUTHORING_INPUT', 'Epoch-2 source lock is not at the authoring prefix')
  }

  const actualBasenames = lock.patches.map((record) => path.posix.basename(record.file))
  if (actualBasenames.some((basename, index) => basename !== PATCH_BASENAMES[index])) {
    fail('INVALID_AUTHORING_INPUT', 'Epoch-2 patch prefix is not exact')
  }
  validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot: root,
    sourceLockPath,
    through: PATCH_BASENAMES.at(-1)
  })

  const patches = lock.patches.map((record) => {
    const absolutePath = resolveWithin(root, record.file, 'patch file')
    const stats = fs.lstatSync(absolutePath)
    if (!stats.isFile() || stats.isSymbolicLink()) {
      fail('INVALID_AUTHORING_INPUT', 'Locked patch must be a regular file')
    }
    const bytes = fs.readFileSync(absolutePath)
    if (sha256(bytes) !== record.sha256) {
      fail('INVALID_AUTHORING_INPUT', 'Locked patch bytes drifted')
    }
    return { file: record.file, sha256: record.sha256 }
  })
  return {
    lockEpoch: 2,
    patches,
    pristineDigest: lock.pristine.digest,
    sourceTree: lock.source.tree,
    state: lock.state
  }
}

function propertyName(node) {
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text
  return null
}

function objectProperty(objectLiteral, name) {
  return objectLiteral.properties.find(
    (property) =>
      ts.isPropertyAssignment(property) && propertyName(property.name) === name
  )
}

export function collectLiteralOperationCallsites(embeddedSources) {
  if (!isPlainObject(embeddedSources) || Object.keys(embeddedSources).length === 0) {
    fail('UNSAFE_EMBEDDED_AUTHORITY', 'Embedded sources must be a non-empty closed map')
  }
  const callsites = []
  for (const relativePath of Object.keys(embeddedSources).sort(compareCodePoints)) {
    const source = embeddedSources[relativePath]
    if (typeof source !== 'string' || source.length === 0) {
      fail('UNSAFE_EMBEDDED_AUTHORITY', 'Embedded source must be non-empty text')
    }
    const sourceFile = ts.createSourceFile(
      relativePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      relativePath.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'fetch'
      ) {
        fail('UNSAFE_EMBEDDED_AUTHORITY', `fetch authority is forbidden in ${relativePath}`)
      }
      if (
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ['EventSource', 'WebSocket'].includes(node.expression.text)
      ) {
        fail(
          'UNSAFE_EMBEDDED_AUTHORITY',
          `${node.expression.text} authority is forbidden in ${relativePath}`
        )
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'transport' &&
        FACADE_METHODS.has(node.expression.name.text)
      ) {
        const input = node.arguments[0]
        if (!input || !ts.isObjectLiteralExpression(input)) {
          fail('UNSAFE_EMBEDDED_AUTHORITY', 'Transport facade input must be an object literal')
        }
        const operationProperty = objectProperty(input, 'operationId')
        if (
          !operationProperty ||
          !ts.isPropertyAssignment(operationProperty) ||
          !ts.isStringLiteralLike(operationProperty.initializer)
        ) {
          fail('UNSAFE_EMBEDDED_AUTHORITY', 'Transport facade operationId must be literal')
        }
        const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
        callsites.push({
          capabilityMethod: `transport.${node.expression.name.text}`,
          column: position.character + 1,
          file: relativePath,
          line: position.line + 1,
          operationId: operationProperty.initializer.text
        })
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
  if (callsites.length === 0) {
    fail('UNSAFE_EMBEDDED_AUTHORITY', 'Embedded operation collection returned zero')
  }
  const operationIds = callsites.map((callsite) => callsite.operationId)
  if (new Set(operationIds).size !== operationIds.length) {
    fail('UNSAFE_EMBEDDED_AUTHORITY', 'Embedded operation IDs must have one literal callsite')
  }
  return callsites
}

function assertAllowedSchemaKeys(schema, allowed, label) {
  const keys = Object.keys(schema)
  if (keys.some((key) => !allowed.has(key))) {
    fail('OPEN_OPERATION_SCHEMA', `${label} contains an unsupported or open keyword`)
  }
}

function validateSchema(schema, label, depth) {
  if (!isPlainObject(schema) || depth > MAX_SCHEMA_DEPTH) {
    fail('OPEN_OPERATION_SCHEMA', `${label} is open or exceeds maximum depth`)
  }
  if ('$ref' in schema || 'anyOf' in schema || 'allOf' in schema) {
    fail('OPEN_OPERATION_SCHEMA', `${label} uses unresolved or open composition`)
  }
  if ('oneOf' in schema) {
    if (
      Object.keys(schema).length !== 1 ||
      !Array.isArray(schema.oneOf) ||
      schema.oneOf.length < 2 ||
      schema.oneOf.length > 4
    ) {
      fail('OPEN_OPERATION_SCHEMA', `${label} closed union is invalid`)
    }
    const variants = new Set()
    for (const [index, child] of schema.oneOf.entries()) {
      validateSchema(child, `${label}.oneOf.${index}`, depth + 1)
      const canonical = JSON.stringify(stableValue(child))
      if (variants.has(canonical)) {
        fail('OPEN_OPERATION_SCHEMA', `${label} closed union has duplicate variants`)
      }
      variants.add(canonical)
    }
    return
  }
  if (typeof schema.type !== 'string') {
    fail('OPEN_OPERATION_SCHEMA', `${label} must declare one exact JSON type`)
  }
  if (schema.type === 'object') {
    assertAllowedSchemaKeys(
      schema,
      new Set(['additionalProperties', 'maxProperties', 'minProperties', 'properties', 'required', 'type']),
      label
    )
    if (
      schema.additionalProperties !== false ||
      !isPlainObject(schema.properties) ||
      !Array.isArray(schema.required) ||
      Object.keys(schema.properties).length > MAX_SCHEMA_PROPERTIES ||
      new Set(schema.required).size !== schema.required.length ||
      schema.required.some((key) => !Object.hasOwn(schema.properties, key))
    ) {
      fail('OPEN_OPERATION_SCHEMA', `${label} object is not closed`)
    }
    for (const [key, child] of Object.entries(schema.properties)) {
      validateSchema(child, `${label}.properties.${key}`, depth + 1)
    }
    return
  }
  if (schema.type === 'string') {
    assertAllowedSchemaKeys(
      schema,
      new Set(['const', 'enum', 'format', 'maxLength', 'minLength', 'pattern', 'type']),
      label
    )
    const boundedEnum =
      Array.isArray(schema.enum) &&
      schema.enum.length > 0 &&
      schema.enum.length <= 256 &&
      schema.enum.every((value) => typeof value === 'string' && value.length <= 1024)
    const boundedConst = typeof schema.const === 'string' && schema.const.length <= 1024
    if (
      !boundedEnum &&
      !boundedConst &&
      (!Number.isSafeInteger(schema.maxLength) || schema.maxLength < 0 || schema.maxLength > 1_048_576)
    ) {
      fail('OPEN_OPERATION_SCHEMA', `${label} string is unbounded`)
    }
    if (
      schema.minLength !== undefined &&
      (!Number.isSafeInteger(schema.minLength) || schema.minLength < 0)
    ) {
      fail('OPEN_OPERATION_SCHEMA', `${label} minimum string length is invalid`)
    }
    return
  }
  if (schema.type === 'array') {
    assertAllowedSchemaKeys(schema, new Set(['items', 'maxItems', 'minItems', 'type', 'uniqueItems']), label)
    if (
      !Number.isSafeInteger(schema.maxItems) ||
      schema.maxItems < 0 ||
      schema.maxItems > 65_536 ||
      !isPlainObject(schema.items)
    ) {
      fail('OPEN_OPERATION_SCHEMA', `${label} array is unbounded`)
    }
    validateSchema(schema.items, `${label}.items`, depth + 1)
    return
  }
  if (schema.type === 'integer' || schema.type === 'number') {
    assertAllowedSchemaKeys(
      schema,
      new Set(['exclusiveMaximum', 'exclusiveMinimum', 'maximum', 'minimum', 'multipleOf', 'type']),
      label
    )
    if (!Number.isFinite(schema.minimum) || !Number.isFinite(schema.maximum)) {
      fail('OPEN_OPERATION_SCHEMA', `${label} number is unbounded`)
    }
    return
  }
  if (schema.type === 'boolean' || schema.type === 'null') {
    assertAllowedSchemaKeys(schema, new Set(['const', 'type']), label)
    return
  }
  fail('OPEN_OPERATION_SCHEMA', `${label} uses an unknown JSON type`)
}

export function validateClosedSchemaDefinition(schema, schemaId) {
  if (typeof schemaId !== 'string' || !/^[a-z0-9][a-z0-9._-]*\.v[1-9][0-9]*$/.test(schemaId)) {
    fail('OPEN_OPERATION_SCHEMA', 'Schema ID must be exact and versioned')
  }
  validateSchema(schema, schemaId, 0)
  return true
}

function renderGeneratedPatch(catalog) {
  const target = 'ui/src/embed/locked-operation-authority.generated.ts'
  const sourceLines = [
    'export const LOCKED_OPERATION_AUTHORITY = Object.freeze([',
    ...catalog.operations.map(
      (operation) =>
        `  Object.freeze({ operationId: ${JSON.stringify(operation.operationId)}, capabilityMethod: ${JSON.stringify(operation.capabilityMethod)} }),`
    ),
    '] as const)',
    ''
  ]
  return [
    `diff --git a/${target} b/${target}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${target}`,
    `@@ -0,0 +1,${sourceLines.length} @@`,
    ...sourceLines.map((line) => `+${line}`),
    ''
  ].join('\n')
}

function assertEmptyOutputDirectory(outputDirectory) {
  if (typeof outputDirectory !== 'string' || !path.isAbsolute(outputDirectory)) {
    fail('INVALID_AUTHORING_INPUT', 'Output directory must be an explicit absolute path')
  }
  let stats
  let entries
  try {
    stats = fs.lstatSync(outputDirectory)
    entries = fs.readdirSync(outputDirectory)
  } catch {
    fail('INVALID_AUTHORING_INPUT', 'Output directory must already exist')
  }
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    fail('INVALID_AUTHORING_INPUT', 'Output directory must be a real directory')
  }
  if (entries.length !== 0) {
    fail('AUTHORING_OUTPUT_NOT_EMPTY', 'Output directory must be empty')
  }
}

function validateServerHandlers(serverHandlers, operationsById) {
  if (!Array.isArray(serverHandlers) || serverHandlers.length === 0) {
    fail('AUTHORING_COVERAGE_MISMATCH', 'Server handler facts must not be empty')
  }
  const handlerIds = new Set()
  for (const handler of serverHandlers) {
    exactKeys(
      handler,
      ['operationId', 'sourceAnchorId'],
      'AUTHORING_COVERAGE_MISMATCH',
      'server handler'
    )
    const operation = operationsById.get(handler.operationId)
    if (
      !operation ||
      operation.sourceAnchorId !== handler.sourceAnchorId ||
      handlerIds.has(handler.operationId)
    ) {
      fail('AUTHORING_COVERAGE_MISMATCH', 'Server handler coverage is not exact')
    }
    handlerIds.add(handler.operationId)
  }
  if (handlerIds.size !== operationsById.size) {
    fail('AUTHORING_COVERAGE_MISMATCH', 'A catalog operation has no server handler')
  }
}

export function buildOperationTransportAuthority({
  catalog,
  definitions,
  embeddedSources,
  outputDirectory,
  serverHandlers,
  sourceTree
} = {}) {
  assertEmptyOutputDirectory(outputDirectory)
  if (sourceTree !== SOURCE_TREE || catalog?.sourceTree !== SOURCE_TREE) {
    fail('INVALID_AUTHORING_INPUT', 'Candidate source tree is not exact')
  }
  let catalogReport
  try {
    catalogReport = validateOperationCatalog(catalog, {
      expectedProtocolVersion: 1,
      expectedSourceTree: SOURCE_TREE
    })
  } catch (error) {
    fail('INVALID_AUTHORING_INPUT', error instanceof Error ? error.message : String(error))
  }
  if (catalog.catalogVersion !== 2 || catalog.operations.length === 0) {
    fail('INVALID_AUTHORING_INPUT', 'Candidate catalog must be non-empty version 2')
  }
  if (!isPlainObject(definitions) || Object.keys(definitions).length === 0) {
    fail('OPEN_OPERATION_SCHEMA', 'Candidate schema definitions must not be empty')
  }

  const expectedSchemaIds = new Set()
  for (const operation of catalog.operations) {
    expectedSchemaIds.add(operation.requestSchemaId)
    if (operation.responseSchemaId !== null) expectedSchemaIds.add(operation.responseSchemaId)
    if (operation.eventSchemaId !== null) expectedSchemaIds.add(operation.eventSchemaId)
  }
  const actualSchemaIds = Object.keys(definitions)
  if (
    actualSchemaIds.length !== expectedSchemaIds.size ||
    actualSchemaIds.some((schemaId) => !expectedSchemaIds.has(schemaId))
  ) {
    fail('OPEN_OPERATION_SCHEMA', 'Schema definitions must exactly cover catalog schema IDs')
  }
  for (const schemaId of actualSchemaIds) {
    validateClosedSchemaDefinition(definitions[schemaId], schemaId)
  }

  const callsites = collectLiteralOperationCallsites(embeddedSources)
  const operationsById = new Map(
    catalog.operations.map((operation) => [operation.operationId, operation])
  )
  if (
    callsites.length !== operationsById.size ||
    callsites.some(
      (callsite) =>
        operationsById.get(callsite.operationId)?.capabilityMethod !== callsite.capabilityMethod
    )
  ) {
    fail('AUTHORING_COVERAGE_MISMATCH', 'Literal callsite coverage is not exact')
  }
  validateServerHandlers(serverHandlers, operationsById)

  const patchText = renderGeneratedPatch(catalog)
  const registry = {
    schemaVersion: 1,
    catalogVersion: 2,
    protocolVersion: 1,
    sourceTree: SOURCE_TREE,
    dialect: SCHEMA_DIALECT,
    definitions
  }
  const catalogText = stableJson(catalog)
  const registryText = stableJson(registry)
  const artifacts = {
    catalog: {
      path: 'paperclip-transport-operations.json',
      sha256: sha256(catalogText)
    },
    patch: {
      path: '1001-locked-operation-transport.patch',
      sha256: sha256(patchText)
    },
    schemaRegistry: {
      path: 'paperclip-transport-schemas.json',
      sha256: sha256(registryText)
    }
  }
  const report = {
    artifacts,
    callsiteCount: callsites.length,
    catalogVersion: catalogReport.catalogVersion,
    operationCount: catalog.operations.length,
    schemaDefinitionCount: actualSchemaIds.length,
    schemaVersion: 1,
    sourceTree: SOURCE_TREE,
    status: 'candidate'
  }

  fs.writeFileSync(path.join(outputDirectory, artifacts.patch.path), patchText, {
    encoding: 'utf8',
    flag: 'wx'
  })
  fs.writeFileSync(path.join(outputDirectory, artifacts.catalog.path), catalogText, {
    encoding: 'utf8',
    flag: 'wx'
  })
  fs.writeFileSync(path.join(outputDirectory, artifacts.schemaRegistry.path), registryText, {
    encoding: 'utf8',
    flag: 'wx'
  })
  fs.writeFileSync(path.join(outputDirectory, 'authority-report.json'), stableJson(report), {
    encoding: 'utf8',
    flag: 'wx'
  })
  return report
}

function isMainModule() {
  return (
    typeof process.argv[1] === 'string' &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  )
}

if (isMainModule()) {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  try {
    const selection = parseArguments(process.argv.slice(2))
    const inputs = loadLockedAuthoringInputs({ repositoryRoot, ...selection })
    process.stdout.write(
      `${JSON.stringify({ schemaVersion: 1, status: 'inputs_verified', ...inputs })}\n`
    )
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        code: error?.code ?? 'OPERATION_AUTHORITY_AUTHORING_FAILED',
        message: error instanceof Error ? error.message : String(error),
        schemaVersion: 1,
        status: 'fail'
      })}\n`
    )
    process.exitCode = 1
  }
}
