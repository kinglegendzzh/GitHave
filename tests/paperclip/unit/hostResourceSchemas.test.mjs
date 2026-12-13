import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/hostResourceSchemas.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P6-04R RED: hostResourceSchemas.js must implement the adjacent GREEN resource schemas'
)

const resourceContract = await import(pathToFileURL(implementationPath).href)
const {
  HOST_RESOURCE_METHODS,
  HOST_RESOURCE_SCHEMAS,
  HostResourceSchemaError,
  decodeHostResourceValue
} = resourceContract

const expectedMethods = Object.freeze({
  onTerminalEvent: {
    channel: 'githave-paperclip-resource:terminal-event',
    requestSchemaId: 'paperclip.resources.on-terminal-event.request.v1',
    resultSchemaId: null,
    eventSchemaId: 'paperclip.resources.on-terminal-event.event.v1'
  },
  writeTerminal: {
    channel: 'githave-paperclip-resource:terminal-write',
    requestSchemaId: 'paperclip.resources.write-terminal.request.v1',
    resultSchemaId: 'paperclip.resources.write-terminal.result.v1',
    eventSchemaId: null
  },
  resizeTerminal: {
    channel: 'githave-paperclip-resource:terminal-resize',
    requestSchemaId: 'paperclip.resources.resize-terminal.request.v1',
    resultSchemaId: 'paperclip.resources.resize-terminal.result.v1',
    eventSchemaId: null
  },
  listFiles: {
    channel: 'githave-paperclip-resource:file-list',
    requestSchemaId: 'paperclip.resources.list-files.request.v1',
    resultSchemaId: 'paperclip.resources.list-files.result.v1',
    eventSchemaId: null
  },
  readFileChunk: {
    channel: 'githave-paperclip-resource:file-read-chunk',
    requestSchemaId: 'paperclip.resources.read-file-chunk.request.v1',
    resultSchemaId: 'paperclip.resources.read-file-chunk.result.v1',
    eventSchemaId: null
  },
  getReviewDocument: {
    channel: 'githave-paperclip-resource:review-document',
    requestSchemaId: 'paperclip.resources.get-review-document.request.v1',
    resultSchemaId: 'paperclip.resources.get-review-document.result.v1',
    eventSchemaId: null
  },
  closeSession: {
    channel: 'githave-paperclip-resource:session-close',
    requestSchemaId: 'paperclip.resources.close-session.request.v1',
    resultSchemaId: 'paperclip.resources.close-session.result.v1',
    eventSchemaId: null
  }
})

function assertBoundedSchema(schema, schemas, seen = new Set()) {
  if (schema.$ref) {
    assert.equal(typeof schema.$ref, 'string')
    assert.ok(schemas[schema.$ref], `unresolved schema ref ${schema.$ref}`)
    if (!seen.has(schema.$ref)) {
      seen.add(schema.$ref)
      assertBoundedSchema(schemas[schema.$ref], schemas, seen)
    }
    return
  }
  if (schema.oneOf) {
    assert.ok(Array.isArray(schema.oneOf) && schema.oneOf.length > 0)
    for (const branch of schema.oneOf) assertBoundedSchema(branch, schemas, seen)
    return
  }
  assert.ok(['object', 'array', 'string', 'integer', 'boolean', 'null'].includes(schema.type))
  if (schema.type === 'object') {
    assert.equal(schema.additionalProperties, false)
    assert.ok(Array.isArray(schema.required))
    assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).filter(
      (key) => !schema.optional?.includes(key)
    ).sort())
    for (const child of Object.values(schema.properties)) {
      assertBoundedSchema(child, schemas, seen)
    }
  }
  if (schema.type === 'array') {
    assert.equal(Number.isSafeInteger(schema.maxItems), true)
    assert.ok(schema.maxItems > 0)
    assertBoundedSchema(schema.items, schemas, seen)
  }
  if (schema.type === 'string') {
    assert.equal(Number.isSafeInteger(schema.maxLength), true)
    assert.ok(schema.maxLength > 0)
    if (schema.enum) assert.ok(schema.enum.length > 0)
  }
  if (schema.type === 'integer') {
    assert.equal(Number.isSafeInteger(schema.minimum), true)
    assert.equal(Number.isSafeInteger(schema.maximum), true)
    assert.ok(schema.maximum >= schema.minimum)
  }
}

