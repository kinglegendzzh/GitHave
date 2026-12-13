const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_MANIFEST_PATH = path.resolve(
  __dirname,
  '../../../config/paperclip-world-capabilities.json'
)

const PROTOCOL_ERROR_CODES = Object.freeze([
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

const SAFE_ERROR_MESSAGES = Object.freeze({
  PROTOCOL_MISMATCH: 'The protocol version is not supported.',
  INVALID_MESSAGE: 'The message is invalid.',
  UNKNOWN_METHOD: 'The capability method is not allowed.',
  INVALID_PAYLOAD: 'The capability payload is invalid.',
  PAYLOAD_TOO_LARGE: 'The port packet exceeds its size limit.',
  DEADLINE_EXCEEDED: 'The request deadline has expired.',
  OWNER_MISMATCH: 'The port owner does not match.',
  INSTANCE_MISMATCH: 'The capability instance does not match.',
  STALE_GENERATION: 'The port generation is stale.',
  SEQUENCE_MISMATCH: 'The port packet sequence is invalid.',
  SEQUENCE_EXHAUSTED: 'The port packet sequence is exhausted.',
  USER_ACTIVATION_REQUIRED: 'A trusted user activation is required.',
  PORT_CLOSED: 'The port is closed.',
  BUNDLE_INTEGRITY_FAILED: 'The bundle integrity check failed.'
})

const FORBIDDEN_AUTHORITY_FIELDS = new Set([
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

const FORBIDDEN_STRUCTURE_FIELDS = new Set(['__proto__', 'constructor', 'prototype'])
const TRANSPORT_METHODS = new Set([
  'transport.openByteStream',
  'transport.openTerminal',
  'transport.request',
  'transport.subscribeLive',
  'transport.subscribePlugin'
])
const COMPILED_OPERATION_AUTHORITIES = new WeakSet()

const VARIANT_KEYS = Object.freeze({
  request: Object.freeze([
    'deadlineMs',
    'generation',
    'instanceId',
    'kind',
    'method',
    'payload',
    'protocolVersion',
    'requestId',
    'sequence'
  ]),
  response: Object.freeze([
    'generation',
    'instanceId',
    'kind',
    'payload',
    'protocolVersion',
    'requestId',
    'sequence',
    'status'
  ]),
  event: Object.freeze([
    'eventId',
    'eventType',
    'generation',
    'instanceId',
    'kind',
    'payload',
    'protocolVersion',
    'sequence'
  ]),
  stream: Object.freeze([
    'frameType',
    'generation',
    'instanceId',
    'kind',
    'payload',
    'protocolVersion',
    'sequence',
    'streamId'
  ]),
  cancel: Object.freeze([
    'generation',
    'instanceId',
    'kind',
    'protocolVersion',
    'reasonCode',
    'requestId',
    'sequence'
  ]),
  credit: Object.freeze([
    'creditBytes',
    'generation',
    'instanceId',
    'kind',
    'protocolVersion',
    'sequence',
    'streamId'
  ])
})

class ProtocolError extends Error {
  constructor(code, options = {}) {
    const safeCode = PROTOCOL_ERROR_CODES.includes(code) ? code : 'INVALID_MESSAGE'
    super(SAFE_ERROR_MESSAGES[safeCode])
    this.name = 'ProtocolError'
    this.code = safeCode
    this.teardown = options.teardown === true
  }
}

function protocolError(code, teardown = false) {
  return new ProtocolError(code, { teardown })
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertPlainObject(value, code = 'INVALID_MESSAGE') {
  if (!isPlainObject(value)) throw protocolError(code)
}

function assertExactKeys(value, expectedKeys, code = 'INVALID_MESSAGE') {
  const keys = Reflect.ownKeys(value)
  if (keys.some((key) => typeof key !== 'string')) throw protocolError(code)
  const actual = [...keys].sort()
  if (actual.length !== expectedKeys.length) throw protocolError(code)
  for (let index = 0; index < expectedKeys.length; index += 1) {
    if (actual[index] !== expectedKeys[index]) throw protocolError(code)
  }
}

function assertSafeStructuredValue(value, seen = new WeakSet(), depth = 0) {
  if (depth > 32) throw protocolError('INVALID_MESSAGE')
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw protocolError('INVALID_MESSAGE')
    return
  }
  if (typeof value !== 'object') throw protocolError('INVALID_MESSAGE')
  if (seen.has(value)) throw protocolError('INVALID_MESSAGE')
  seen.add(value)

  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw protocolError('INVALID_MESSAGE')
    if (Object.getOwnPropertySymbols(value).length > 0) throw protocolError('INVALID_MESSAGE')
    for (const entry of value) assertSafeStructuredValue(entry, seen, depth + 1)
    return
  }

  if (!isPlainObject(value)) throw protocolError('INVALID_MESSAGE')
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') throw protocolError('INVALID_MESSAGE')
    if (FORBIDDEN_STRUCTURE_FIELDS.has(key)) throw protocolError('INVALID_MESSAGE')
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw protocolError('INVALID_MESSAGE')
    assertSafeStructuredValue(descriptor.value, seen, depth + 1)
  }
}

function assertNoAuthorityFields(value) {
  if (Array.isArray(value)) {
    for (const entry of value) assertNoAuthorityFields(entry)
    return
  }
  if (!isPlainObject(value)) return
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_AUTHORITY_FIELDS.has(key.toLowerCase())) {
      throw protocolError('INVALID_MESSAGE')
    }
    assertNoAuthorityFields(child)
  }
}

