import { createHash } from 'node:crypto'

const LOCKED_PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const LOCKED_PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'

const FORBIDDEN_PUBLIC_FIELDS = new Set([
  'absolutepath',
  'challengeid',
  'channel',
  'clicknonce',
  'command',
  'cwd',
  'env',
  'executable',
  'nonce',
  'path',
  'port',
  'root',
  'shell',
  'token',
  'url'
])

const REQUIRED_BINDINGS = Object.freeze([
  'owner',
  'webContentsId',
  'tabId',
  'intent',
  'instanceId',
  'generation',
  'expiry'
])

const SHELL_METHODS = Object.freeze([
  Object.freeze(['mount', 'githave-paperclip-shell:mount', 'renderer-to-main', 'invoke']),
  Object.freeze(['navigate', 'githave-paperclip-shell:navigate', 'renderer-to-main', 'invoke']),
  Object.freeze(['setTheme', 'githave-paperclip-shell:set-theme', 'renderer-to-main', 'invoke']),
  Object.freeze(['setLocale', 'githave-paperclip-shell:set-locale', 'renderer-to-main', 'invoke']),
  Object.freeze(['dispose', 'githave-paperclip-shell:dispose', 'renderer-to-main', 'invoke']),
  Object.freeze(['onHostIntent', 'githave-paperclip-shell:host-intent', 'main-to-renderer', 'subscription']),
  Object.freeze(['ackHostIntent', 'githave-paperclip-shell:host-intent-ack', 'renderer-to-main', 'invoke']),
  Object.freeze(['redeemLaunchGrant', 'githave-paperclip-shell:launch-grant-redeem', 'renderer-to-main', 'invoke'])
])

const RESOURCE_METHODS = Object.freeze([
  Object.freeze(['onTerminalEvent', 'githave-paperclip-resource:terminal-event', 'main-to-renderer', 'subscription']),
  Object.freeze(['writeTerminal', 'githave-paperclip-resource:terminal-write', 'renderer-to-main', 'invoke']),
  Object.freeze(['resizeTerminal', 'githave-paperclip-resource:terminal-resize', 'renderer-to-main', 'invoke']),
  Object.freeze(['listFiles', 'githave-paperclip-resource:file-list', 'renderer-to-main', 'invoke']),
  Object.freeze(['readFileChunk', 'githave-paperclip-resource:file-read-chunk', 'renderer-to-main', 'invoke']),
  Object.freeze(['getReviewDocument', 'githave-paperclip-resource:review-document', 'renderer-to-main', 'invoke']),
  Object.freeze(['closeSession', 'githave-paperclip-resource:session-close', 'renderer-to-main', 'invoke'])
])

const INTERNAL_CHANNELS = Object.freeze([
  Object.freeze([
    'githave-paperclip-activation:nonce',
    'main-to-preload',
    'paperclip.internal.activation-challenge.v1'
  ]),
  Object.freeze([
    'githave-paperclip-activation:redeem',
    'preload-to-main',
    'paperclip.internal.activation-redeem.v1'
  ])
])

const CAPABILITY_METHODS = new Set([
  'transport.request',
  'transport.openByteStream',
  'transport.subscribeLive',
  'transport.subscribePlugin',
  'transport.openTerminal'
])
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const SIDE_EFFECTS = new Set(['read_only', 'mutating'])
const STREAM_MODES = new Set(['none', 'sse', 'byte-stream', 'websocket'])
const DISABLED_SURFACES = new Set(['ui-callsite', 'server-route'])
const DISABLED_REASONS = new Set([
  'disabled_by_embedded_policy',
  'not_embedded_enabled',
  'unreachable_after_patch',
  'unsupported_embedded_surface'
])

const METHOD_KEYS = Object.freeze([
  'channel',
  'direction',
  'eventSchemaId',
  'invocation',
  'key',
  'maxEventBytes',
  'maxRequestBytes',
  'maxResultBytes',
  'requestSchemaId',
  'resultSchemaId'
])