function reviewDocument() {
  return {
    schemaVersion: 1,
    reviewId: 'review-1',
    consistency: 'live_unstable',
    workspaceRevision: 7,
    snapshot: null,
    diffDocument: {
      schemaVersion: 1,
      contentDigest: 'a'.repeat(64),
      provenance: {
        baseObjectId: 'base-1',
        headObjectId: 'head-1'
      },
      files: [
        {
          fileDiffId: 'file-diff-1',
          displayOldName: 'src/old.js',
          displayNewName: 'src/new.js',
          changeKind: 'renamed',
          isBinary: false,
          hunks: [
            {
              header: '@@ -1 +1 @@',
              lines: [
                { kind: 'context', content: 'const value = 1', oldLine: 1, newLine: 1 }
              ]
            }
          ]
        }
      ]
    },
    verificationPolicy: {
      policyId: 'policy-1',
      policyVersion: 1,
      policyDigest: 'b'.repeat(64),
      requirements: [
        { requirementId: 'requirement-1', commandId: 'command-1', trustedProducerId: 'producer-1' }
      ]
    },
    evidence: [
      {
        evidenceId: 'evidence-1',
        commandId: 'command-1',
        producer: {
          producerId: 'producer-1',
          version: '1.0.0',
          executableDigest: 'c'.repeat(64)
        },
        result: 'unknown',
        subjectSnapshotId: null,
        subjectContentDigest: null,
        subjectWorkspaceRevision: null,
        binding: 'unbound',
        observedAt: '2026-08-17T00:00:00.000Z'
      }
    ],
    verificationStatus: 'unverified',
    observedAt: '2026-08-17T00:00:00.000Z'
  }
}

test('defines seven fixed resource methods and bounded closed versioned schemas', () => {
  assert.deepEqual(Object.keys(HOST_RESOURCE_METHODS), Object.keys(expectedMethods))
  for (const [key, expected] of Object.entries(expectedMethods)) {
    const actual = HOST_RESOURCE_METHODS[key]
    assert.deepEqual(
      {
        channel: actual.channel,
        requestSchemaId: actual.requestSchemaId,
        resultSchemaId: actual.resultSchemaId,
        eventSchemaId: actual.eventSchemaId
      },
      expected
    )
    assert.equal(actual.schemaVersion, 1)
    assert.equal(Number.isSafeInteger(actual.maxRequestBytes), true)
    assert.equal(Number.isSafeInteger(actual.maxResultBytes), true)
    assert.equal(Number.isSafeInteger(actual.maxEventBytes), true)
  }
  for (const schema of Object.values(HOST_RESOURCE_SCHEMAS)) {
    assertBoundedSchema(schema, HOST_RESOURCE_SCHEMAS)
  }
})