function assertBoundedString(value, maximum = 128, code = 'INVALID_MESSAGE') {
  if (typeof value !== 'string' || value.length === 0 || value.length > maximum) {
    throw protocolError(code)
  }
}

function utf8ByteLength(value) {
  const source = typeof value === 'string' ? value : JSON.stringify(value)
  return Buffer.byteLength(source, 'utf8')
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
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

const SHA256_ROUND_CONSTANTS = Object.freeze([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

function rotateRight(value, bits) {
  return (value >>> bits) | (value << (32 - bits))
}

function sha256(value) {
  if (typeof value !== 'string') throw protocolError('BUNDLE_INTEGRITY_FAILED')
  const bytes = new TextEncoder().encode(value)
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLength)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const bitLength = bytes.length * 8
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false)
  view.setUint32(paddedLength - 4, bitLength >>> 0, false)

  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ])
  const schedule = new Uint32Array(64)
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      schedule[index] = view.getUint32(offset + index * 4, false)
    }
    for (let index = 16; index < 64; index += 1) {
      const left = schedule[index - 15]
      const right = schedule[index - 2]
      const sigma0 = rotateRight(left, 7) ^ rotateRight(left, 18) ^ (left >>> 3)
      const sigma1 = rotateRight(right, 17) ^ rotateRight(right, 19) ^ (right >>> 10)
      schedule[index] = (schedule[index - 16] + sigma0 + schedule[index - 7] + sigma1) >>> 0
    }

    let a = hash[0]
    let b = hash[1]
    let c = hash[2]
    let d = hash[3]
    let e = hash[4]
    let f = hash[5]
    let g = hash[6]
    let h = hash[7]
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)
      const choice = (e & f) ^ (~e & g)
      const temporary1 = (h + sum1 + choice + SHA256_ROUND_CONSTANTS[index] + schedule[index]) >>> 0
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)
      const majority = (a & b) ^ (a & c) ^ (b & c)
      const temporary2 = (sum0 + majority) >>> 0
      h = g
      g = f
      f = e
      e = (d + temporary1) >>> 0
      d = c
      c = b
      b = a
      a = (temporary1 + temporary2) >>> 0
    }
    hash[0] = (hash[0] + a) >>> 0
    hash[1] = (hash[1] + b) >>> 0
    hash[2] = (hash[2] + c) >>> 0
    hash[3] = (hash[3] + d) >>> 0
    hash[4] = (hash[4] + e) >>> 0
    hash[5] = (hash[5] + f) >>> 0
    hash[6] = (hash[6] + g) >>> 0
    hash[7] = (hash[7] + h) >>> 0
  }
  return [...hash].map((word) => word.toString(16).padStart(8, '0')).join('')
}

function canonicalDocumentDigest(value) {
  return sha256(`${JSON.stringify(stableValue(value))}\n`)
}

function canonicalSourceLockDigest(value) {
  return sha256(JSON.stringify(stableValue(value)))
}

function integrity(condition) {
  if (!condition) throw protocolError('BUNDLE_INTEGRITY_FAILED')
}

function hasExactKeys(value, expectedKeys) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const expected = [...expectedKeys].sort(compareCodePoints)
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

function compiledOperationAuthority({
  catalogDigest,
  definitions,
  enabledOperationIds,
  operations,
  registryDigest,
  sourceLockDigest
}) {
  const compiled = Object.freeze({
    catalogDigest,
    definitions,
    enabledOperationIds,
    operations,
    registryDigest,
    sourceLockDigest
  })
  COMPILED_OPERATION_AUTHORITIES.add(compiled)
  return compiled
}

