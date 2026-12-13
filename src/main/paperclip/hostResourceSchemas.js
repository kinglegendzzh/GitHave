'use strict'

const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER
const ID_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
const DIGEST_PATTERN = '^[a-f0-9]{64}$'
const BASE64_PATTERN = '^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$'

function string(maxLength, options = {}) {
  return { type: 'string', maxLength, ...options }
}

function integer(minimum, maximum) {
  return { type: 'integer', minimum, maximum }
}

function object(required, properties, optional = []) {
  const schema = { type: 'object', additionalProperties: false, required, properties }
  if (optional.length > 0) schema.optional = optional
  return schema
}

function array(items, maxItems, minItems) {
  const schema = { type: 'array', items, maxItems }
  if (minItems !== undefined) schema.minItems = minItems
  return schema
}

function ref(schemaId) {
  return { $ref: schemaId }
}

function nullable(schema) {
  return { oneOf: [{ type: 'null' }, schema] }
}

const boundedId = () => string(128, { pattern: ID_PATTERN })
const digest = () => string(64, { pattern: DIGEST_PATTERN })
const timestamp = () => string(64)
const sessionRequest = () => object(['resourceSessionId'], { resourceSessionId: boundedId() })

const HOST_RESOURCE_SCHEMAS = {
  'paperclip.resources.on-terminal-event.request.v1': sessionRequest(),
  'paperclip.resources.on-terminal-event.event.v1': {
    oneOf: [
      ref('paperclip.resources.terminal-data.event.v1'),
      ref('paperclip.resources.terminal-exit.event.v1')
    ]
  },
  'paperclip.resources.terminal-data.event.v1': object(
    ['resourceSessionId', 'eventSequence', 'type', 'data'],
    {
      resourceSessionId: boundedId(),
      eventSequence: integer(1, MAX_SAFE_INTEGER),
      type: string(4, { enum: ['data'] }),
      data: string(262144)
    }
  ),
  'paperclip.resources.terminal-exit.event.v1': object(
    ['resourceSessionId', 'eventSequence', 'type', 'exitCode', 'signal'],
    {
      resourceSessionId: boundedId(),
      eventSequence: integer(1, MAX_SAFE_INTEGER),
      type: string(4, { enum: ['exit'] }),
      exitCode: integer(-2147483648, 2147483647),
      signal: nullable(string(32))
    }
  ),
  'paperclip.resources.write-terminal.request.v1': object(
    ['resourceSessionId', 'data'],
    { resourceSessionId: boundedId(), data: string(65536) }
  ),
  'paperclip.resources.write-terminal.result.v1': object(
    ['acceptedBytes'],
    { acceptedBytes: integer(0, 65536) }
  ),
  'paperclip.resources.resize-terminal.request.v1': object(
    ['resourceSessionId', 'cols', 'rows'],
    {
      resourceSessionId: boundedId(),
      cols: integer(1, 1000),
      rows: integer(1, 1000)
    }
  ),
  'paperclip.resources.resize-terminal.result.v1': object(
    ['applied'],
    { applied: { type: 'boolean', const: true } }
  ),
  'paperclip.resources.list-files.request.v1': object(
    ['resourceSessionId'],
    {
      resourceSessionId: boundedId(),
      fileEntryId: boundedId(),
      cursor: boundedId(),
      limit: integer(1, 512)
    },
    ['fileEntryId', 'cursor', 'limit']
  ),
  'paperclip.resources.file-entry.v1': object(
    ['fileEntryId', 'displayName', 'displayRelativeName', 'kind', 'mimeType', 'size'],
    {
      fileEntryId: boundedId(),
      displayName: string(512),
      displayRelativeName: nullable(string(2048)),
      kind: string(9, { enum: ['file', 'directory'] }),
      mimeType: nullable(string(256)),
      size: nullable(integer(0, MAX_SAFE_INTEGER))
    }
  ),
  'paperclip.resources.list-files.result.v1': object(
    ['entries', 'nextCursor'],
    {
      entries: array(ref('paperclip.resources.file-entry.v1'), 512),
      nextCursor: nullable(boundedId())
    }
  ),
  'paperclip.resources.read-file-chunk.request.v1': object(
    ['resourceSessionId', 'fileEntryId', 'offset', 'limit'],
    {
      resourceSessionId: boundedId(),
      fileEntryId: boundedId(),
      offset: integer(0, MAX_SAFE_INTEGER),
      limit: integer(1, 1048576)
    }
  ),
  'paperclip.resources.read-file-chunk.result.v1': object(
    ['fileEntryId', 'offset', 'bytesBase64', 'eof', 'contentDigest'],
    {
      fileEntryId: boundedId(),
      offset: integer(0, MAX_SAFE_INTEGER),
      bytesBase64: string(1398104, { pattern: BASE64_PATTERN }),
      eof: { type: 'boolean' },
      contentDigest: digest()
    }
  ),
  'paperclip.resources.get-review-document.request.v1': sessionRequest(),
  'paperclip.resources.get-review-document.result.v1': ref(
    'paperclip.review.document.v1'
  ),
  'paperclip.resources.close-session.request.v1': sessionRequest(),
  'paperclip.resources.close-session.result.v1': object(
    ['closed'],
    { closed: { type: 'boolean' } }
  ),
  'paperclip.review.snapshot-record.v1': object(
    [
      'snapshotId',
      'contentDigest',
      'workspaceRevision',
      'backendId',
      'backendVersion',
      'sourceIdentity',
      'snapshotIdentity',
      'captureBoundary',
      'verificationResult'
    ],
    {
      snapshotId: boundedId(),
      contentDigest: digest(),
      workspaceRevision: integer(0, MAX_SAFE_INTEGER),
      backendId: boundedId(),
      backendVersion: string(64),
      sourceIdentity: string(512),
      snapshotIdentity: string(512),
      captureBoundary: string(512),
      verificationResult: string(15, { enum: ['verified_atomic'] })
    }
  ),
  'paperclip.review.diff-line.v1': object(
    ['kind', 'content', 'oldLine', 'newLine'],
    {
      kind: string(7, { enum: ['context', 'added', 'deleted'] }),
      content: string(65536),
      oldLine: nullable(integer(0, MAX_SAFE_INTEGER)),
      newLine: nullable(integer(0, MAX_SAFE_INTEGER))
    }
  ),
  'paperclip.review.diff-hunk.v1': object(
    ['header', 'lines'],
    {
      header: string(2048),
      lines: array(ref('paperclip.review.diff-line.v1'), 100000)
    }
  ),
  'paperclip.review.file-diff.v1': object(
    [
      'fileDiffId',
      'displayOldName',
      'displayNewName',
      'changeKind',
      'isBinary',
      'hunks'
    ],
    {
      fileDiffId: boundedId(),
      displayOldName: nullable(string(2048)),
      displayNewName: nullable(string(2048)),
      changeKind: string(9, {
        enum: ['added', 'modified', 'deleted', 'renamed', 'copied', 'untracked']
      }),
      isBinary: { type: 'boolean' },
      hunks: array(ref('paperclip.review.diff-hunk.v1'), 10000)
    }
  ),
  'paperclip.review.diff-provenance.v1': object(
    ['baseObjectId', 'headObjectId'],
    {
      baseObjectId: nullable(string(128)),
      headObjectId: nullable(string(128))
    }
  ),
  'paperclip.review.diff-document.v1': object(
    ['schemaVersion', 'contentDigest', 'provenance', 'files'],
    {
      schemaVersion: integer(1, 1),
      contentDigest: digest(),
      provenance: ref('paperclip.review.diff-provenance.v1'),
      files: array(ref('paperclip.review.file-diff.v1'), 10000)
    }
  ),
  'paperclip.review.policy-requirement.v1': object(
    ['requirementId', 'commandId', 'trustedProducerId'],
    {
      requirementId: boundedId(),
      commandId: boundedId(),
      trustedProducerId: boundedId()
    }
  ),
  'paperclip.review.verification-policy.v1': object(
    ['policyId', 'policyVersion', 'policyDigest', 'requirements'],
    {
      policyId: boundedId(),
      policyVersion: integer(1, 1),
      policyDigest: digest(),
      requirements: array(ref('paperclip.review.policy-requirement.v1'), 1024, 1)
    }
  ),
  'paperclip.review.evidence-producer.v1': object(
    ['producerId', 'version', 'executableDigest'],
    {
      producerId: boundedId(),
      version: string(64),
      executableDigest: digest()
    }
  ),
  'paperclip.review.verification-evidence.v1': object(
    [
      'evidenceId',
      'commandId',
      'producer',
      'result',
      'subjectSnapshotId',
      'subjectContentDigest',
      'subjectWorkspaceRevision',
      'binding',
      'observedAt'
    ],
    {
      evidenceId: boundedId(),
      commandId: boundedId(),
      producer: ref('paperclip.review.evidence-producer.v1'),
      result: string(7, { enum: ['passed', 'failed', 'unknown'] }),
      subjectSnapshotId: nullable(boundedId()),
      subjectContentDigest: nullable(digest()),
      subjectWorkspaceRevision: nullable(integer(0, MAX_SAFE_INTEGER)),
      binding: string(7, { enum: ['bound', 'stale', 'unbound'] }),
      observedAt: timestamp()
    }
  ),
  'paperclip.review.document.v1': object(
    [
      'schemaVersion',
      'reviewId',
      'consistency',
      'workspaceRevision',
      'snapshot',
      'diffDocument',
      'verificationPolicy',
      'evidence',
      'verificationStatus',
      'observedAt'
    ],
    {
      schemaVersion: integer(1, 1),
      reviewId: boundedId(),
      consistency: string(16, { enum: ['managed_snapshot', 'live_unstable'] }),
      workspaceRevision: integer(0, MAX_SAFE_INTEGER),
      snapshot: nullable(ref('paperclip.review.snapshot-record.v1')),
      diffDocument: ref('paperclip.review.diff-document.v1'),
      verificationPolicy: ref('paperclip.review.verification-policy.v1'),
      evidence: array(ref('paperclip.review.verification-evidence.v1'), 10000),
      verificationStatus: string(17, { enum: ['verified_snapshot', 'unverified'] }),
      observedAt: timestamp()
    }
  )
}

