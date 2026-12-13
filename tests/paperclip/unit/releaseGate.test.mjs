import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/release-gate.mjs')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-14 must provide scripts/paperclip/release-gate.mjs'
)

const { createProductionReleaseGateDependencies, parseArguments, runReleaseGate } = await import(
  pathToFileURL(implementationPath).href
)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function makeDescriptor(t, platform = 'darwin') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-release-gate-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const artifactPath = path.join(root, `GitHave-Paperclip-2.0.0-${platform}.artifact`)
  const artifactBytes = Buffer.from(`actual ${platform} release artifact\n`)
  fs.writeFileSync(artifactPath, artifactBytes)
  const stat = fs.statSync(artifactPath)
  const descriptorPath = `${artifactPath}.descriptor.json`
  const unsigned = {
    adapterId: `${platform}-installer-v1`,
    arch: 'x64',
    artifactDigest: sha256(artifactBytes),
    artifactName: path.basename(artifactPath),
    artifactPath,
    artifactType: platform === 'darwin' ? 'dmg' : platform === 'win32' ? 'nsis' : 'appimage',
    builderToolchainDigest: sha256('builder toolchain'),
    descriptorPath,
    evidenceClass: 'actual_packaging',
    fileIdentity: {
      device: String(stat.dev),
      fileId: null,
      inode: String(stat.ino),
      mtimeMs: stat.mtimeMs,
      platform: process.platform,
      size: stat.size
    },
    platform,
    runtimeManifestDigest: sha256('runtime manifest'),
    support: { reason: null, state: 'Supported' }
  }
  const descriptor = {
    ...unsigned,
    descriptorDigest: sha256(canonicalJson(unsigned))
  }
  fs.writeFileSync(descriptorPath, JSON.stringify(descriptor))
  return descriptor
}

function createHarness(descriptor, mutations = {}) {
  const events = []
  function bound(extra = {}) {
    return {
      collected: 1,
      descriptorDigest: descriptor.descriptorDigest,
      fileIdentity: descriptor.fileIdentity,
      skipped: 0,
      status: 'Verified',
      ...extra
    }
  }
  const dependencies = {
    verifyCliLocks(input) {
      events.push({ input, stage: 'verifyCliLocks' })
      return mutations.cli ?? bound({ claude: 'Verified', codex: 'Verified' })
    },
    verifyInstaller(input) {
      events.push({ input, stage: 'verifyInstaller' })
      return mutations.installer ?? bound({ publisher: 'Verified', signature: 'Verified' })
    },
    verifyLifecycle(input) {
      events.push({ input, stage: 'verifyLifecycle' })
      return (
        mutations.lifecycle ??
        bound({
          firstMigrate: true,
          install: true,
          launchNonce: 'launch-nonce-1',
          query: true,
          restart: true,
          runtimeManifestDigest: descriptor.runtimeManifestDigest,
          stop: true,
          userDataIdentity: 'user-data-identity-1'
        })
      )
    },
    verifyPackagedHostResources(input) {
      events.push({ input, stage: 'verifyPackagedHostResources' })
      return mutations.packaged ?? bound({ evidenceClass: 'packaged_actual' })
    },
    verifyProcessRecovery(input) {
      events.push({ input, stage: 'verifyProcessRecovery' })
      if (descriptor.platform === 'win32') {
        return (
          mutations.recovery ??
          bound({
            assignBeforeResume: true,
            helperCrashTreeKilled: true,
            nestedChildKilled: true,
            parentCrashTreeKilled: true,
            peArch: 'x64',
            pidReuseRejected: true,
            publisher: 'Verified',
            suspendedCreate: true
          })
        )
      }
      return (
        mutations.recovery ??
        bound({
          mainControlPipeEofRecovered: true,
          noOrphans: true,
          supervisorCrashRecovered: true
        })
      )
    },
    verifyRuntimeClosure(input) {
      events.push({ input, stage: 'verifyRuntimeClosure' })
      return (
        mutations.closure ??
        bound({
          dynamicDependencies: 'Verified',
          executablePluginAllowlist: 'Verified',
          fileHashes: 'Verified',
          licenses: 'Verified',
          sbom: 'Verified'
        })
      )
    },
    verifySnapshotCapability(input) {
      events.push({ input, stage: 'verifySnapshotCapability' })
      return mutations.snapshot ?? bound({ capability: 'Supported' })
    },
    verifyUpgrade(input) {
      events.push({ input, stage: 'verifyUpgrade' })
      return mutations.upgrade ?? bound({ evidenceClass: 'release_pair' })
    }
  }
  return { dependencies, events }
}

