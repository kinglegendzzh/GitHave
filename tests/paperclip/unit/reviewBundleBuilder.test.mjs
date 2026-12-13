import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const modulePath = path.join(repositoryRoot, 'src/main/paperclip/ReviewBundleBuilder.js')
const gitExecutable = '/usr/bin/git'
const DIGEST_A = 'a'.repeat(64)
const DIGEST_B = 'b'.repeat(64)

assert.equal(
  fs.existsSync(modulePath),
  true,
  'P6-09 RED: ReviewBundleBuilder.js must implement the adjacent GREEN'
)

const { ReviewBundleBuilder } = require(modulePath)
const {
  validateReviewDocument
} = require(path.join(repositoryRoot, 'src/main/paperclip/reviewSnapshotContract.js'))

function runGit(cwd, argv) {
  const result = spawnSync(gitExecutable, argv, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    shell: false
  })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}

async function createRepositoryFixture() {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'githave-review-builder-'))
  runGit(root, ['init', '--quiet'])
  runGit(root, ['config', 'user.name', 'GitHave Fixture'])
  runGit(root, ['config', 'user.email', 'fixture@githave.invalid'])
  await fs.promises.writeFile(path.join(root, 'committed.txt'), 'base\n')
  await fs.promises.writeFile(path.join(root, 'rename-old.txt'), 'rename me\n')
  runGit(root, ['add', '--', 'committed.txt', 'rename-old.txt'])
  runGit(root, ['commit', '--quiet', '-m', 'base'])
  await fs.promises.writeFile(path.join(root, 'committed.txt'), 'committed change\n')
  runGit(root, ['add', '--', 'committed.txt'])
  runGit(root, ['commit', '--quiet', '-m', 'committed change'])

  runGit(root, ['mv', '--', 'rename-old.txt', 'rename-new.txt'])
  await fs.promises.writeFile(path.join(root, 'staged.txt'), 'staged\n')
  await fs.promises.writeFile(path.join(root, 'binary.bin'), Buffer.from([0, 1, 2, 3, 0, 255]))
  runGit(root, ['add', '--', 'staged.txt', 'binary.bin'])
  await fs.promises.appendFile(path.join(root, 'committed.txt'), 'unstaged\n')
  await fs.promises.writeFile(path.join(root, 'untracked.txt'), 'untracked\n')
  return root
}

function snapshotRequest(workspaceRoot) {
  return {
    arch: 'arm64',
    epoch: 7,
    filesystem: 'apfs',
    ownerId: 'owner-a',
    platform: 'darwin',
    timeoutMs: 250,
    watcherHealthy: true,
    workspaceId: 'workspace-a',
    workspaceRoot
  }
}

function policy() {
  return {
    policyId: 'policy-a',
    policyVersion: 1,
    policyDigest: DIGEST_A,
    requirements: [{
      requirementId: 'requirement-tests',
      commandId: 'command-tests',
      trustedProducerId: 'producer-ci'
    }]
  }
}

function evidence(overrides = {}) {
  return {
    evidenceId: 'evidence-a',
    commandId: 'command-tests',
    producer: {
      producerId: 'producer-ci',
      version: '1.0.0',
      executableDigest: DIGEST_B
    },
    result: 'passed',
    subjectSnapshotId: null,
    subjectContentDigest: null,
    subjectWorkspaceRevision: null,
    binding: 'bound',
    observedAt: '2026-08-17T00:00:00.000Z',
    ...overrides
  }
}

function managedLease(immutableRoot, inspect = () => ({ active: true, unmanagedMutation: false })) {
  let releaseCount = 0
  return {
    async acquire() {
      return Object.freeze({
        backendId: 'fixture-atomic',
        backendVersion: '1.0.0',
        captureBoundary: 'boundary-a',
        consistency: 'managed_snapshot',
        handleId: 'snapshot-handle-a',
        immutableRoot,
        inspect,
        snapshotIdentity: 'snapshot-identity-a',
        sourceIdentity: 'source-identity-a',
        verificationResult: 'verified_atomic',
        async release() {
          releaseCount += 1
          return true
        }
      })
    },
    releaseCount() {
      return releaseCount
    }
  }
}

function createBuilder(workspaceSnapshotLease, invocations = []) {
  return new ReviewBundleBuilder({
    commandRunner(invocation) {
      invocations.push(structuredClone(invocation))
      return spawnSync(invocation.executable, invocation.argv, {
        cwd: invocation.cwd,
        encoding: 'utf8',
        maxBuffer: 8 * 1024 * 1024,
        shell: false
      })
    },
    gitExecutable,
    idFactory(kind) {
      return `${kind}-a`
    },
    now() {
      return '2026-08-17T00:00:00.000Z'
    },
    trustedProducerCatalog: [{
      producerId: 'producer-ci',
      executableDigest: DIGEST_B
    }],
    workspaceSnapshotLease
  })
}