const OPERATION_KEYS = Object.freeze([
  'actorScopes',
  'capabilityMethod',
  'eventSchemaId',
  'idBindings',
  'initialCreditBytes',
  'mainTarget',
  'maxFrameBytes',
  'maxRequestBytes',
  'maxResponseBytes',
  'operationId',
  'requestSchemaId',
  'responseSchemaId',
  'sideEffect',
  'sourceAnchorId',
  'stream',
  'timeoutMs'
])

const UI_FACT_KEYS = Object.freeze([
  'actorScopes',
  'capabilityMethod',
  'eventSchemaId',
  'initialCreditBytes',
  'maxFrameBytes',
  'maxRequestBytes',
  'maxResponseBytes',
  'operationId',
  'requestSchemaId',
  'responseSchemaId',
  'sideEffect',
  'sourceAnchorId',
  'stream',
  'timeoutMs'
])

const SERVER_FACT_KEYS = Object.freeze([
  ...UI_FACT_KEYS,
  'method',
  'pathTemplate'
].sort())

class FutureContractError extends Error {
  constructor(code) {
    super(code)
    this.name = 'FutureContractError'
    this.code = code
  }
}

function fail(code) {
  throw new FutureContractError(code)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected, code = 'INVALID_KEYS') {
  if (!isPlainObject(value)) fail(code)
  const keys = Reflect.ownKeys(value)
  if (keys.some((key) => typeof key !== 'string')) fail(code)
  const actual = [...keys].sort()
  const sortedExpected = [...expected].sort()
  if (
    actual.length !== sortedExpected.length ||
    actual.some((key, index) => key !== sortedExpected[index])
  ) fail(code)
}

function boundedString(value, maximum = 256, code = 'INVALID_STRING') {
  if (typeof value !== 'string' || value.length === 0 || value.length > maximum) fail(code)
  return value
}

function boundedInteger(value, minimum, maximum, code = 'INVALID_INTEGER') {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) fail(code)
  return value
}

function exactArray(value, expected, code = 'INVALID_ARRAY') {
  if (
    !Array.isArray(value) ||
    value.length !== expected.length ||
    value.some((entry, index) => entry !== expected[index])
  ) fail(code)
}

function uniqueStrings(value, options = {}) {
  const {
    allowEmpty = false,
    maximum = 256,
    pattern,
    code = 'INVALID_STRING_ARRAY'
  } = options
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) fail(code)
  const seen = new Set()
  for (const entry of value) {
    boundedString(entry, maximum, code)
    if ((pattern && !pattern.test(entry)) || seen.has(entry)) fail(code)
    seen.add(entry)
  }
  return value
}

function canonicalize(value, stack = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) fail('INVALID_CANONICAL_VALUE')
    return value
  }
  if (typeof value !== 'object' || stack.has(value)) fail('INVALID_CANONICAL_VALUE')
  stack.add(value)
  let result
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) fail('INVALID_CANONICAL_VALUE')
    result = value.map((entry) => canonicalize(entry, stack))
  } else {
    if (!isPlainObject(value)) fail('INVALID_CANONICAL_VALUE')
    const keys = Reflect.ownKeys(value)
    if (keys.some((key) => typeof key !== 'string')) fail('INVALID_CANONICAL_VALUE')
    result = {}
    for (const key of [...keys].sort()) {
      if (value[key] === undefined) fail('INVALID_CANONICAL_VALUE')
      result[key] = canonicalize(value[key], stack)
    }
  }
  stack.delete(value)
  return result
}

export function digestCanonicalJson(value) {
  const bytes = JSON.stringify(canonicalize(value))
  return createHash('sha256').update(bytes, 'utf8').digest('hex')
}

function schemaId(value, code = 'INVALID_SCHEMA_ID') {
  boundedString(value, 256, code)
  if (!/^[a-z][a-z0-9.-]*\.v[1-9][0-9]*$/.test(value)) fail(code)
  return value
}