function compilePublicOperationAuthority(manifest, authority) {
  integrity(hasExactKeys(authority, ['catalog', 'registry']))
  const { catalog, registry } = authority
  integrity(
    hasExactKeys(catalog, [
      'canonicalSha256',
      'catalogVersion',
      'operations',
      'protocolVersion',
      'sourceLockDigest',
      'sourceTree'
    ])
  )
  integrity(hasExactKeys(registry, ['canonicalSha256', 'document']))
  integrity(
    hasExactKeys(registry.document, [
      'catalogVersion',
      'definitions',
      'dialect',
      'protocolVersion',
      'schemaVersion',
      'sourceTree'
    ])
  )
  const document = registry.document
  integrity(isPlainObject(manifest.operationCatalog))
  integrity(isPlainObject(manifest.operationSchemaRegistry))
  integrity(Array.isArray(manifest.operations))
  integrity(Array.isArray(catalog.operations))
  integrity(isPlainObject(document.definitions))

  const registryDigest = canonicalDocumentDigest(document)
  integrity(catalog.canonicalSha256 === manifest.operationCatalog.canonicalSha256)
  integrity(catalog.catalogVersion === manifest.operationCatalog.catalogVersion)
  integrity(catalog.protocolVersion === manifest.protocolVersion)
  integrity(catalog.sourceLockDigest === manifest.operationCatalog.sourceLockDigest)
  integrity(catalog.sourceTree === manifest.operationCatalog.sourceTree)
  integrity(registry.canonicalSha256 === registryDigest)
  integrity(registryDigest === manifest.operationSchemaRegistry.canonicalSha256)
  integrity(document.catalogVersion === catalog.catalogVersion)
  integrity(document.protocolVersion === catalog.protocolVersion)
  integrity(document.schemaVersion === manifest.operationSchemaRegistry.schemaVersion)
  integrity(document.sourceTree === catalog.sourceTree)
  integrity(document.dialect === manifest.operationSchemaRegistry.dialect)

  const operationKeys = [
    'capabilityMethod',
    'eventSchemaId',
    'initialCreditBytes',
    'maxFrameBytes',
    'maxRequestBytes',
    'maxResponseBytes',
    'operationId',
    'requestSchemaId',
    'responseSchemaId',
    'stream',
    'timeoutMs'
  ]
  integrity(catalog.operations.length === manifest.operations.length)
  const operations = new Map()
  catalog.operations.forEach((operation, index) => {
    integrity(hasExactKeys(operation, operationKeys))
    integrity(operation.operationId === manifest.operations[index])
    integrity(!operations.has(operation.operationId))
    integrity(TRANSPORT_METHODS.has(operation.capabilityMethod))
    integrity(typeof operation.requestSchemaId === 'string')
    integrity(Object.hasOwn(document.definitions, operation.requestSchemaId))
    integrity(Number.isSafeInteger(operation.maxRequestBytes) && operation.maxRequestBytes > 0)
    integrity(Number.isSafeInteger(operation.maxResponseBytes) && operation.maxResponseBytes > 0)
    integrity(Number.isSafeInteger(operation.timeoutMs) && operation.timeoutMs > 0)
    if (operation.stream === 'none') {
      integrity(typeof operation.responseSchemaId === 'string')
      integrity(Object.hasOwn(document.definitions, operation.responseSchemaId))
      integrity(operation.eventSchemaId === null)
      integrity(operation.maxFrameBytes === 0)
      integrity(operation.initialCreditBytes === 0)
    } else {
      integrity(['byte-stream', 'sse', 'websocket'].includes(operation.stream))
      integrity(operation.responseSchemaId === null)
      integrity(typeof operation.eventSchemaId === 'string')
      integrity(Object.hasOwn(document.definitions, operation.eventSchemaId))
      integrity(Number.isSafeInteger(operation.maxFrameBytes) && operation.maxFrameBytes > 0)
      integrity(
        Number.isSafeInteger(operation.initialCreditBytes) && operation.initialCreditBytes > 0
      )
    }
    operations.set(operation.operationId, operation)
  })

  return compiledOperationAuthority({
    catalogDigest: catalog.canonicalSha256,
    definitions: document.definitions,
    enabledOperationIds: new Set(manifest.operations),
    operations,
    registryDigest,
    sourceLockDigest: catalog.sourceLockDigest
  })
}