for (const platform of ['darwin', 'linux', 'win32']) {
  test(`runs the closed ${platform} release gate with one descriptor identity`, (t) => {
    const descriptor = makeDescriptor(t, platform)
    const harness = createHarness(descriptor)
    const receipt = runReleaseGate(
      { artifactDescriptorPath: descriptor.descriptorPath },
      harness.dependencies
    )
    assert.deepEqual(
      harness.events.map((event) => event.stage),
      [
        'verifyInstaller',
        'verifyLifecycle',
        'verifyUpgrade',
        'verifyPackagedHostResources',
        'verifyCliLocks',
        'verifyRuntimeClosure',
        'verifyProcessRecovery',
        'verifySnapshotCapability'
      ]
    )
    assert.equal(receipt.status, 'Verified')
    assert.equal(receipt.releaseEligible, true)
    assert.equal(receipt.descriptorDigest, descriptor.descriptorDigest)
    for (const event of harness.events) {
      assert.equal(event.input.descriptorDigest, descriptor.descriptorDigest)
      assert.equal(event.input.artifactDescriptorPath, descriptor.descriptorPath)
      assert.deepEqual(event.input.fileIdentity, descriptor.fileIdentity)
    }
  })
}

test('rejects incomplete, skipped, partial, unknown, or drifted stage evidence', (t) => {
  const cases = [
    { installer: { status: 'Unsupported' } },
    { lifecycle: { collected: 0, skipped: 0, status: 'Verified' } },
    { upgrade: { collected: 1, skipped: 1, status: 'Verified' } },
    { packaged: { collected: 1, skipped: 0, status: 'Partial' } },
    { cli: { collected: 1, skipped: 0, status: 'Unknown' } },
    {
      closure: {
        collected: 1,
        descriptorDigest: sha256('drift'),
        fileIdentity: { drifted: true },
        skipped: 0,
        status: 'Verified'
      }
    },
    { snapshot: { capability: 'Unsupported', collected: 1, skipped: 0, status: 'Verified' } }
  ]
  for (const mutation of cases) {
    const descriptor = makeDescriptor(t)
    const harness = createHarness(descriptor, mutation)
    assert.throws(
      () =>
        runReleaseGate({ artifactDescriptorPath: descriptor.descriptorPath }, harness.dependencies),
      (error) => error?.code?.startsWith('PAPERCLIP_RELEASE_')
    )
  }
})

test('requires complete lifecycle identity without a userData path', (t) => {
  for (const mutation of [
    { launchNonce: null },
    { runtimeManifestDigest: sha256('drift') },
    { userDataIdentity: null },
    { install: false },
    { firstMigrate: false },
    { query: false },
    { stop: false },
    { restart: false },
    { userDataPath: '/private/user-data' }
  ]) {
    const descriptor = makeDescriptor(t)
    const baseline = createHarness(descriptor).dependencies.verifyLifecycle({})
    const harness = createHarness(descriptor, { lifecycle: { ...baseline, ...mutation } })
    assert.throws(
      () =>
        runReleaseGate({ artifactDescriptorPath: descriptor.descriptorPath }, harness.dependencies),
      (error) => error?.code === 'PAPERCLIP_RELEASE_LIFECYCLE_REJECTED'
    )
  }
})