function validatePropertySchema(schema, referencedSchemaIds, publicSchema, depth = 0) {
  if (depth > 32 || !isPlainObject(schema)) fail('INVALID_SURFACE_SCHEMA')
  if (Object.hasOwn(schema, 'oneOf')) {
    exactKeys(schema, ['oneOf'], 'INVALID_SURFACE_SCHEMA')
    uniqueStrings(schema.oneOf, {
      maximum: 256,
      pattern: /^[a-z][a-z0-9.-]*\.v[1-9][0-9]*$/,
      code: 'INVALID_SURFACE_SCHEMA'
    })
    for (const entry of schema.oneOf) referencedSchemaIds.add(entry)
    return
  }

  if (schema.type === 'object') {
    exactKeys(
      schema,
      ['additionalProperties', 'properties', 'required', 'type'],
      'INVALID_SURFACE_SCHEMA'
    )
    if (schema.additionalProperties !== false || !isPlainObject(schema.properties)) {
      fail('OPEN_SURFACE_SCHEMA')
    }
    uniqueStrings(schema.required, {
      allowEmpty: true,
      maximum: 128,
      pattern: /^[A-Za-z][A-Za-z0-9]*$/,
      code: 'INVALID_SURFACE_SCHEMA'
    })
    const propertyNames = Reflect.ownKeys(schema.properties)
    if (propertyNames.some((key) => typeof key !== 'string')) fail('INVALID_SURFACE_SCHEMA')
    for (const required of schema.required) {
      if (!Object.hasOwn(schema.properties, required)) fail('INVALID_SURFACE_SCHEMA')
    }
    for (const propertyName of propertyNames) {
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(propertyName)) fail('INVALID_SURFACE_SCHEMA')
      if (publicSchema && FORBIDDEN_PUBLIC_FIELDS.has(propertyName.toLowerCase())) {
        fail('PUBLIC_AUTHORITY_FIELD')
      }
      validatePropertySchema(
        schema.properties[propertyName],
        referencedSchemaIds,
        publicSchema,
        depth + 1
      )
    }
    return
  }

  if (schema.type === 'string') {
    const expected = Object.hasOwn(schema, 'enum')
      ? ['enum', 'maxLength', 'type']
      : ['maxLength', 'type']
    exactKeys(schema, expected, 'INVALID_SURFACE_SCHEMA')
    boundedInteger(schema.maxLength, 1, 1048576, 'INVALID_SURFACE_SCHEMA')
    if (Object.hasOwn(schema, 'enum')) {
      uniqueStrings(schema.enum, {
        maximum: schema.maxLength,
        code: 'INVALID_SURFACE_SCHEMA'
      })
    }
    return
  }

  if (schema.type === 'integer') {
    exactKeys(schema, ['maximum', 'minimum', 'type'], 'INVALID_SURFACE_SCHEMA')
    if (
      !Number.isSafeInteger(schema.minimum) ||
      !Number.isSafeInteger(schema.maximum) ||
      schema.minimum > schema.maximum
    ) fail('INVALID_SURFACE_SCHEMA')
    return
  }

  if (schema.type === 'boolean') {
    exactKeys(schema, ['type'], 'INVALID_SURFACE_SCHEMA')
    return
  }

  if (schema.type === 'array') {
    exactKeys(schema, ['items', 'maxItems', 'type'], 'INVALID_SURFACE_SCHEMA')
    boundedInteger(schema.maxItems, 0, 65536, 'INVALID_SURFACE_SCHEMA')
    validatePropertySchema(schema.items, referencedSchemaIds, publicSchema, depth + 1)
    return
  }

  fail('INVALID_SURFACE_SCHEMA')
}

function expectedMethod(surface, tuple) {
  const [key, channel, direction, invocation] = tuple
  const slug = key.replace(/[A-Z]/g, (value) => `-${value.toLowerCase()}`)
  const prefix = `paperclip.${surface}.${slug}`
  return {
    key,
    channel,
    direction,
    invocation,
    requestSchemaId: `${prefix}.request.v1`,
    resultSchemaId: invocation === 'invoke' ? `${prefix}.result.v1` : null,
    eventSchemaId: invocation === 'subscription' ? `${prefix}.event.v1` : null
  }
}

