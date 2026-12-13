import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/verify-upgrade.mjs')
const integrationTestPath = path.join(
  repositoryRoot,
  'tests/paperclip/integration/upgradeRecovery.test.mjs'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-10 must provide scripts/paperclip/verify-upgrade.mjs'
)

const { createUpgradeTestInvocation, parseArguments, verifyUpgradeEvidence } = await import(
  pathToFileURL(implementationPath).href
)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function runtime(version, role) {
  return {
    artifactDigest: sha256(`${role}:artifact:${version}`),
    runtimeInputLockDigest: sha256(`${role}:input:${version}`),
    runtimeManifestDigest: sha256(`${role}:manifest:${version}`),
    schemaVersion: role === 'old' ? 1 : 2,
    sourceCommit: (role === 'old' ? 'a' : 'b').repeat(40),
    sourceTree: (role === 'old' ? 'c' : 'd').repeat(40),
    version
  }
}

function runtimePair(mode) {
  if (mode === 'development') {
    return {
      evidenceClass: 'development_fixture',
      fixtureId: 'upgrade-release-wrapper-v1',
      newRuntime: runtime('2.0.0-development', 'new'),
      oldRuntime: runtime('1.0.0-development', 'old'),
      status: 'verified'
    }
  }
  return {
    evidenceClass: 'release_pair',
    newRuntime: runtime('2.0.0', 'new'),
    oldRuntime: runtime('1.0.0', 'old'),
    status: 'verified'
  }
}

function descriptor(mode) {
  return {
    artifactDigest: sha256(`${mode}:installer`),
    descriptorDigest: sha256(`${mode}:descriptor`),
    descriptorPath: `/explicit/${mode}/installer.descriptor.json`,
    evidenceClass: mode === 'release' ? 'actual_packaging' : 'development_packaging',
    fileIdentity: {
      device: '1',
      fileId: null,
      inode: '2',
      mtimeMs: 1_786_944_000_000,
      platform: process.platform,
      size: 4096
    },
    support: {
      reason: mode === 'release' ? null : 'development_only',
      state: mode === 'release' ? 'Supported' : 'DevelopmentOnly'
    }
  }
}

function createHarness(mode, mutation = {}) {
  const pair = mutation.runtimePair ?? runtimePair(mode)
  const artifactDescriptor = {
    ...descriptor(mode),
    ...mutation.artifactDescriptor
  }
  const calls = []
  const dependencies = {
    runIntegration(input) {
      calls.push(input)
      return {
        collected: 4,
        descriptorDigest: artifactDescriptor.descriptorDigest,
        evidenceClass: pair.evidenceClass,
        fileIdentity: artifactDescriptor.fileIdentity,
        skipped: 0,
        status: 'Verified',
        ...mutation.receipt
      }
    }
  }
  return { artifactDescriptor, calls, dependencies, pair }
}

for (const mode of ['development', 'release']) {
  test(`uses fixed argv and explicit ${mode} old/new locks plus artifact descriptor`, () => {
    const harness = createHarness(mode)
    const receipt = verifyUpgradeEvidence(
      {
        artifactDescriptor: harness.artifactDescriptor,
        mode,
        runtimePair: harness.pair
      },
      harness.dependencies
    )
    assert.equal(harness.calls.length, 1)
    assert.deepEqual(harness.calls[0], {
      artifactDescriptor: harness.artifactDescriptor,
      invocation: {
        argv: ['--test', '--test-reporter=spec', integrationTestPath],
        executable: process.execPath,
        shell: false
      },
      mode,
      newRuntime: harness.pair.newRuntime,
      oldRuntime: harness.pair.oldRuntime
    })
    assert.equal(receipt.evidenceClass, mode === 'release' ? 'release_pair' : 'development_fixture')
    assert.equal(receipt.releaseEligible, mode === 'release')
    assert.equal(receipt.descriptorDigest, harness.artifactDescriptor.descriptorDigest)
    assert.deepEqual(receipt.fileIdentity, harness.artifactDescriptor.fileIdentity)
  })
}

test('development evidence is permanently ineligible for release', () => {
  const harness = createHarness('development')
  const receipt = verifyUpgradeEvidence(
    {
      artifactDescriptor: harness.artifactDescriptor,
      mode: 'development',
      runtimePair: harness.pair
    },
    harness.dependencies
  )
  assert.deepEqual(
    {
      evidenceClass: receipt.evidenceClass,
      releaseEligible: receipt.releaseEligible,
      status: receipt.status
    },
    {
      evidenceClass: 'development_fixture',
      releaseEligible: false,
      status: 'Verified'
    }
  )
  assert.throws(
    () =>
      verifyUpgradeEvidence(
        {
          artifactDescriptor: descriptor('release'),
          mode: 'release',
          runtimePair: harness.pair
        },
        harness.dependencies
      ),
    (error) => error?.code === 'UPGRADE_RELEASE_EVIDENCE_REJECTED'
  )
})

test('fails release closed for unsupported, empty, skipped, partial, unknown, fixture, or drift', () => {
  const cases = [
    {
      runtimePair: {
        reason: 'first_paperclip_release_no_prior_artifact',
        status: 'unsupported'
      }
    },
    { receipt: { collected: 0 } },
    { receipt: { skipped: 1 } },
    { receipt: { status: 'Partial' } },
    { receipt: { status: 'Unknown' } },
    { receipt: { evidenceClass: 'development_fixture' } },
    { receipt: { descriptorDigest: sha256('drift') } },
    { receipt: { fileIdentity: { drifted: true } } },
    { artifactDescriptor: { evidenceClass: 'development_fixture' } },
    {
      artifactDescriptor: {
        support: { reason: 'publisher_unknown', state: 'Unsupported' }
      }
    }
  ]
  for (const mutation of cases) {
    const harness = createHarness('release', mutation)
    assert.throws(
      () =>
        verifyUpgradeEvidence(
          {
            artifactDescriptor: harness.artifactDescriptor,
            mode: 'release',
            runtimePair: harness.pair
          },
          harness.dependencies
        ),
      (error) => error?.code?.startsWith('UPGRADE_RELEASE_')
    )
  }
})

test('accepts only an explicit mode and cannot discover locks, tests, or artifacts', () => {
  assert.deepEqual(parseArguments(['--mode=development']), { mode: 'development' })
  assert.deepEqual(parseArguments(['--mode=release']), { mode: 'release' })
  for (const argv of [
    [],
    ['--mode'],
    ['--mode=production'],
    ['--mode=release', '--artifact=/tmp/installer'],
    ['--mode=release', '--mode=development']
  ]) {
    assert.throws(() => parseArguments(argv))
  }
  assert.deepEqual(createUpgradeTestInvocation({ repositoryRoot }), {
    argv: ['--test', '--test-reporter=spec', integrationTestPath],
    executable: process.execPath,
    shell: false
  })
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /readdir|glob|latest|download|fetch\s*\(|https?:|\bfind\b|\.cache|dist[/\\]/iu
  )
})