function method(channel, requestSchemaId, resultSchemaId, eventSchemaId) {
  return Object.freeze({
    schemaVersion: 1,
    channel,
    requestSchemaId,
    resultSchemaId,
    eventSchemaId,
    maxRequestBytes: 4096,
    maxResultBytes: resultSchemaId === null ? 0 : 262144,
    maxEventBytes: eventSchemaId === null ? 0 : 262144
  })
}

const HOST_RESOURCE_METHODS = Object.freeze({
  onTerminalEvent: method(
    'githave-paperclip-resource:terminal-event',
    'paperclip.resources.on-terminal-event.request.v1',
    null,
    'paperclip.resources.on-terminal-event.event.v1'
  ),
  writeTerminal: method(
    'githave-paperclip-resource:terminal-write',
    'paperclip.resources.write-terminal.request.v1',
    'paperclip.resources.write-terminal.result.v1',
    null
  ),
  resizeTerminal: method(
    'githave-paperclip-resource:terminal-resize',
    'paperclip.resources.resize-terminal.request.v1',
    'paperclip.resources.resize-terminal.result.v1',
    null
  ),
  listFiles: method(
    'githave-paperclip-resource:file-list',
    'paperclip.resources.list-files.request.v1',
    'paperclip.resources.list-files.result.v1',
    null
  ),
  readFileChunk: method(
    'githave-paperclip-resource:file-read-chunk',
    'paperclip.resources.read-file-chunk.request.v1',
    'paperclip.resources.read-file-chunk.result.v1',
    null
  ),
  getReviewDocument: method(
    'githave-paperclip-resource:review-document',
    'paperclip.resources.get-review-document.request.v1',
    'paperclip.resources.get-review-document.result.v1',
    null
  ),
  closeSession: method(
    'githave-paperclip-resource:session-close',
    'paperclip.resources.close-session.request.v1',
    'paperclip.resources.close-session.result.v1',
    null
  )
})