function validateMethod(method, expected, schemas, referencedSchemaIds) {
  exactKeys(method, METHOD_KEYS, 'INVALID_SURFACE_METHOD_KEYS')
  for (const field of [
    'key', 'channel', 'direction', 'invocation', 'requestSchemaId',
    'resultSchemaId', 'eventSchemaId'
  ]) {
    if (method[field] !== expected[field]) fail('INVALID_SURFACE_METHOD')
  }
  boundedInteger(method.maxRequestBytes, 1, 1048576, 'INVALID_SURFACE_LIMIT')
  if (method.invocation === 'invoke') {
    boundedInteger(method.maxResultBytes, 1, 1048576, 'INVALID_SURFACE_LIMIT')
    if (method.maxEventBytes !== 0) fail('INVALID_SURFACE_LIMIT')
  } else {
    if (method.maxResultBytes !== 0) fail('INVALID_SURFACE_LIMIT')
    boundedInteger(method.maxEventBytes, 1, 1048576, 'INVALID_SURFACE_LIMIT')
  }
  for (const id of [method.requestSchemaId, method.resultSchemaId, method.eventSchemaId]) {
    if (id === null) continue
    schemaId(id)
    if (!Object.hasOwn(schemas, id)) fail('MISSING_SURFACE_SCHEMA')
    referencedSchemaIds.add(id)
  }
}

function validateSessionBinding(binding, globalName) {
  exactKeys(
    binding,
    ['authority', 'opaqueIdField', 'requiredBindings'],
    'INVALID_SESSION_BINDING'
  )
  const expected = globalName === 'githavePaperclipShell'
    ? ['main-grant-ledger', 'launchGrantId']
    : ['main-resource-session-ledger', 'resourceSessionId']
  if (binding.authority !== expected[0] || binding.opaqueIdField !== expected[1]) {
    fail('INVALID_SESSION_BINDING')
  }
  exactArray(binding.requiredBindings, REQUIRED_BINDINGS, 'INVALID_SESSION_BINDING')
}

function schemaProperties(schemas, schemaIdValue) {
  const schema = schemas[schemaIdValue]
  if (!isPlainObject(schema) || schema.type !== 'object') fail('INVALID_RESOURCE_SCHEMA')
  return {
    properties: Object.keys(schema.properties).sort(),
    required: [...schema.required].sort()
  }
}

function validateResourceRequestShapes(methods, schemas) {
  const byKey = new Map(methods.map((entry) => [entry.key, entry]))
  const expected = new Map([
    ['onTerminalEvent', [['resourceSessionId'], ['resourceSessionId']]],
    ['writeTerminal', [['data', 'resourceSessionId'], ['data', 'resourceSessionId']]],
    ['resizeTerminal', [['cols', 'resourceSessionId', 'rows'], ['cols', 'resourceSessionId', 'rows']]],
    ['listFiles', [['cursor', 'fileEntryId', 'limit', 'resourceSessionId'], ['resourceSessionId']]],
    ['readFileChunk', [
      ['fileEntryId', 'limit', 'offset', 'resourceSessionId'],
      ['fileEntryId', 'limit', 'offset', 'resourceSessionId']
    ]],
    ['getReviewDocument', [['resourceSessionId'], ['resourceSessionId']]],
    ['closeSession', [['resourceSessionId'], ['resourceSessionId']]]
  ])
  for (const [key, [properties, required]] of expected) {
    const method = byKey.get(key)
    if (!method) fail('MISSING_RESOURCE_METHOD')
    const actual = schemaProperties(schemas, method.requestSchemaId)
    exactArray(actual.properties, properties, 'INVALID_RESOURCE_SCHEMA')
    exactArray(actual.required, required, 'INVALID_RESOURCE_SCHEMA')
  }

  const terminalMethod = byKey.get('onTerminalEvent')
  const terminalUnion = schemas[terminalMethod.eventSchemaId]
  exactKeys(terminalUnion, ['oneOf'], 'INVALID_TERMINAL_EVENT_SCHEMA')
  exactArray(terminalUnion.oneOf, [
    'paperclip.resources.terminal-data.event.v1',
    'paperclip.resources.terminal-exit.event.v1'
  ], 'INVALID_TERMINAL_EVENT_SCHEMA')
  const data = schemaProperties(schemas, terminalUnion.oneOf[0])
  exactArray(
    data.required,
    ['data', 'eventSequence', 'resourceSessionId', 'type'],
    'INVALID_TERMINAL_EVENT_SCHEMA'
  )
  exactArray(data.properties, data.required, 'INVALID_TERMINAL_EVENT_SCHEMA')
  const exit = schemaProperties(schemas, terminalUnion.oneOf[1])
  exactArray(
    exit.required,
    ['eventSequence', 'exitCode', 'resourceSessionId', 'signal', 'type'],
    'INVALID_TERMINAL_EVENT_SCHEMA'
  )
  exactArray(exit.properties, exit.required, 'INVALID_TERMINAL_EVENT_SCHEMA')
}

