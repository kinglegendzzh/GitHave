import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const modulePath = path.join(repositoryRoot, 'src/main/paperclip/reviewSnapshotContract.js')

assert.equal(
  fs.existsSync(modulePath),
  true,
  'P6-06T RED: reviewSnapshotContract.js must implement the adjacent GREEN'
)

const runtimeSource = fs.readFileSync(modulePath, 'utf8')
const contractRuntime = require(modulePath)
const digest = 'a'.repeat(64)

function snapshot(overrides = {}) {
  return {
    snapshotId: 'snapshot-a',
    contentDigest: digest,
    workspaceRevision: 4,
    backendId: 'apfs-helper',
    backendVersion: '1.0.0',
    sourceIdentity: 'source-identity-a',
    snapshotIdentity: 'snapshot-identity-a',
    captureBoundary: 'capture-boundary-a',
    verificationResult: 'verified_atomic',
    ...overrides
  }
}

function policy(overrides = {}) {
  return {
    policyId: 'policy-a',
    policyVersion: 1,
    policyDigest: digest,
    requirements: [{
      requirementId: 'requirement-a',
      commandId: 'command-a',
      trustedProducerId: 'producer-a'
    }],
    ...overrides
  }
}

function evidence(overrides = {}) {
  return {
    evidenceId: 'evidence-a',
    commandId: 'command-a',
    producer: {
      producerId: 'producer-a',
      version: '1.0.0',
      executableDigest: digest
    },
    result: 'passed',
    subjectSnapshotId: 'snapshot-a',
    subjectContentDigest: digest,
    subjectWorkspaceRevision: 4,
    binding: 'bound',
    observedAt: '2026-08-17T00:00:00.000Z',
    ...overrides
  }
}

function diffDocument() {
  return {
    schemaVersion: 1,
    contentDigest: digest,
    provenance: { baseObjectId: null, headObjectId: null },
    files: []
  }
}

function reviewDocument(overrides = {}) {
  return {
    schemaVersion: 1,
    reviewId: 'review-a',
    consistency: 'managed_snapshot',
    workspaceRevision: 4,
    snapshot: snapshot(),
    diffDocument: diffDocument(),
    verificationPolicy: policy(),
    evidence: [evidence()],
    verificationStatus: 'verified_snapshot',
    observedAt: '2026-08-17T00:00:00.000Z',
    ...overrides
  }
}