function compileOperationAuthority(manifest, authority) {
  if (hasExactKeys(authority, ['catalog', 'registry'])) {
    return compilePublicOperationAuthority(manifest, authority)
  }
  integrity(hasExactKeys(authority, ['catalog', 'registry', 'runtimeManifest', 'sourceLock']))
  const { catalog, registry, runtimeManifest, sourceLock } = authority
  integrity(isPlainObject(catalog))
  integrity(isPlainObject(registry))
  integrity(isPlainObject(runtimeManifest))
  integrity(isPlainObject(sourceLock))
  integrity(isPlainObject(manifest.operationCatalog))
  integrity(isPlainObject(manifest.operationSchemaRegistry))
  integrity(Array.isArray(manifest.operations))

  const catalogDigest = canonicalDocumentDigest(catalog)
  const registryDigest = canonicalDocumentDigest(registry)
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  integrity(sourceLock.state === 'complete')
  integrity(sourceLockDigest === manifest.operationCatalog.sourceLockDigest)
  integrity(catalogDigest === manifest.operationCatalog.canonicalSha256)
  integrity(registryDigest === manifest.operationSchemaRegistry.canonicalSha256)
  integrity(sourceLock.operationCatalog?.canonicalSha256 === catalogDigest)
  integrity(sourceLock.operationSchemaRegistry?.canonicalSha256 === registryDigest)
  integrity(
    sourceLock.operationCatalog?.coverageEvidenceDigest ===
      manifest.operationCatalog.coverageEvidenceDigest
  )
  integrity(sourceLock.source?.tree === manifest.operationCatalog.sourceTree)
  integrity(sourceLock.source?.tree === manifest.operationSchemaRegistry.sourceTree)

  integrity(catalog.protocolVersion === manifest.protocolVersion)
  integrity(registry.protocolVersion === manifest.protocolVersion)
  integrity(runtimeManifest.protocolVersion === manifest.protocolVersion)
  integrity(catalog.catalogVersion === manifest.operationCatalog.catalogVersion)
  integrity(registry.catalogVersion === catalog.catalogVersion)
  integrity(registry.catalogVersion === manifest.operationSchemaRegistry.catalogVersion)
  integrity(registry.schemaVersion === manifest.operationSchemaRegistry.schemaVersion)
  integrity(registry.dialect === manifest.operationSchemaRegistry.dialect)
  integrity(catalog.sourceTree === sourceLock.source?.tree)
  integrity(registry.sourceTree === sourceLock.source?.tree)
  integrity(runtimeManifest.sourceLockDigest === sourceLockDigest)
  integrity(
    JSON.stringify(stableValue(runtimeManifest.source)) ===
      JSON.stringify(stableValue(sourceLock.source))
  )
  integrity(runtimeManifest.operationCatalog?.canonicalSha256 === catalogDigest)
  integrity(runtimeManifest.operationCatalog?.catalogVersion === catalog.catalogVersion)
  integrity(
    runtimeManifest.operationCatalog?.coverageEvidenceDigest ===
      sourceLock.operationCatalog?.coverageEvidenceDigest
  )
  integrity(runtimeManifest.operationCatalog?.path === sourceLock.operationCatalog?.path)
  integrity(runtimeManifest.operationSchemaRegistry?.canonicalSha256 === registryDigest)
  integrity(runtimeManifest.operationSchemaRegistry?.catalogVersion === registry.catalogVersion)
  integrity(runtimeManifest.operationSchemaRegistry?.schemaVersion === registry.schemaVersion)
  integrity(
    runtimeManifest.operationSchemaRegistry?.path === sourceLock.operationSchemaRegistry?.path
  )

  integrity(Array.isArray(catalog.operations) && isPlainObject(registry.definitions))
  const operations = new Map()
  for (const operation of catalog.operations) {
    integrity(isPlainObject(operation))
    integrity(typeof operation.operationId === 'string' && operation.operationId.length > 0)
    integrity(TRANSPORT_METHODS.has(operation.capabilityMethod))
    integrity(!operations.has(operation.operationId))
    integrity(typeof operation.requestSchemaId === 'string')
    integrity(Object.hasOwn(registry.definitions, operation.requestSchemaId))
    if (operation.responseSchemaId !== null) {
      integrity(typeof operation.responseSchemaId === 'string')
      integrity(Object.hasOwn(registry.definitions, operation.responseSchemaId))
    }
    if (operation.eventSchemaId !== null) {
      integrity(typeof operation.eventSchemaId === 'string')
      integrity(Object.hasOwn(registry.definitions, operation.eventSchemaId))
    }
    operations.set(operation.operationId, operation)
  }

  const enabledOperationIds = new Set()
  for (const operationId of manifest.operations) {
    integrity(typeof operationId === 'string')
    integrity(!enabledOperationIds.has(operationId))
    integrity(operations.has(operationId))
    enabledOperationIds.add(operationId)
  }

  return compiledOperationAuthority({
    catalogDigest,
    definitions: registry.definitions,
    enabledOperationIds,
    operations,
    registryDigest,
    sourceLockDigest
  })
}

function resolveOperationAuthority(manifest, authority) {
  if (COMPILED_OPERATION_AUTHORITIES.has(authority)) return authority
  integrity(authority !== undefined)
  return compileOperationAuthority(manifest, authority)
}

function verifyOperationAuthority(manifest, authority) {
  const compiled = resolveOperationAuthority(manifest, authority)
  return Object.freeze({
    catalogDigest: compiled.catalogDigest,
    operationIds: Object.freeze([...compiled.enabledOperationIds]),
    registryDigest: compiled.registryDigest,
    sourceLockDigest: compiled.sourceLockDigest
  })
}

function loadCapabilityManifest(manifestPath = DEFAULT_MANIFEST_PATH) {
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    throw protocolError('INVALID_MESSAGE')
  }
  assertPlainObject(parsed)
  if (!Array.isArray(parsed.methods) || !isPlainObject(parsed.schemas)) {
    throw protocolError('INVALID_MESSAGE')
  }
  return parsed
}