export function validateFutureSurfaceContract(manifest) {
  exactKeys(
    manifest,
    ['globals', 'internalChannels', 'protocolVersion', 'schemaVersion', 'schemas', 'surfacePhase'],
    'INVALID_SURFACE_ROOT'
  )
  if (manifest.schemaVersion !== 1 || manifest.protocolVersion !== 1) {
    fail('INVALID_SURFACE_VERSION')
  }
  if (manifest.surfacePhase !== 'shell' && manifest.surfacePhase !== 'resources') {
    fail('INVALID_SURFACE_PHASE')
  }
  if (!isPlainObject(manifest.schemas)) fail('INVALID_SURFACE_SCHEMAS')
  const schemaNames = Reflect.ownKeys(manifest.schemas)
  if (schemaNames.some((key) => typeof key !== 'string') || schemaNames.length === 0) {
    fail('INVALID_SURFACE_SCHEMAS')
  }

  const expectedGlobals = manifest.surfacePhase === 'shell'
    ? ['githavePaperclipShell']
    : ['githavePaperclipShell', 'githavePaperclipResources']
  if (!Array.isArray(manifest.globals) || manifest.globals.length !== expectedGlobals.length) {
    fail('INVALID_SURFACE_GLOBALS')
  }
  const referencedSchemaIds = new Set()
  for (let index = 0; index < expectedGlobals.length; index += 1) {
    const global = manifest.globals[index]
    const expectedSurfaceVersion = global.globalName === 'githavePaperclipShell' ? 2 : 1
    exactKeys(
      global,
      ['globalName', 'methods', 'paperclipWorld', 'sessionBinding', 'surfaceVersion'],
      'INVALID_SURFACE_GLOBAL'
    )
    if (
      global.globalName !== expectedGlobals[index] ||
      global.surfaceVersion !== expectedSurfaceVersion ||
      global.paperclipWorld !== 'forbidden'
    ) fail('INVALID_SURFACE_GLOBAL')
    validateSessionBinding(global.sessionBinding, global.globalName)
    const tuples = global.globalName === 'githavePaperclipShell'
      ? SHELL_METHODS
      : RESOURCE_METHODS
    const surface = global.globalName === 'githavePaperclipShell' ? 'shell' : 'resources'
    if (!Array.isArray(global.methods) || global.methods.length !== tuples.length) {
      fail('INVALID_SURFACE_METHODS')
    }
    for (let methodIndex = 0; methodIndex < tuples.length; methodIndex += 1) {
      validateMethod(
        global.methods[methodIndex],
        expectedMethod(surface, tuples[methodIndex]),
        manifest.schemas,
        referencedSchemaIds
      )
    }
    if (global.globalName === 'githavePaperclipResources') {
      validateResourceRequestShapes(global.methods, manifest.schemas)
    }
  }

  if (!Array.isArray(manifest.internalChannels) || manifest.internalChannels.length !== 2) {
    fail('INVALID_INTERNAL_CHANNELS')
  }
  for (let index = 0; index < INTERNAL_CHANNELS.length; index += 1) {
    const channel = manifest.internalChannels[index]
    exactKeys(channel, ['channel', 'direction', 'private', 'schemaId'], 'INVALID_INTERNAL_CHANNEL')
    const expected = INTERNAL_CHANNELS[index]
    if (
      channel.channel !== expected[0] ||
      channel.direction !== expected[1] ||
      channel.schemaId !== expected[2] ||
      channel.private !== true
    ) fail('INVALID_INTERNAL_CHANNEL')
    if (!Object.hasOwn(manifest.schemas, channel.schemaId)) fail('MISSING_SURFACE_SCHEMA')
    referencedSchemaIds.add(channel.schemaId)
  }

  const visited = new Set()
  while (true) {
    const unvisited = [...referencedSchemaIds].find((entry) => !visited.has(entry))
    if (unvisited === undefined) break
    if (!Object.hasOwn(manifest.schemas, unvisited)) fail('MISSING_SURFACE_SCHEMA')
    visited.add(unvisited)
    const publicSchema = !unvisited.startsWith('paperclip.internal.')
    validatePropertySchema(
      manifest.schemas[unvisited],
      referencedSchemaIds,
      publicSchema
    )
  }
  const sortedSchemas = [...schemaNames].sort()
  const sortedReferenced = [...referencedSchemaIds].sort()
  exactArray(sortedSchemas, sortedReferenced, 'ORPHAN_SURFACE_SCHEMA')
  return true
}