test('requires platform-specific crash recovery and complete runtime closure', (t) => {
  const darwin = makeDescriptor(t, 'darwin')
  for (const field of ['mainControlPipeEofRecovered', 'supervisorCrashRecovered', 'noOrphans']) {
    const baseline = createHarness(darwin).dependencies.verifyProcessRecovery({})
    const harness = createHarness(darwin, { recovery: { ...baseline, [field]: false } })
    assert.throws(
      () => runReleaseGate({ artifactDescriptorPath: darwin.descriptorPath }, harness.dependencies),
      (error) => error?.code === 'PAPERCLIP_RELEASE_RECOVERY_REJECTED'
    )
  }

  const windows = makeDescriptor(t, 'win32')
  for (const field of [
    'suspendedCreate',
    'assignBeforeResume',
    'nestedChildKilled',
    'parentCrashTreeKilled',
    'helperCrashTreeKilled',
    'pidReuseRejected'
  ]) {
    const baseline = createHarness(windows).dependencies.verifyProcessRecovery({})
    const harness = createHarness(windows, { recovery: { ...baseline, [field]: false } })
    assert.throws(
      () =>
        runReleaseGate({ artifactDescriptorPath: windows.descriptorPath }, harness.dependencies),
      (error) => error?.code === 'PAPERCLIP_RELEASE_RECOVERY_REJECTED'
    )
  }

  for (const field of [
    'fileHashes',
    'sbom',
    'licenses',
    'dynamicDependencies',
    'executablePluginAllowlist'
  ]) {
    const descriptor = makeDescriptor(t)
    const baseline = createHarness(descriptor).dependencies.verifyRuntimeClosure({})
    const harness = createHarness(descriptor, {
      closure: { ...baseline, [field]: 'Unknown' }
    })
    assert.throws(
      () =>
        runReleaseGate({ artifactDescriptorPath: descriptor.descriptorPath }, harness.dependencies),
      (error) => error?.code === 'PAPERCLIP_RELEASE_CLOSURE_REJECTED'
    )
  }
})

test('accepts only an explicit descriptor and has no directory discovery or network fallback', (t) => {
  const descriptor = makeDescriptor(t)
  assert.deepEqual(parseArguments([`--artifact-descriptor=${descriptor.descriptorPath}`]), {
    artifactDescriptorPath: descriptor.descriptorPath
  })
  for (const argv of [
    [],
    ['--artifact-descriptor'],
    ['--artifact-descriptor=/a', '--artifact-descriptor=/b'],
    ['--dist=/tmp/release'],
    ['--artifact=/tmp/guess']
  ]) {
    assert.throws(() => parseArguments(argv))
  }
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /readdir|glob|latest|download|fetch\s*\(|https?:|\.cache|dist[/\\]|\bfind\b/iu
  )
  assert.doesNotMatch(source, /Release evidence dependencies are unavailable/u)
})

test('composes honest production evidence from explicit locks without promoting metadata', (t) => {
  const descriptor = makeDescriptor(t)
  const dependencies = createProductionReleaseGateDependencies({
    artifactDescriptorPath: descriptor.descriptorPath,
    repositoryRoot
  })
  assert.deepEqual(Object.keys(dependencies).sort(), [
    'verifyCliLocks',
    'verifyInstaller',
    'verifyLifecycle',
    'verifyPackagedHostResources',
    'verifyProcessRecovery',
    'verifyRuntimeClosure',
    'verifySnapshotCapability',
    'verifyUpgrade'
  ])
  const input = {
    artifactDescriptorPath: descriptor.descriptorPath,
    descriptorDigest: descriptor.descriptorDigest,
    fileIdentity: descriptor.fileIdentity,
    platform: descriptor.platform,
    runtimeManifestDigest: descriptor.runtimeManifestDigest
  }
  assert.deepEqual(dependencies.verifyInstaller(input), {
    collected: 0,
    descriptorDigest: descriptor.descriptorDigest,
    fileIdentity: descriptor.fileIdentity,
    publisher: 'Unknown',
    signature: 'Unknown',
    skipped: 0,
    status: 'Unknown'
  })
  assert.equal(dependencies.verifyCliLocks(input).codex, 'Unknown')
  assert.equal(dependencies.verifySnapshotCapability(input).capability, 'Unsupported')
  assert.deepEqual(
    {
      reason: dependencies.verifyUpgrade(input).reason,
      status: dependencies.verifyUpgrade(input).status
    },
    {
      reason: 'unsupported:first_paperclip_release_no_prior_artifact',
      status: 'Unsupported'
    }
  )
  assert.throws(
    () => runReleaseGate({ artifactDescriptorPath: descriptor.descriptorPath }, dependencies),
    (error) => error?.code === 'PAPERCLIP_RELEASE_INSTALLER_REJECTED'
  )
})