function schemaError() {
  throw protocolError('INVALID_PAYLOAD')
}

function schemaMatches(schema, value, depth, definitions) {
  try {
    validateSchema(schema, value, depth, definitions)
    return true
  } catch (error) {
    if (error instanceof ProtocolError && error.code === 'INVALID_PAYLOAD') return false
    throw error
  }
}

function validateSchema(schema, value, depth = 0, definitions = undefined) {
  if (!isPlainObject(schema) || depth > 32) schemaError()

  if (Object.hasOwn(schema, '$ref')) {
    if (!hasExactKeys(schema, ['$ref']) || !isPlainObject(definitions)) schemaError()
    const resolved = definitions[schema.$ref]
    if (!isPlainObject(resolved)) schemaError()
    return validateSchema(resolved, value, depth + 1, definitions)
  }

  if (Object.hasOwn(schema, 'oneOf')) {
    if (!hasExactKeys(schema, ['oneOf']) || !Array.isArray(schema.oneOf)) schemaError()
    const matches = schema.oneOf.filter((entry) =>
      schemaMatches(entry, value, depth + 1, definitions)
    )
    if (matches.length !== 1) schemaError()
    return true
  }

  if (schema.type === 'object') {
    if (
      !isPlainObject(value) ||
      schema.additionalProperties !== false ||
      !isPlainObject(schema.properties) ||
      !Array.isArray(schema.required)
    )
      schemaError()
    const keys = Reflect.ownKeys(value)
    if (keys.some((key) => typeof key !== 'string')) schemaError()
    for (const key of keys) {
      if (FORBIDDEN_STRUCTURE_FIELDS.has(key)) schemaError()
      if (!Object.hasOwn(schema.properties, key)) schemaError()
    }
    for (const key of schema.required) {
      if (!Object.hasOwn(value, key)) schemaError()
    }
    for (const [key, child] of Object.entries(value)) {
      validateSchema(schema.properties[key], child, depth + 1, definitions)
    }
    return true
  }

  if (schema.type === 'string') {
    const minimum = schema.minLength === undefined ? 0 : schema.minLength
    const maximum =
      schema.maxLength === undefined && Array.isArray(schema.enum)
        ? Math.max(
            0,
            ...schema.enum.map((entry) =>
              typeof entry === 'string' ? entry.length : Number.MAX_SAFE_INTEGER
            )
          )
        : schema.maxLength
    if (
      typeof value !== 'string' ||
      !Number.isSafeInteger(minimum) ||
      !Number.isSafeInteger(maximum) ||
      value.length < minimum ||
      value.length > maximum
    )
      schemaError()
    if (Array.isArray(schema.enum) && !schema.enum.includes(value)) schemaError()
    if (schema.pattern !== undefined) {
      if (typeof schema.pattern !== 'string') schemaError()
      let pattern
      try {
        pattern = new RegExp(schema.pattern, 'u')
      } catch {
        schemaError()
      }
      if (!pattern.test(value)) schemaError()
    }
    return true
  }

  if (schema.type === 'array') {
    const minimum = schema.minItems === undefined ? 0 : schema.minItems
    if (
      !Array.isArray(value) ||
      !Number.isSafeInteger(minimum) ||
      !Number.isSafeInteger(schema.maxItems) ||
      value.length < minimum ||
      value.length > schema.maxItems
    )
      schemaError()
    for (const entry of value) validateSchema(schema.items, entry, depth + 1, definitions)
    return true
  }

  if (schema.type === 'integer') {
    if (!Number.isSafeInteger(value) || value < schema.minimum || value > schema.maximum)
      schemaError()
    return true
  }

  if (schema.type === 'number') {
    if (!Number.isFinite(value) || value < schema.minimum || value > schema.maximum) schemaError()
    return true
  }

  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') schemaError()
    return true
  }

  schemaError()
}

function methodEntry(manifest, method) {
  return manifest.methods.find((entry) => entry.method === method)
}

function operationForPayload(authority, method, payload) {
  if (!isPlainObject(payload)) schemaError()
  assertExactKeys(payload, ['input', 'operationId'], 'INVALID_PAYLOAD')
  if (
    typeof payload.operationId !== 'string' ||
    payload.operationId.length === 0 ||
    payload.operationId.length > 256
  )
    schemaError()
  if (!authority.enabledOperationIds.has(payload.operationId)) {
    throw protocolError('UNKNOWN_METHOD')
  }
  const operation = authority.operations.get(payload.operationId)
  if (!operation || operation.capabilityMethod !== method) {
    throw protocolError('UNKNOWN_METHOD')
  }
  const schema = authority.definitions[operation.requestSchemaId]
  if (!schema) throw protocolError('BUNDLE_INTEGRITY_FAILED')
  validateSchema(schema, payload.input, 0, authority.definitions)
  if (!Number.isSafeInteger(operation.maxRequestBytes) || operation.maxRequestBytes < 1)
    throw protocolError('BUNDLE_INTEGRITY_FAILED')
  if (utf8ByteLength(payload) > operation.maxRequestBytes) {
    throw protocolError('PAYLOAD_TOO_LARGE')
  }
  return operation
}