function validateMainTarget(mainTarget, idBindings) {
  exactKeys(mainTarget, ['method', 'pathTemplate'], 'INVALID_MAIN_TARGET')
  if (!HTTP_METHODS.has(mainTarget.method)) fail('INVALID_MAIN_TARGET')
  boundedString(mainTarget.pathTemplate, 512, 'INVALID_MAIN_TARGET')
  if (
    !mainTarget.pathTemplate.startsWith('/') ||
    /:\/\/|[?#\\*]|(?:^|\/)\.\.?\//.test(mainTarget.pathTemplate) ||
    !/^\/[A-Za-z0-9._~/{}-]*$/.test(mainTarget.pathTemplate)
  ) fail('INVALID_MAIN_TARGET')
  const placeholders = [...mainTarget.pathTemplate.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)]
    .map((match) => match[1])
  const withoutPlaceholders = mainTarget.pathTemplate.replace(/\{[A-Za-z][A-Za-z0-9]*\}/g, '')
  if (/[{}]/.test(withoutPlaceholders)) fail('INVALID_MAIN_TARGET')
  for (const placeholder of new Set(placeholders)) {
    if (!idBindings.includes(placeholder)) fail('INVALID_ID_BINDINGS')
  }
}

function validateOperation(operation) {
  exactKeys(operation, OPERATION_KEYS, 'INVALID_OPERATION_KEYS')
  boundedString(operation.operationId, 256, 'INVALID_OPERATION_ID')
  if (
    !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+\.v[1-9][0-9]*$/.test(operation.operationId) ||
    /(?:^|[.-])(?:generic|pattern|wildcard|fallback)(?:[.-]|$)/.test(operation.operationId)
  ) fail('INVALID_OPERATION_ID')
  if (!CAPABILITY_METHODS.has(operation.capabilityMethod)) fail('INVALID_CAPABILITY_METHOD')
  schemaId(operation.requestSchemaId)
  if (operation.responseSchemaId !== null) schemaId(operation.responseSchemaId)
  if (operation.eventSchemaId !== null) schemaId(operation.eventSchemaId)
  uniqueStrings(operation.idBindings, {
    allowEmpty: true,
    maximum: 64,
    pattern: /^[A-Za-z][A-Za-z0-9]*$/,
    code: 'INVALID_ID_BINDINGS'
  })
  uniqueStrings(operation.actorScopes, {
    maximum: 128,
    pattern: /^[a-z][a-z0-9.-]*$/,
    code: 'INVALID_ACTOR_SCOPES'
  })
  validateMainTarget(operation.mainTarget, operation.idBindings)
  if (!SIDE_EFFECTS.has(operation.sideEffect)) fail('INVALID_SIDE_EFFECT')
  if (!STREAM_MODES.has(operation.stream)) fail('INVALID_STREAM_MODE')
  boundedInteger(operation.maxRequestBytes, 1, 1048576, 'INVALID_OPERATION_LIMIT')
  boundedInteger(operation.maxResponseBytes, 1, 16777216, 'INVALID_OPERATION_LIMIT')
  boundedInteger(operation.maxFrameBytes, 0, 1048576, 'INVALID_OPERATION_LIMIT')
  boundedInteger(operation.timeoutMs, 1, 300000, 'INVALID_OPERATION_LIMIT')
  boundedInteger(operation.initialCreditBytes, 0, 16777216, 'INVALID_OPERATION_LIMIT')
  boundedString(operation.sourceAnchorId, 256, 'INVALID_SOURCE_ANCHOR')
  if (operation.stream === 'none') {
    if (
      operation.responseSchemaId === null ||
      operation.eventSchemaId !== null ||
      operation.maxFrameBytes !== 0 ||
      operation.initialCreditBytes !== 0
    ) fail('INCONSISTENT_STREAM_CONTRACT')
  } else if (
    operation.responseSchemaId !== null ||
    operation.eventSchemaId === null ||
    operation.maxFrameBytes === 0
  ) {
    fail('INCONSISTENT_STREAM_CONTRACT')
  } else if (
    (operation.stream === 'byte-stream' || operation.stream === 'websocket') &&
    operation.initialCreditBytes === 0
  ) {
    fail('INCONSISTENT_STREAM_CONTRACT')
  }
}