test('accepts exact terminal, file, review, and close payloads', () => {
  const accepted = [
    ['paperclip.resources.on-terminal-event.request.v1', { resourceSessionId: 'session-1' }],
    ['paperclip.resources.write-terminal.request.v1', { resourceSessionId: 'session-1', data: 'ls\n' }],
    ['paperclip.resources.write-terminal.result.v1', { acceptedBytes: 3 }],
    ['paperclip.resources.resize-terminal.request.v1', { resourceSessionId: 'session-1', cols: 120, rows: 40 }],
    ['paperclip.resources.resize-terminal.result.v1', { applied: true }],
    ['paperclip.resources.list-files.request.v1', { resourceSessionId: 'session-2', limit: 50 }],
    ['paperclip.resources.list-files.result.v1', {
      entries: [{
        fileEntryId: 'entry-1',
        displayName: 'index.js',
        displayRelativeName: 'src/index.js',
        kind: 'file',
        mimeType: 'text/javascript',
        size: 123
      }],
      nextCursor: null
    }],
    ['paperclip.resources.read-file-chunk.request.v1', {
      resourceSessionId: 'session-2', fileEntryId: 'entry-1', offset: 0, limit: 4096
    }],
    ['paperclip.resources.read-file-chunk.result.v1', {
      fileEntryId: 'entry-1', offset: 0, bytesBase64: 'YQ==', eof: true, contentDigest: 'd'.repeat(64)
    }],
    ['paperclip.resources.get-review-document.request.v1', { resourceSessionId: 'session-3' }],
    ['paperclip.resources.get-review-document.result.v1', reviewDocument()],
    ['paperclip.resources.close-session.request.v1', { resourceSessionId: 'session-3' }],
    ['paperclip.resources.close-session.result.v1', { closed: true }],
    ['paperclip.resources.on-terminal-event.event.v1', {
      resourceSessionId: 'session-1', eventSequence: 1, type: 'data', data: 'ready'
    }],
    ['paperclip.resources.on-terminal-event.event.v1', {
      resourceSessionId: 'session-1', eventSequence: 2, type: 'exit', exitCode: 0, signal: null
    }]
  ]
  for (const [schemaId, value] of accepted) {
    const decoded = decodeHostResourceValue(schemaId, value, 262144)
    assert.deepEqual(decoded, value)
    assert.equal(Object.isFrozen(decoded), true)
  }
})

test('rejects authority aliases, open objects, unsafe sizes, and malformed review evidence', () => {
  const invalid = [
    ['paperclip.resources.write-terminal.request.v1', { resourceSessionId: 's', data: 'x', command: 'id' }],
    ['paperclip.resources.resize-terminal.request.v1', { resourceSessionId: 's', cols: 0, rows: 24 }],
    ['paperclip.resources.list-files.request.v1', { resourceSessionId: 's', path: '/tmp' }],
    ['paperclip.resources.read-file-chunk.request.v1', { resourceSessionId: 's', fileEntryId: 'e', offset: 0 }],
    ['paperclip.resources.read-file-chunk.result.v1', {
      fileEntryId: 'e', offset: 0, bytesBase64: 'not base64', eof: false, contentDigest: 'd'.repeat(64)
    }],
    ['paperclip.resources.on-terminal-event.event.v1', {
      resourceSessionId: 's', eventSequence: 1, type: 'data', data: 'x', cwd: '/tmp'
    }],
    ['paperclip.resources.get-review-document.result.v1', {
      ...reviewDocument(),
      evidence: [{ ...reviewDocument().evidence[0], subjectSnapshotId: undefined }]
    }],
    ['paperclip.resources.get-review-document.result.v1', {
      ...reviewDocument(),
      workspacePath: '/private/worktree'
    }]
  ]
  for (const [schemaId, value] of invalid) {
    assert.throws(
      () => decodeHostResourceValue(schemaId, value, 262144),
      (error) => {
        assert.equal(error instanceof HostResourceSchemaError, true)
        assert.equal(error.code, 'HOST_RESOURCE_SCHEMA_INVALID')
        assert.equal(error.message, 'Invalid Paperclip resource payload')
        assert.doesNotMatch(error.message, /path|cwd|shell|command|env|token|native|stack/i)
        return true
      }
    )
  }
})

test('fails closed for unknown schemas, serialization errors, and byte-limit overflow', () => {
  assert.throws(
    () => decodeHostResourceValue('paperclip.resources.unknown.v1', {}, 4096),
    (error) => error?.code === 'HOST_RESOURCE_SCHEMA_INVALID'
  )
  assert.throws(
    () => decodeHostResourceValue(
      'paperclip.resources.write-terminal.request.v1',
      { resourceSessionId: 's', data: 'x'.repeat(100) },
      32
    ),
    (error) => error?.code === 'HOST_RESOURCE_SCHEMA_INVALID'
  )
  const cyclic = { resourceSessionId: 's' }
  cyclic.self = cyclic
  assert.throws(
    () => decodeHostResourceValue('paperclip.resources.close-session.request.v1', cyclic, 4096),
    (error) => error?.code === 'HOST_RESOURCE_SCHEMA_INVALID'
  )
})