function validateMethodPayload(manifest, method, payload, operationAuthority = undefined) {
  const entry = methodEntry(manifest, method)
  if (!entry) throw protocolError('UNKNOWN_METHOD')
  assertSafeStructuredValue(payload)
  assertNoAuthorityFields(payload)
  if (TRANSPORT_METHODS.has(method)) {
    const authority = resolveOperationAuthority(manifest, operationAuthority)
    operationForPayload(authority, method, payload)
  } else {
    const schema = manifest.schemas[entry.payloadSchemaId]
    if (!schema) throw protocolError('INVALID_PAYLOAD')
    validateSchema(schema, payload)
  }
  if (utf8ByteLength(payload) > entry.maxPayloadBytes) {
    throw protocolError('PAYLOAD_TOO_LARGE')
  }
  return entry
}

function validateContractPayload(manifest, contract, payload) {
  assertPlainObject(contract, 'INVALID_PAYLOAD')
  const schema = manifest.schemas[contract.payloadSchemaId]
  if (!schema) throw protocolError('INVALID_PAYLOAD')
  validateSchema(schema, payload, 0, manifest.schemas)
  if (!Number.isSafeInteger(contract.maxPayloadBytes) || contract.maxPayloadBytes < 1) {
    throw protocolError('INVALID_MESSAGE')
  }
  if (utf8ByteLength(payload) > contract.maxPayloadBytes) {
    throw protocolError('PAYLOAD_TOO_LARGE')
  }
}

function responseRequestContract(options, requestId) {
  if (options.responseRequest !== undefined) return options.responseRequest
  const contracts = options.pendingRequestContracts
  if (!(contracts instanceof Map)) throw protocolError('INVALID_MESSAGE')
  const contract = contracts.get(requestId)
  if (contract === undefined) throw protocolError('INVALID_MESSAGE')
  return contract
}

function validateResponsePayload(manifest, packet, options) {
  if (packet.status === 'error') {
    const schemaId = manifest.packetContracts?.errorSchemaId
    const schema = manifest.schemas[schemaId]
    if (!schema) throw protocolError('INVALID_PAYLOAD')
    validateSchema(schema, packet.payload)
    if (!packet.payload || packet.payload.message !== SAFE_ERROR_MESSAGES[packet.payload.code]) {
      throw protocolError('INVALID_PAYLOAD')
    }
    return
  }

  const request = responseRequestContract(options, packet.requestId)
  assertPlainObject(request)
  assertExactKeys(request, ['method', 'payload'])
  const authority = TRANSPORT_METHODS.has(request.method)
    ? resolveOperationAuthority(manifest, options.operationAuthority)
    : undefined
  const entry = validateMethodPayload(manifest, request.method, request.payload, authority)
  const operation = authority
    ? operationForPayload(authority, request.method, request.payload)
    : undefined
  const schema =
    operation && operation.responseSchemaId !== null
      ? authority.definitions[operation.responseSchemaId]
      : manifest.schemas[entry.responseSchemaId]
  if (!schema) throw protocolError('INVALID_PAYLOAD')
  validateSchema(schema, packet.payload, 0, authority?.definitions)
  const maximum =
    operation && operation.responseSchemaId !== null
      ? Math.min(entry.maxResponseBytes, operation.maxResponseBytes)
      : entry.maxResponseBytes
  if (!Number.isSafeInteger(maximum) || maximum < 1) {
    throw protocolError('INVALID_MESSAGE')
  }
  if (utf8ByteLength(packet.payload) > maximum) {
    throw protocolError('PAYLOAD_TOO_LARGE')
  }
}

function packetContract(manifest, collection, discriminator, value, direction = undefined) {
  const contracts = manifest.packetContracts?.[collection]
  if (!Array.isArray(contracts)) throw protocolError('INVALID_MESSAGE')
  const matches = contracts.filter((entry) => entry?.[discriminator] === value)
  if (matches.length !== 1) throw protocolError('UNKNOWN_METHOD')
  const contract = matches[0]
  if (collection === 'eventTypes') {
    assertPlainObject(contract)
    assertExactKeys(contract, [
      'direction',
      'eventType',
      'maxPayloadBytes',
      'payloadSchemaId'
    ])
    if (
      (direction !== 'main-to-world' && direction !== 'world-to-main') ||
      contract.direction !== direction
    ) {
      throw protocolError('INVALID_MESSAGE')
    }
  }
  return contract
}

