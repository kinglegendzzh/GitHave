import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const contractPath = path.join(repositoryRoot, 'config/paperclip-review-contract.v1.schema.json')

assert.equal(
  fs.existsSync(contractPath),
  true,
  'P6-06R RED: paperclip-review-contract.v1.schema.json must implement the adjacent GREEN'
)

const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))

function definition(name) {
  const value = contract.$defs?.[name]
  assert.ok(value, `missing review contract definition ${name}`)
  return value
}

function assertClosedObject(schema, name) {
  assert.equal(schema.type, 'object', `${name} must be an object schema`)
  assert.equal(schema.additionalProperties, false, `${name} must be closed`)
  assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort())
}

function walk(value, visitor, pointer = '#') {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => walk(entry, visitor, `${pointer}/${index}`))
    return
  }
  if (value === null || typeof value !== 'object') return
  visitor(value, pointer)
  for (const [key, child] of Object.entries(value)) walk(child, visitor, `${pointer}/${key}`)
}

test('locks one versioned review contract and the exact SnapshotBackend method registry', () => {
  assert.deepEqual(Object.keys(contract).sort(), [
    '$defs',
    '$id',
    '$schema',
    'backendMethodRegistry',
    'schemaVersion',
    'verificationEvaluator'
  ])
  assert.equal(contract.$schema, 'https://json-schema.org/draft/2020-12/schema')
  assert.equal(contract.schemaVersion, 1)
  assert.deepEqual(contract.backendMethodRegistry, [
    'probe',
    'capture',
    'verifyIdentity',
    'release'
  ])
  assert.deepEqual(contract.verificationEvaluator, {
    commandMatchField: 'commandId',
    fallbackStatus: 'unverified',
    producerEvidenceField: 'producerId',
    producerRequirementField: 'trustedProducerId',
    requiredBinding: 'bound',
    requiredResult: 'passed',
    trustedEvidenceCardinality: 'exactly-one',
    verifiedStatus: 'verified_snapshot'
  })
})

test('closes every object and forbids renderer authority field names', () => {
  walk(contract.$defs, (schema, pointer) => {
    if (schema.type === 'object') {
      assert.equal(schema.additionalProperties, false, `${pointer} must be closed`)
    }
  })
  const serialized = JSON.stringify(contract)
  assert.doesNotMatch(
    serialized,
    /"(?:path|root|cwd|shell|command|channel|url|token|nonce|environment|executable)"\s*:/i
  )
})

test('defines the exact verified atomic SnapshotRecordV1', () => {
  const schema = definition('SnapshotRecordV1')
  assertClosedObject(schema, 'SnapshotRecordV1')
  assert.deepEqual(schema.required, [
    'snapshotId',
    'contentDigest',
    'workspaceRevision',
    'backendId',
    'backendVersion',
    'sourceIdentity',
    'snapshotIdentity',
    'captureBoundary',
    'verificationResult'
  ])
  assert.deepEqual(schema.properties.workspaceRevision, {
    type: 'integer',
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER
  })
  assert.deepEqual(schema.properties.verificationResult, {
    type: 'string',
    enum: ['verified_atomic']
  })
  assert.equal(schema.properties.contentDigest.$ref, '#/$defs/Sha256Digest')
})

test('requires a nonempty unique VerificationPolicyV1 without vacuous success', () => {
  const policy = definition('VerificationPolicyV1')
  const requirement = definition('VerificationRequirementV1')
  assertClosedObject(policy, 'VerificationPolicyV1')
  assertClosedObject(requirement, 'VerificationRequirementV1')
  assert.deepEqual(policy.required, ['policyId', 'policyVersion', 'policyDigest', 'requirements'])
  assert.deepEqual(policy.properties.policyVersion, { type: 'integer', const: 1 })
  assert.equal(policy.properties.requirements.type, 'array')
  assert.equal(policy.properties.requirements.minItems, 1)
  assert.equal(policy.properties.requirements.maxItems, 1024)
  assert.equal(policy.properties.requirements.uniqueItems, true)
  assert.deepEqual(policy.properties.requirements['x-uniqueBy'], [
    ['requirementId'],
    ['commandId', 'trustedProducerId']
  ])
  assert.deepEqual(requirement.required, ['requirementId', 'commandId', 'trustedProducerId'])
})

test('keeps all three evidence subject bindings required and explicitly nullable', () => {
  const evidence = definition('VerificationEvidenceV1')
  assertClosedObject(evidence, 'VerificationEvidenceV1')
  for (const key of [
    'subjectSnapshotId',
    'subjectContentDigest',
    'subjectWorkspaceRevision'
  ]) {
    assert.equal(evidence.required.includes(key), true)
    assert.equal(evidence.properties[key].oneOf.length, 2)
    assert.deepEqual(evidence.properties[key].oneOf[0], { type: 'null' })
  }
  assert.deepEqual(evidence.properties.binding.enum, ['bound', 'stale', 'unbound'])
  assert.deepEqual(evidence.properties.result.enum, ['passed', 'failed', 'unknown'])
})

test('binds ReviewDocumentV1 to snapshot, policy, evidence, and sanitized diff document', () => {
  const review = definition('ReviewDocumentV1')
  assertClosedObject(review, 'ReviewDocumentV1')
  assert.deepEqual(review.required, [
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
  ])
  assert.deepEqual(review.properties.consistency.enum, ['managed_snapshot', 'live_unstable'])
  assert.deepEqual(review.properties.verificationStatus.enum, [
    'verified_snapshot',
    'unverified'
  ])
  assert.deepEqual(review.properties.snapshot.oneOf, [
    { type: 'null' },
    { $ref: '#/$defs/SnapshotRecordV1' }
  ])
  assert.equal(review.properties.diffDocument.$ref, '#/$defs/DiffDocumentV1')
  assert.equal(review.properties.verificationPolicy.$ref, '#/$defs/VerificationPolicyV1')
  assert.equal(review.properties.evidence.items.$ref, '#/$defs/VerificationEvidenceV1')
})