function validateDisabled(disabled) {
  exactKeys(disabled, ['sourceAnchorId', 'stableReason', 'surface'], 'INVALID_DISABLED_ENTRY')
  boundedString(disabled.sourceAnchorId, 256, 'INVALID_SOURCE_ANCHOR')
  if (!DISABLED_SURFACES.has(disabled.surface)) fail('INVALID_DISABLED_SURFACE')
  if (!DISABLED_REASONS.has(disabled.stableReason)) fail('INVALID_DISABLED_REASON')
}

function validateCatalog(catalog) {
  exactKeys(
    catalog,
    ['catalogVersion', 'disabled', 'operations', 'protocolVersion', 'sourceTree'],
    'INVALID_CATALOG_ROOT'
  )
  boundedInteger(catalog.catalogVersion, 1, Number.MAX_SAFE_INTEGER, 'INVALID_CATALOG_VERSION')
  if (catalog.protocolVersion !== 1 || catalog.sourceTree !== LOCKED_PAPERCLIP_TREE) {
    fail('INVALID_CATALOG_IDENTITY')
  }
  if (!Array.isArray(catalog.operations) || catalog.operations.length === 0) {
    fail('EMPTY_OPERATION_CATALOG')
  }
  if (!Array.isArray(catalog.disabled)) fail('INVALID_DISABLED_ENTRIES')
  const operationIds = new Set()
  const operationAnchors = new Set()
  for (const operation of catalog.operations) {
    validateOperation(operation)
    if (operationIds.has(operation.operationId) || operationAnchors.has(operation.sourceAnchorId)) {
      fail('DUPLICATE_OPERATION')
    }
    operationIds.add(operation.operationId)
    operationAnchors.add(operation.sourceAnchorId)
  }
  const disabledKeys = new Set()
  for (const disabled of catalog.disabled) {
    validateDisabled(disabled)
    const key = `${disabled.surface}:${disabled.sourceAnchorId}`
    if (disabledKeys.has(key) || operationAnchors.has(disabled.sourceAnchorId)) {
      fail('DUPLICATE_DISABLED_ENTRY')
    }
    disabledKeys.add(key)
  }
}

function comparableOperation(operation) {
  return {
    operationId: operation.operationId,
    capabilityMethod: operation.capabilityMethod,
    requestSchemaId: operation.requestSchemaId,
    responseSchemaId: operation.responseSchemaId,
    eventSchemaId: operation.eventSchemaId,
    actorScopes: operation.actorScopes,
    sideEffect: operation.sideEffect,
    stream: operation.stream,
    maxRequestBytes: operation.maxRequestBytes,
    maxResponseBytes: operation.maxResponseBytes,
    maxFrameBytes: operation.maxFrameBytes,
    timeoutMs: operation.timeoutMs,
    initialCreditBytes: operation.initialCreditBytes,
    sourceAnchorId: operation.sourceAnchorId
  }
}