function assertCommonPacket(packet) {
  if (!Number.isSafeInteger(packet.protocolVersion) || packet.protocolVersion < 1) {
    throw protocolError('INVALID_MESSAGE')
  }
  if (!Number.isSafeInteger(packet.generation) || packet.generation < 1) {
    throw protocolError('INVALID_MESSAGE')
  }
  if (!Number.isSafeInteger(packet.sequence) || packet.sequence < 1) {
    if (typeof packet.sequence === 'number' && packet.sequence > Number.MAX_SAFE_INTEGER) {
      throw protocolError('SEQUENCE_EXHAUSTED', true)
    }
    throw protocolError('SEQUENCE_MISMATCH', true)
  }
  assertBoundedString(packet.instanceId)
}

function validateOperationEventPayload(manifest, operationId, payload, authorityInput) {
  const authority = resolveOperationAuthority(manifest, authorityInput)
  if (!authority.enabledOperationIds.has(operationId)) {
    throw protocolError('UNKNOWN_METHOD')
  }
  const operation = authority.operations.get(operationId)
  if (!operation || operation.eventSchemaId === null) {
    throw protocolError('UNKNOWN_METHOD')
  }
  const schema = authority.definitions[operation.eventSchemaId]
  if (!schema) throw protocolError('BUNDLE_INTEGRITY_FAILED')
  validateSchema(schema, payload, 0, authority.definitions)
  if (!Number.isSafeInteger(operation.maxFrameBytes) || operation.maxFrameBytes < 1)
    throw protocolError('BUNDLE_INTEGRITY_FAILED')
  if (utf8ByteLength(payload) > operation.maxFrameBytes) {
    throw protocolError('PAYLOAD_TOO_LARGE')
  }
}

function streamRequestContract(options, streamId) {
  const contracts = options.pendingRequestContracts
  if (!(contracts instanceof Map)) return undefined
  return contracts.get(streamId)
}

function validateVariant(packet, options) {
  const expectedKeys = VARIANT_KEYS[packet.kind]
  if (!expectedKeys) throw protocolError('INVALID_MESSAGE')
  assertExactKeys(packet, expectedKeys)
  assertCommonPacket(packet)

  if (packet.kind === 'request') {
    assertBoundedString(packet.requestId)
    assertBoundedString(packet.method, 128)
    if (!Number.isSafeInteger(packet.deadlineMs) || packet.deadlineMs < 0) {
      throw protocolError('INVALID_MESSAGE')
    }
    const now = options.now()
    if (packet.deadlineMs <= now) throw protocolError('DEADLINE_EXCEEDED')
    const entry = validateMethodPayload(
      options.manifest,
      packet.method,
      packet.payload,
      options.operationAuthority
    )
    if (packet.deadlineMs > now + entry.timeoutMs) throw protocolError('INVALID_PAYLOAD')
    return
  }

  if (packet.kind === 'response') {
    assertBoundedString(packet.requestId)
    if (packet.status !== 'ok' && packet.status !== 'error') throw protocolError('INVALID_MESSAGE')
    validateResponsePayload(options.manifest, packet, options)
    return
  }

  if (packet.kind === 'event') {
    assertBoundedString(packet.eventId)
    assertBoundedString(packet.eventType, 256)
    const operation = options.operationAuthority?.operations?.get(packet.eventType)
    if (operation) {
      validateOperationEventPayload(
        options.manifest,
        packet.eventType,
        packet.payload,
        options.operationAuthority
      )
    } else {
      validateContractPayload(
        options.manifest,
        packetContract(
          options.manifest,
          'eventTypes',
          'eventType',
          packet.eventType,
          options.direction
        ),
        packet.payload
      )
    }
    return
  }

  if (packet.kind === 'stream') {
    assertBoundedString(packet.streamId)
    if (!['data', 'eof', 'error'].includes(packet.frameType)) throw protocolError('INVALID_MESSAGE')
    const request =
      packet.frameType === 'data' ? streamRequestContract(options, packet.streamId) : undefined
    if (request !== undefined) {
      assertPlainObject(request)
      assertExactKeys(request, ['method', 'payload'])
      const authority = resolveOperationAuthority(options.manifest, options.operationAuthority)
      validateMethodPayload(options.manifest, request.method, request.payload, authority)
      const operation = operationForPayload(authority, request.method, request.payload)
      if (operation.stream === 'none' || operation.eventSchemaId === null) {
        throw protocolError('INVALID_PAYLOAD')
      }
      validateOperationEventPayload(
        options.manifest,
        operation.operationId,
        packet.payload,
        authority
      )
      return
    }
    validateContractPayload(
      options.manifest,
      packetContract(options.manifest, 'streamFrames', 'frameType', packet.frameType),
      packet.payload
    )
    return
  }

  if (packet.kind === 'cancel') {
    assertBoundedString(packet.requestId)
    assertBoundedString(packet.reasonCode, 64)
    return
  }

  assertBoundedString(packet.streamId)
  if (
    !Number.isSafeInteger(packet.creditBytes) ||
    packet.creditBytes < 1 ||
    packet.creditBytes > 1048576
  ) {
    throw protocolError('INVALID_MESSAGE')
  }
}

