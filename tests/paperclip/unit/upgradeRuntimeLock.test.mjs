import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/upgradeRuntimeLock.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-00D must provide src/main/paperclip/upgradeRuntimeLock.js'
)

const {
  createUpgradeRuntimeAcquisitionPlan,
  validateDevelopmentFixturePair,
  validateUpgradeRuntimeEntry
} = await import(pathToFileURL(implementationPath).href)

const digest = (character) => character.repeat(64)
const gitIdentity = (character) => character.repeat(40)

function runtimeDescriptor({
  acquisitionDigest = digest('a'),
  arch = 'x64',
  artifactDigest = acquisitionDigest,
  evidenceClass = 'release_artifact',
  patchEpoch = 7,
  platform = 'darwin',
  protocolVersion = 1,
  repositoryRelativePath = 'vendor/paperclip/darwin-x64/runtime-v1.tar.zst',
  runtimeInputLockDigest = digest('b'),
  runtimeManifestDigest = digest('c'),
  schemaVersion = 1,
  sourceCommit = gitIdentity('d'),
  sourceTree = gitIdentity('e'),
  version = '1.0.0'
} = {}) {
  return {
    acquisition: {
      kind: 'repo_content_addressed',
      repositoryRelativePath,
      sha256: acquisitionDigest
    },
    arch,
    artifactDigest,
    evidenceClass,
    patchEpoch,
    platform,
    protocolVersion,
    runtimeInputLockDigest,
    runtimeManifestDigest,
    schemaVersion,
    sourceCommit,
    sourceTree,
    version
  }
}

function releasePair() {
  return {
    pairManifestVersion: 1,
    status: 'release_pair',
    target: { arch: 'x64', platform: 'darwin' },
    oldRuntime: runtimeDescriptor(),
    newRuntime: runtimeDescriptor({
      acquisitionDigest: digest('f'),
      patchEpoch: 8,
      repositoryRelativePath: 'vendor/paperclip/darwin-x64/runtime-v2.tar.zst',
      runtimeInputLockDigest: digest('1'),
      runtimeManifestDigest: digest('2'),
      schemaVersion: 2,
      sourceCommit: gitIdentity('3'),
      sourceTree: gitIdentity('4'),
      version: '2.0.0'
    })
  }
}

test('accepts only a closed old/new actual release runtime union', () => {
  const pair = releasePair()
  const validated = validateUpgradeRuntimeEntry(pair)
  assert.deepEqual(validated, pair)
  assert.equal(Object.isFrozen(validated), true)
  assert.equal(Object.isFrozen(validated.oldRuntime), true)
  assert.deepEqual(createUpgradeRuntimeAcquisitionPlan(validated), {
    evidenceClass: 'release_pair',
    newRuntime: {
      artifactDigest: digest('f'),
      kind: 'repo_content_addressed',
      repositoryRelativePath: 'vendor/paperclip/darwin-x64/runtime-v2.tar.zst'
    },
    oldRuntime: {
      artifactDigest: digest('a'),
      kind: 'repo_content_addressed',
      repositoryRelativePath: 'vendor/paperclip/darwin-x64/runtime-v1.tar.zst'
    },
    target: { arch: 'x64', platform: 'darwin' }
  })
})

test('rejects missing, extra, mutable, placeholder, fixture, and mismatched descriptors', () => {
  const mutations = [
    (pair) => {
      delete pair.oldRuntime.sourceTree
    },
    (pair) => {
      pair.newRuntime.extra = true
    },
    (pair) => {
      pair.oldRuntime.version = 'latest'
    },
    (pair) => {
      pair.oldRuntime.version = '1.x'
    },
    (pair) => {
      pair.oldRuntime.sourceCommit = 'main'
    },
    (pair) => {
      pair.oldRuntime.sourceTree = 'TBD'
    },
    (pair) => {
      pair.oldRuntime.acquisition.repositoryRelativePath = '../discovered/current'
    },
    (pair) => {
      pair.oldRuntime.acquisition.sha256 = digest('9')
    },
    (pair) => {
      pair.oldRuntime.evidenceClass = 'development_fixture'
    },
    (pair) => {
      pair.newRuntime.arch = 'arm64'
    },
    (pair) => {
      pair.newRuntime.platform = 'linux'
    },
    (pair) => {
      pair.newRuntime = structuredClone(pair.oldRuntime)
    }
  ]

  for (const mutate of mutations) {
    const pair = releasePair()
    mutate(pair)
    assert.throws(
      () => validateUpgradeRuntimeEntry(pair),
      (error) => error?.code === 'INVALID_UPGRADE_RUNTIME_LOCK'
    )
  }
})