class HostResourceSchemaError extends Error {
  constructor() {
    super('Invalid Paperclip resource payload')
    this.name = 'HostResourceSchemaError'
    this.code = 'HOST_RESOURCE_SCHEMA_INVALID'
  }
}

function fail() {
  throw new HostResourceSchemaError()
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function validateSchema(schema, value, depth = 0) {
  if (depth > 32 || !schema || typeof schema !== 'object') fail()
  if (schema.$ref !== undefined) {
    const target = HOST_RESOURCE_SCHEMAS[schema.$ref]
    if (!target) fail()
    validateSchema(target, value, depth + 1)
    return
  }
  if (schema.oneOf !== undefined) {
    let matches = 0
    for (const branch of schema.oneOf) {
      try {
        validateSchema(branch, value, depth + 1)
        matches += 1
      } catch (error) {
        if (!(error instanceof HostResourceSchemaError)) throw error
      }
    }
    if (matches !== 1) fail()
    return
  }
  if (schema.type === 'null') {
    if (value !== null) fail()
    return
  }
  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean' || (schema.const !== undefined && value !== schema.const)) fail()
    return
  }
  if (schema.type === 'integer') {
    if (
      !Number.isSafeInteger(value) ||
      value < schema.minimum ||
      value > schema.maximum
    ) fail()
    return
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string' || value.length > schema.maxLength) fail()
    if (schema.enum && !schema.enum.includes(value)) fail()
    if (schema.pattern && !(new RegExp(schema.pattern, 'u')).test(value)) fail()
    return
  }
  if (schema.type === 'array') {
    if (
      !Array.isArray(value) ||
      value.length > schema.maxItems ||
      (schema.minItems !== undefined && value.length < schema.minItems)
    ) fail()
    for (const entry of value) validateSchema(schema.items, entry, depth + 1)
    return
  }
  if (schema.type === 'object') {
    if (!isPlainObject(value)) fail()
    const keys = Reflect.ownKeys(value)
    if (
      keys.some((key) => typeof key !== 'string') ||
      keys.some((key) => !Object.prototype.hasOwnProperty.call(schema.properties, key)) ||
      schema.required.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
    ) fail()
    for (const key of keys) validateSchema(schema.properties[key], value[key], depth + 1)
    return
  }
  fail()
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function decodeHostResourceValue(schemaId, value, maximumBytes) {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) fail()
  const schema = HOST_RESOURCE_SCHEMAS[schemaId]
  if (!schema) fail()
  let serialized
  try {
    serialized = JSON.stringify(value)
  } catch {
    fail()
  }
  if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > maximumBytes) {
    fail()
  }
  let candidate
  try {
    candidate = structuredClone(value)
  } catch {
    fail()
  }
  validateSchema(schema, candidate)
  return deepFreeze(candidate)
}

deepFreeze(HOST_RESOURCE_SCHEMAS)

module.exports = {
  HOST_RESOURCE_METHODS,
  HOST_RESOURCE_SCHEMAS,
  HostResourceSchemaError,
  decodeHostResourceValue
}