function validatePacket(packet, options = {}) {
  assertPlainObject(packet)
  assertSafeStructuredValue(packet)
  assertNoAuthorityFields(packet.payload)

  const manifest = options.manifest || loadCapabilityManifest()
  const now = typeof options.now === 'function' ? options.now : Date.now
  const operationAuthority =
    options.operationAuthority === undefined
      ? undefined
      : resolveOperationAuthority(manifest, options.operationAuthority)
  validateVariant(packet, { ...options, manifest, now, operationAuthority })

  const manifestMaximum = manifest.maxPacketBytes
  if (!Number.isSafeInteger(manifestMaximum) || manifestMaximum < 1) {
    throw protocolError('INVALID_MESSAGE')
  }
  let maximum = manifestMaximum
  if (options.maxPacketBytes !== undefined) {
    if (!Number.isSafeInteger(options.maxPacketBytes) || options.maxPacketBytes < 1) {
      throw protocolError('INVALID_MESSAGE')
    }
    maximum = Math.min(manifestMaximum, options.maxPacketBytes)
  }
  if (utf8ByteLength(packet) > maximum) throw protocolError('PAYLOAD_TOO_LARGE')
}

function acceptSequence(state, sequence) {
  assertPlainObject(state)
  const expected = state.expectedSequence
  if (
    !Number.isSafeInteger(expected) ||
    expected < 1 ||
    expected >= Number.MAX_SAFE_INTEGER ||
    sequence > Number.MAX_SAFE_INTEGER
  ) {
    throw protocolError('SEQUENCE_EXHAUSTED', true)
  }
  if (!Number.isSafeInteger(sequence) || sequence < 1 || sequence !== expected) {
    throw protocolError('SEQUENCE_MISMATCH', true)
  }
  state.expectedSequence = expected + 1
  return sequence
}

function allocateSequence(state) {
  assertPlainObject(state)
  const next = state.nextSequence
  if (!Number.isSafeInteger(next) || next < 1 || next >= Number.MAX_SAFE_INTEGER) {
    throw protocolError('SEQUENCE_EXHAUSTED', true)
  }
  state.nextSequence = next + 1
  return next
}

function validateCorrelation(packet, context) {
  const pending = context.pendingRequestIds || new Set()
  const completed = context.completedRequestIds || new Set()
  if (!(pending instanceof Set) || !(completed instanceof Set)) {
    throw protocolError('INVALID_MESSAGE')
  }

  if (packet.kind === 'request') {
    if (pending.has(packet.requestId) || completed.has(packet.requestId)) {
      throw protocolError('INVALID_MESSAGE')
    }
    return
  }

  if (packet.kind === 'response') {
    if (!pending.has(packet.requestId) || completed.has(packet.requestId)) {
      throw protocolError('INVALID_MESSAGE')
    }
  }
}

function validateInstance(packet, context) {
  const expected = context.expectedInstanceIds
  if (expected === undefined) return
  if (!(expected instanceof Set)) throw protocolError('INVALID_MESSAGE')
  if (!expected.has(packet.instanceId)) throw protocolError('INSTANCE_MISMATCH')
}

function clonePacket(packet) {
  return JSON.parse(JSON.stringify(packet))
}

function encodePortPacket(packet, options = {}) {
  validatePacket(packet, options)
  return clonePacket(packet)
}

function decodePortPacket(packet, context = {}) {
  validatePacket(packet, context)

  if (packet.protocolVersion !== context.expectedProtocolVersion) {
    throw protocolError('PROTOCOL_MISMATCH', true)
  }
  if (packet.generation !== context.expectedGeneration) {
    throw protocolError('STALE_GENERATION', true)
  }
  validateInstance(packet, context)
  validateCorrelation(packet, context)
  acceptSequence(context.sequenceState, packet.sequence)
  return clonePacket(packet)
}

function encodeSafeError(error, fallbackCode = 'INVALID_MESSAGE') {
  const candidate = error instanceof ProtocolError ? error.code : fallbackCode
  const code = PROTOCOL_ERROR_CODES.includes(candidate) ? candidate : 'INVALID_MESSAGE'
  return {
    code,
    message: SAFE_ERROR_MESSAGES[code]
  }
}

module.exports = {
  PROTOCOL_ERROR_CODES,
  ProtocolError,
  acceptSequence,
  allocateSequence,
  decodePortPacket,
  encodePortPacket,
  encodeSafeError,
  loadCapabilityManifest,
  utf8ByteLength,
  validateMethodPayload,
  validateSchema,
  verifyOperationAuthority
}