test('represents a first release only with the stable unsupported reason', () => {
  const unsupported = {
    pairManifestVersion: 1,
    reason: 'first_paperclip_release_no_prior_artifact',
    status: 'unsupported',
    target: { arch: 'arm64', platform: 'darwin' }
  }
  assert.deepEqual(validateUpgradeRuntimeEntry(unsupported), unsupported)
  assert.deepEqual(createUpgradeRuntimeAcquisitionPlan(unsupported), {
    reason: 'first_paperclip_release_no_prior_artifact',
    status: 'unsupported',
    target: { arch: 'arm64', platform: 'darwin' }
  })

  for (const invalid of [
    { ...unsupported, reason: 'missing_old_artifact' },
    { ...unsupported, oldRuntime: runtimeDescriptor() },
    { ...unsupported, fixturePath: 'fixtures/old' }
  ]) {
    assert.throws(
      () => validateUpgradeRuntimeEntry(invalid),
      (error) => error?.code === 'INVALID_UPGRADE_RUNTIME_LOCK'
    )
  }
})

test('keeps development fixtures in an independent schema and out of release pairs', () => {
  const fixture = {
    evidenceClass: 'development_fixture',
    fixtureSchemaVersion: 1,
    fixtureId: 'content-addressed-upgrade-state-machine-v1',
    target: { arch: 'x64', platform: 'darwin' },
    oldRuntime: runtimeDescriptor({
      evidenceClass: 'development_fixture',
      repositoryRelativePath: 'tests/fixtures/paperclip-upgrade/old.tar.zst'
    }),
    newRuntime: runtimeDescriptor({
      acquisitionDigest: digest('f'),
      evidenceClass: 'development_fixture',
      patchEpoch: 8,
      repositoryRelativePath: 'tests/fixtures/paperclip-upgrade/new.tar.zst',
      runtimeInputLockDigest: digest('1'),
      runtimeManifestDigest: digest('2'),
      schemaVersion: 2,
      sourceCommit: gitIdentity('3'),
      sourceTree: gitIdentity('4'),
      version: '2.0.0'
    })
  }
  assert.deepEqual(validateDevelopmentFixturePair(fixture), fixture)
  assert.throws(
    () => validateUpgradeRuntimeEntry(fixture),
    (error) => error?.code === 'INVALID_UPGRADE_RUNTIME_LOCK'
  )

  const disguised = releasePair()
  disguised.newRuntime = structuredClone(fixture.newRuntime)
  assert.throws(
    () => validateUpgradeRuntimeEntry(disguised),
    (error) => error?.code === 'INVALID_UPGRADE_RUNTIME_LOCK'
  )
})

test('does not accept a release pair whose old and new identity are effectively equal', () => {
  const pair = releasePair()
  for (const field of [
    'version',
    'sourceCommit',
    'sourceTree',
    'patchEpoch',
    'runtimeInputLockDigest',
    'schemaVersion',
    'protocolVersion',
    'artifactDigest',
    'runtimeManifestDigest'
  ]) {
    pair.newRuntime[field] = pair.oldRuntime[field]
  }
  pair.newRuntime.acquisition = structuredClone(pair.oldRuntime.acquisition)
  assert.throws(
    () => validateUpgradeRuntimeEntry(pair),
    (error) => error?.code === 'INVALID_UPGRADE_RUNTIME_LOCK'
  )
})