test('loads one machine contract and exports generated validators and methods', () => {
  assert.match(
    runtimeSource,
    /require\s*\(\s*['"]\.\.\/\.\.\/\.\.\/config\/paperclip-review-contract\.v1\.schema\.json['"]\s*\)/
  )
  assert.deepEqual([...contractRuntime.SNAPSHOT_BACKEND_METHODS], [
    'probe',
    'capture',
    'verifyIdentity',
    'release'
  ])
  for (const key of [
    'validateSnapshotRecord',
    'validateVerificationPolicy',
    'validateVerificationEvidence',
    'validateReviewDocument',
    'bindEvidenceSubject',
    'evaluateVerificationPolicy'
  ]) {
    assert.equal(typeof contractRuntime[key], 'function', `missing runtime export ${key}`)
  }
  assert.equal(Object.isFrozen(contractRuntime.REVIEW_CONTRACT), true)
})

test('validates closed records directly from the schema including custom uniqueness', () => {
  assert.equal(contractRuntime.validateSnapshotRecord(snapshot()), true)
  assert.equal(contractRuntime.validateVerificationPolicy(policy()), true)
  assert.equal(contractRuntime.validateVerificationEvidence(evidence()), true)
  assert.equal(contractRuntime.validateReviewDocument(reviewDocument()), true)
  assert.equal(contractRuntime.validateSnapshotRecord(snapshot({ extra: true })), false)
  assert.equal(contractRuntime.validateSnapshotRecord(snapshot({ workspaceRevision: -1 })), false)
  assert.equal(contractRuntime.validateVerificationPolicy(policy({ requirements: [] })), false)
  assert.equal(contractRuntime.validateVerificationPolicy(policy({
    requirements: [
      policy().requirements[0],
      { ...policy().requirements[0], commandId: 'command-b' }
    ]
  })), false)
  assert.equal(contractRuntime.validateVerificationPolicy(policy({
    requirements: [
      policy().requirements[0],
      { requirementId: 'requirement-b', commandId: 'command-a', trustedProducerId: 'producer-a' }
    ]
  })), false)
  const missingSubject = evidence()
  delete missingSubject.subjectSnapshotId
  assert.equal(contractRuntime.validateVerificationEvidence(missingSubject), false)
  assert.equal(contractRuntime.validateVerificationEvidence(evidence({
    subjectSnapshotId: null,
    subjectContentDigest: null,
    subjectWorkspaceRevision: null,
    binding: 'unbound'
  })), true)
})

test('binds all subject fields to one snapshot or explicit nulls', () => {
  const bound = contractRuntime.bindEvidenceSubject(evidence({
    subjectSnapshotId: null,
    subjectContentDigest: null,
    subjectWorkspaceRevision: null,
    binding: 'unbound'
  }), snapshot())
  assert.equal(Object.isFrozen(bound), true)
  assert.deepEqual({
    subjectSnapshotId: bound.subjectSnapshotId,
    subjectContentDigest: bound.subjectContentDigest,
    subjectWorkspaceRevision: bound.subjectWorkspaceRevision,
    binding: bound.binding
  }, {
    subjectSnapshotId: 'snapshot-a',
    subjectContentDigest: digest,
    subjectWorkspaceRevision: 4,
    binding: 'bound'
  })
  const unbound = contractRuntime.bindEvidenceSubject(bound, null)
  assert.equal(unbound.subjectSnapshotId, null)
  assert.equal(unbound.subjectContentDigest, null)
  assert.equal(unbound.subjectWorkspaceRevision, null)
  assert.equal(unbound.binding, 'unbound')
})

test('verifies only exact-one trusted bound+passed evidence per nonempty requirement', () => {
  assert.equal(contractRuntime.evaluateVerificationPolicy(policy(), [evidence()]), 'verified_snapshot')
  for (const records of [
    [],
    [evidence({ result: 'failed' })],
    [evidence({ result: 'unknown' })],
    [evidence({ binding: 'stale' })],
    [evidence({ binding: 'unbound' })],
    [evidence({ producer: { ...evidence().producer, producerId: 'producer-b' } })],
    [evidence(), evidence({ evidenceId: 'evidence-b' })]
  ]) {
    assert.equal(contractRuntime.evaluateVerificationPolicy(policy(), records), 'unverified')
  }
  assert.equal(contractRuntime.evaluateVerificationPolicy(policy(), [
    evidence(),
    evidence({ evidenceId: 'evidence-b', binding: 'stale' })
  ]), 'verified_snapshot')
  assert.equal(contractRuntime.evaluateVerificationPolicy(policy({ requirements: [] }), []), 'unverified')
})

test('keeps downstream modules free of handwritten Review schema shadows', () => {
  const candidates = [
    'src/main/paperclip/SnapshotBackendRegistry.js',
    'src/main/paperclip/PlatformSnapshotBackends.js',
    'src/main/paperclip/WorkspaceSnapshotLease.js',
    'src/main/paperclip/ReviewBundleBuilder.js',
    'src/main/paperclip/HostResourceBroker.js',
    'src/preload/index.js',
    'src/renderer/src/views3/PaperclipWorkspaceHost.vue',
    'src/renderer/src/views3/PaperclipReview.vue'
  ]
  for (const relative of candidates) {
    const absolute = path.join(repositoryRoot, relative)
    if (!fs.existsSync(absolute)) continue
    const source = fs.readFileSync(absolute, 'utf8')
    assert.doesNotMatch(source, /const\s+(?:SnapshotRecord|VerificationPolicy|VerificationEvidence|ReviewDocument)(?:V1)?(?:Schema|Fields)\b/)
    assert.doesNotMatch(source, /additionalProperties\s*:\s*false[\s\S]{0,300}subjectSnapshotId/)
  }
})