test('builds a schema-valid read-only document from committed, staged, unstaged, untracked, rename, and binary state', async () => {
  const workspaceRoot = await createRepositoryFixture()
  const immutableRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'githave-review-snapshot-'))
  const invocations = []
  try {
    await fs.promises.cp(workspaceRoot, immutableRoot, { recursive: true })
    const lease = managedLease(immutableRoot)
    const builder = createBuilder(lease, invocations)
    const first = await builder.build({
      evidence: [evidence()],
      snapshotRequest: snapshotRequest(workspaceRoot),
      verificationPolicy: policy(),
      workspaceRevision: 9
    })
    assert.equal(validateReviewDocument(first), true)
    assert.equal(first.consistency, 'managed_snapshot')
    assert.equal(first.snapshot.verificationResult, 'verified_atomic')
    assert.equal(first.verificationStatus, 'unverified')
    assert.equal(first.evidence[0].binding, 'unbound')
    const changes = new Set(first.diffDocument.files.map((entry) => entry.changeKind))
    for (const kind of ['modified', 'added', 'untracked', 'renamed']) {
      assert.equal(changes.has(kind), true, `missing ${kind} change`)
    }
    assert.equal(first.diffDocument.files.some((entry) => entry.isBinary), true)
    assert.equal(
      first.diffDocument.files.some((entry) => entry.displayNewName === 'rename-new.txt'),
      true
    )
    assert.equal(first.snapshot.contentDigest, first.diffDocument.contentDigest)
    assert.equal(lease.releaseCount(), 1)

    assert.ok(invocations.length >= 5)
    for (const invocation of invocations) {
      assert.equal(invocation.executable, gitExecutable)
      assert.equal(invocation.cwd, immutableRoot)
      assert.equal(invocation.shell, false)
      assert.equal(invocation.argv.includes('--no-ext-diff') || invocation.argv.includes('rev-parse') || invocation.argv.includes('ls-files'), true)
      assert.equal(invocation.argv.some((arg) => /commit|merge|rebase|push|worktree/.test(arg)), false)
    }

    const bound = evidence({
      subjectSnapshotId: first.snapshot.snapshotId,
      subjectContentDigest: first.snapshot.contentDigest,
      subjectWorkspaceRevision: first.snapshot.workspaceRevision,
      binding: 'unbound'
    })
    const verified = await builder.build({
      evidence: [bound],
      snapshotRequest: snapshotRequest(workspaceRoot),
      verificationPolicy: policy(),
      workspaceRevision: 9
    })
    assert.equal(verified.evidence[0].binding, 'bound')
    assert.equal(verified.verificationStatus, 'verified_snapshot')

    const duplicate = await builder.build({
      evidence: [bound, evidence({ ...bound, evidenceId: 'evidence-b' })],
      snapshotRequest: snapshotRequest(workspaceRoot),
      verificationPolicy: policy(),
      workspaceRevision: 9
    })
    assert.equal(duplicate.verificationStatus, 'unverified')
  } finally {
    await fs.promises.rm(workspaceRoot, { recursive: true, force: true })
    await fs.promises.rm(immutableRoot, { recursive: true, force: true })
  }
})

test('recomputes forged binding as stale or unbound and never accepts failed or unknown evidence', async () => {
  const workspaceRoot = await createRepositoryFixture()
  const immutableRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'githave-review-binding-'))
  try {
    await fs.promises.cp(workspaceRoot, immutableRoot, { recursive: true })
    const builder = createBuilder(managedLease(immutableRoot))
    for (const candidate of [
      evidence({ subjectSnapshotId: 'old', subjectContentDigest: DIGEST_A, subjectWorkspaceRevision: 1 }),
      evidence({ producer: { producerId: 'producer-ci', version: '1.0.0', executableDigest: DIGEST_A } }),
      evidence({ result: 'failed' }),
      evidence({ result: 'unknown' })
    ]) {
      const document = await builder.build({
        evidence: [candidate],
        snapshotRequest: snapshotRequest(workspaceRoot),
        verificationPolicy: policy(),
        workspaceRevision: 9
      })
      assert.equal(document.verificationStatus, 'unverified')
      assert.notEqual(document.evidence[0].binding, 'bound')
    }
  } finally {
    await fs.promises.rm(workspaceRoot, { recursive: true, force: true })
    await fs.promises.rm(immutableRoot, { recursive: true, force: true })
  }
})

test('downgrades A-to-B-to-A and unmanaged-writer observations instead of inferring stability from final bytes', async () => {
  const workspaceRoot = await createRepositoryFixture()
  let inspection = 0
  const lease = managedLease(workspaceRoot, () => ({
    active: true,
    unmanagedMutation: ++inspection > 1
  }))
  try {
    const builder = createBuilder(lease)
    const document = await builder.build({
      evidence: [evidence()],
      snapshotRequest: snapshotRequest(workspaceRoot),
      verificationPolicy: policy(),
      workspaceRevision: 9
    })
    assert.equal(document.consistency, 'live_unstable')
    assert.equal(document.snapshot, null)
    assert.equal(document.verificationStatus, 'unverified')
    assert.equal(document.evidence[0].binding, 'unbound')
    assert.equal(lease.releaseCount(), 1)
  } finally {
    await fs.promises.rm(workspaceRoot, { recursive: true, force: true })
  }
})