function equalCanonical(left, right) {
  return JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right))
}

function validateCoverage(catalog, coverage) {
  exactKeys(
    coverage,
    ['disabled', 'serverRoutes', 'sourceTree', 'uiCallsites'],
    'INVALID_COVERAGE_ROOT'
  )
  if (coverage.sourceTree !== catalog.sourceTree) fail('COVERAGE_TREE_MISMATCH')
  if (
    !Array.isArray(coverage.uiCallsites) ||
    !Array.isArray(coverage.serverRoutes) ||
    !Array.isArray(coverage.disabled) ||
    coverage.uiCallsites.length !== catalog.operations.length ||
    coverage.serverRoutes.length !== catalog.operations.length
  ) fail('INCOMPLETE_OPERATION_COVERAGE')

  for (const operation of catalog.operations) {
    const uiMatches = coverage.uiCallsites.filter(
      (entry) => entry?.operationId === operation.operationId
    )
    const serverMatches = coverage.serverRoutes.filter(
      (entry) => entry?.operationId === operation.operationId
    )
    if (uiMatches.length !== 1 || serverMatches.length !== 1) {
      fail('INCOMPLETE_OPERATION_COVERAGE')
    }
    exactKeys(uiMatches[0], UI_FACT_KEYS, 'INVALID_UI_COVERAGE_FACT')
    exactKeys(serverMatches[0], SERVER_FACT_KEYS, 'INVALID_SERVER_COVERAGE_FACT')
    const expected = comparableOperation(operation)
    if (!equalCanonical(uiMatches[0], expected)) fail('UI_COVERAGE_MISMATCH')
    if (!equalCanonical(serverMatches[0], {
      ...expected,
      method: operation.mainTarget.method,
      pathTemplate: operation.mainTarget.pathTemplate
    })) fail('SERVER_COVERAGE_MISMATCH')
  }

  for (const disabled of coverage.disabled) validateDisabled(disabled)
  if (!equalCanonical(coverage.disabled, catalog.disabled)) fail('DISABLED_COVERAGE_MISMATCH')
}

function validateSourceLock(catalog, coverage, sourceLock) {
  if (!isPlainObject(sourceLock)) fail('MISSING_SOURCE_LOCK')
  for (const key of ['state', 'commit', 'tree', 'operationCatalog']) {
    if (!Object.hasOwn(sourceLock, key)) fail('MISSING_SOURCE_LOCK_IDENTITY')
  }
  if (
    sourceLock.state !== 'complete' ||
    sourceLock.commit !== LOCKED_PAPERCLIP_COMMIT ||
    sourceLock.tree !== catalog.sourceTree
  ) fail('INVALID_SOURCE_LOCK_IDENTITY')
  exactKeys(
    sourceLock.operationCatalog,
    ['canonicalDigest', 'catalogVersion', 'coverageEvidenceDigest'],
    'INVALID_SOURCE_LOCK_CATALOG_BINDING'
  )
  if (
    sourceLock.operationCatalog.catalogVersion !== catalog.catalogVersion ||
    sourceLock.operationCatalog.canonicalDigest !== digestCanonicalJson(catalog) ||
    sourceLock.operationCatalog.coverageEvidenceDigest !== digestCanonicalJson(coverage)
  ) fail('SOURCE_LOCK_DIGEST_MISMATCH')
  for (const digest of [
    sourceLock.operationCatalog.canonicalDigest,
    sourceLock.operationCatalog.coverageEvidenceDigest
  ]) {
    if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)) {
      fail('INVALID_SOURCE_LOCK_DIGEST')
    }
  }
}

export function validateOperationCatalogContract(catalog, input) {
  validateCatalog(catalog)
  exactKeys(input, ['coverage', 'sourceLock'], 'MISSING_CATALOG_EVIDENCE')
  validateCoverage(catalog, input.coverage)
  validateSourceLock(catalog, input.coverage, input.sourceLock)
  return true
}

export { FutureContractError }
