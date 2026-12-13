import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createPaperclipInstallerGate } from '../../../src/main/paperclip/PaperclipInstallerGate.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/release-platform.mjs')
const productionImplementationPath = path.join(
  repositoryRoot,
  'scripts/paperclip/release-platform-production.mjs'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-06P must provide scripts/paperclip/release-platform.mjs'
)
assert.equal(
  fs.existsSync(productionImplementationPath),
  true,
  'P7-06P must provide the real production dependency composition'
)

const { createReleasePlatformPlan, parseArguments, runReleasePlatform } = await import(
  pathToFileURL(implementationPath).href
)
const { createProductionReleasePlatformDependencies } = await import(
  pathToFileURL(productionImplementationPath).href
)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

const defaultOptions = Object.freeze({
  arch: process.arch === 'arm64' ? 'arm64' : 'x64',
  descriptorOut: `build/paperclip/darwin-${process.arch === 'arm64' ? 'arm64' : 'x64'}-artifact.json`,
  mode: 'development',
  offline: true,
  platform: 'darwin'
})

function createOpaqueArtifact(t) {
  const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-release-platform-'))
  t.after(() => fs.rmSync(stagingRoot, { force: true, recursive: true }))
  const attemptRoot = path.join(stagingRoot, 'attempt-release')
  fs.mkdirSync(attemptRoot)
  const artifactPath = path.join(attemptRoot, 'installer.artifact')
  const bytes = Buffer.from('release platform locked artifact\n')
  fs.writeFileSync(artifactPath, bytes)
  const stat = fs.statSync(artifactPath)
  const fileIdentity = {
    device: String(stat.dev),
    fileId: null,
    inode: String(stat.ino),
    mtimeMs: stat.mtimeMs,
    platform: process.platform,
    size: stat.size
  }
  const token = {
    arch: process.arch === 'arm64' ? 'arm64' : 'x64',
    artifactDigest: sha256(bytes),
    attemptId: 'attempt-release',
    backupDigest: sha256('release backup manifest'),
    expiresAt: 1_786_944_060_000,
    fromManifestDigest: sha256('old release runtime manifest'),
    fromSchemaVersion: 1,
    fromVersion: '1.0.0',
    installerAdapterId: 'darwin-installer-v1',
    issuedAt: 1_786_944_000_000,
    manifestDigest: sha256('release runtime manifest'),
    nonce: 'bd'.repeat(32),
    platform: 'darwin',
    stagedFileIdentity: fileIdentity,
    stagedFileName: 'installer.artifact',
    status: 'install_allowed',
    toSchemaVersion: 2,
    tokenSchemaVersion: 2,
    toVersion: '2.0.0',
    userDataIdentity: sha256('release-user-data'),
    writeFenceEpoch: 13
  }
  const tokenPath = path.join(attemptRoot, 'install-allowed.json')
  fs.writeFileSync(tokenPath, JSON.stringify(token))
  const gate = createPaperclipInstallerGate({
    now: () => 1_786_944_000_001,
    stagingRoot
  })
  const artifact = gate.consume({
    expectedBinding: {
      arch: token.arch,
      artifactDigest: token.artifactDigest,
      attemptId: token.attemptId,
      backupDigest: token.backupDigest,
      fromManifestDigest: token.fromManifestDigest,
      installerAdapterId: token.installerAdapterId,
      manifestDigest: token.manifestDigest,
      nonce: token.nonce,
      platform: token.platform,
      stagedFileIdentity: token.stagedFileIdentity,
      toSchemaVersion: token.toSchemaVersion,
      toVersion: token.toVersion,
      userDataIdentity: token.userDataIdentity,
      writeFenceEpoch: token.writeFenceEpoch
    },
    tokenPath
  })
  t.after(() => gate.release(artifact))
  return { artifact, fileIdentity, token }
}

function createHarness(t, options, mutations = {}) {
  const { mode } = options
  const fixture = createOpaqueArtifact(t)
  const events = []
  const descriptor = {
    arch: options.arch,
    artifactDigest: fixture.token.artifactDigest,
    artifactPath: '/explicit/packaging/GitHave-Paperclip-2.0.0.dmg',
    builderToolchainDigest: sha256('release builder toolchain'),
    descriptorDigest: sha256('release descriptor'),
    descriptorPath: path.join(repositoryRoot, options.descriptorOut),
    evidenceClass: 'actual_packaging',
    fileIdentity: fixture.fileIdentity,
    platform: 'darwin',
    runtimeManifestDigest: fixture.token.manifestDigest,
    support: { reason: null, state: 'Supported' },
    ...mutations.descriptor
  }

  function boundReceipt(status = 'Verified') {
    return {
      collected: 1,
      descriptorDigest: descriptor.descriptorDigest,
      fileIdentity: descriptor.fileIdentity,
      skipped: 0,
      status
    }
  }

  const dependencies = {
    assembleRuntime(input) {
      events.push({ input, stage: 'assembleRuntime' })
      return {
        runtimeManifestDigest: descriptor.runtimeManifestDigest,
        status: 'Verified'
      }
    },
    consumeInstallToken(input) {
      events.push({ input, stage: 'consumeInstallToken' })
      return fixture.artifact
    },
    createAdapter(input) {
      events.push({ input, stage: 'createAdapter' })
      return {
        confirmHandoff(artifact) {
          events.push({ args: [...arguments], artifact, stage: 'confirmHandoff' })
          return (
            mutations.adapter ??
            (mode === 'release'
              ? { reason: null, status: 'Supported' }
              : { reason: 'publisher_evidence_not_verified', status: 'Unsupported' })
          )
        },
        launch(artifact) {
          events.push({ args: [...arguments], artifact, stage: 'launch' })
          return (
            mutations.adapter ??
            (mode === 'release'
              ? { reason: null, status: 'Supported' }
              : { reason: 'publisher_evidence_not_verified', status: 'Unsupported' })
          )
        },
        verifyPublisher(artifact) {
          events.push({ args: [...arguments], artifact, stage: 'verifyPublisher' })
          return (
            mutations.adapter ??
            (mode === 'release'
              ? { reason: null, status: 'Supported' }
              : { reason: 'publisher_evidence_not_verified', status: 'Unsupported' })
          )
        }
      }
    },
    packageArtifact(input) {
      events.push({ input, stage: 'packageArtifact' })
      return descriptor
    },
    releaseGate(input) {
      events.push({ input, stage: 'releaseGate' })
      return (
        mutations.releaseGate ?? boundReceipt(mode === 'release' ? 'Verified' : 'DevelopmentOnly')
      )
    },
    stageInstall(input) {
      events.push({ input, stage: 'stageInstall' })
      return {
        descriptorDigest: descriptor.descriptorDigest,
        fileIdentity: descriptor.fileIdentity,
        tokenPath: '/app-owned/attempt/install-allowed.json'
      }
    },
    verifyLocks(input) {
      events.push({ input, stage: 'verifyLocks' })
      return { status: 'Verified' }
    },
    verifyPackagedHostResources(input) {
      events.push({ input, stage: 'verifyPackagedHostResources' })
      return mutations.packagedHost ?? boundReceipt()
    },
    verifyUpgrade(input) {
      events.push({ input, stage: 'verifyUpgrade' })
      return {
        ...boundReceipt(),
        evidenceClass: mode === 'release' ? 'release_pair' : 'development_fixture',
        ...mutations.upgrade
      }
    }
  }
  return { dependencies, descriptor, events, fixture }
}

for (const mode of ['development', 'release']) {
  test(`runs the closed ${mode} sequence with one descriptor and opaque artifact`, async (t) => {
    const options = { ...defaultOptions, mode }
    const harness = createHarness(t, options)
    const result = await runReleasePlatform(options, harness.dependencies)
    assert.deepEqual(
      harness.events.map((event) => event.stage),
      [
        'verifyLocks',
        'assembleRuntime',
        'packageArtifact',
        'stageInstall',
        'consumeInstallToken',
        'createAdapter',
        'verifyPublisher',
        'launch',
        'confirmHandoff',
        'verifyPackagedHostResources',
        'verifyUpgrade',
        'releaseGate'
      ]
    )
    for (const action of ['verifyPublisher', 'launch', 'confirmHandoff']) {
      const event = harness.events.find((candidate) => candidate.stage === action)
      assert.equal(event.args.length, 1)
      assert.equal(event.artifact, harness.fixture.artifact)
      assert.equal(JSON.stringify(event.artifact), '{}')
    }
    assert.equal(result.releaseEligible, mode === 'release')
    assert.equal(result.adapterStatus, mode === 'release' ? 'Supported' : 'Unsupported')
    assert.equal(result.evidenceClass, mode === 'release' ? 'release' : 'development_only')
    assert.equal(result.status, mode === 'release' ? 'Verified' : 'DevelopmentOnly')
    assert.equal(result.descriptorDigest, harness.descriptor.descriptorDigest)
    assert.equal(result.descriptorPath, harness.descriptor.descriptorPath)
    const upgradeEvent = harness.events.find((event) => event.stage === 'verifyUpgrade')
    assert.equal(upgradeEvent.input.mode, mode)
    assert.equal(upgradeEvent.input.descriptorPath, harness.descriptor.descriptorPath)
    assert.equal(upgradeEvent.input.descriptorDigest, harness.descriptor.descriptorDigest)
  })
}

test('fails release closed for fixture, unsupported, partial, skipped, or drifted evidence', async (t) => {
  const cases = [
    { descriptor: { evidenceClass: 'development_fixture' } },
    { descriptor: { support: { reason: 'unsigned', state: 'Unsupported' } } },
    { packagedHost: { collected: 0, skipped: 0, status: 'Verified' } },
    { packagedHost: { collected: 1, skipped: 1, status: 'Verified' } },
    { packagedHost: { collected: 1, skipped: 0, status: 'Partial' } },
    { packagedHost: { collected: 1, skipped: 0, status: 'Unknown' } },
    {
      packagedHost: {
        collected: 1,
        descriptorDigest: sha256('drifted descriptor'),
        fileIdentity: { drifted: true },
        skipped: 0,
        status: 'Verified'
      }
    },
    { adapter: { reason: 'publisher_unverified', status: 'Unsupported' } },
    { upgrade: { evidenceClass: 'development_fixture' } }
  ]
  for (const mutations of cases) {
    const options = { ...defaultOptions, mode: 'release' }
    const harness = createHarness(t, options, mutations)
    await assert.rejects(
      () => runReleasePlatform(options, harness.dependencies),
      (error) => error?.code?.startsWith('RELEASE_PLATFORM_')
    )
  }
})

test('accepts only the closed target, offline mode, and repository-relative descriptor output', () => {
  assert.deepEqual(
    parseArguments([
      '--platform=darwin',
      `--arch=${defaultOptions.arch}`,
      '--mode=development',
      '--offline',
      `--descriptor-out=${defaultOptions.descriptorOut}`
    ]),
    defaultOptions
  )
  for (const argv of [
    [],
    ['--mode=development'],
    ['--platform=darwin', '--arch=arm64', '--mode=production', '--offline', '--descriptor-out=build/paperclip/a.json'],
    ['--platform=darwin', '--arch=arm64', '--mode=development', '--descriptor-out=build/paperclip/a.json'],
    ['--platform=darwin', '--arch=ia32', '--mode=development', '--offline', '--descriptor-out=build/paperclip/a.json'],
    ['--platform=win32', '--arch=arm64', '--mode=development', '--offline', '--descriptor-out=build/paperclip/a.json'],
    ['--platform=darwin', '--arch=arm64', '--mode=development', '--offline', '--descriptor-out=/tmp/a.json'],
    ['--platform=darwin', '--arch=arm64', '--mode=development', '--offline', '--descriptor-out=build/../a.json'],
    ['--platform=darwin', '--arch=arm64', '--mode=development', '--offline', '--descriptor-out=build/paperclip/a.json', '--artifact=/tmp/other']
  ]) {
    assert.throws(() => parseArguments(argv))
  }
})

test('derives one fixed production layout and rejects an existing descriptor output', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-release-layout-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  fs.mkdirSync(path.join(root, 'build/paperclip'), { recursive: true })
  const options = { ...defaultOptions }
  const plan = createReleasePlatformPlan(options, { repositoryRoot: root })
  assert.equal(plan.descriptorPath, path.join(root, options.descriptorOut))
  assert.equal(plan.runtimeRoot, path.join(root, '.paperclip-dist', `darwin-${options.arch}`, 'runtime'))
  assert.equal(plan.outputDirectory, path.join(root, '.paperclip-dist', `darwin-${options.arch}`, 'package'))
  assert.equal(plan.cacheDirectory, path.join(root, '.cache', 'electron-builder', `darwin-${options.arch}`))
  fs.writeFileSync(plan.descriptorPath, '{}')
  assert.throws(
    () => createReleasePlatformPlan(options, { repositoryRoot: root }),
    (error) => error?.code === 'RELEASE_PLATFORM_DESCRIPTOR_EXISTS'
  )
})

test('always runs the private production cleanup hook without widening dependency keys', async (t) => {
  for (const failStage of [null, 'verifyPackagedHostResources']) {
    const options = { ...defaultOptions }
    const harness = createHarness(t, options)
    let cleanupCalls = 0
    if (failStage !== null) {
      harness.dependencies[failStage] = function rejectStage() {
        throw new Error('fixture stage failure')
      }
    }
    Object.defineProperty(harness.dependencies, 'cleanup', {
      enumerable: false,
      value() {
        cleanupCalls += 1
      }
    })
    if (failStage === null) {
      await runReleasePlatform(options, harness.dependencies)
    } else {
      await assert.rejects(() => runReleasePlatform(options, harness.dependencies))
    }
    assert.equal(cleanupCalls, 1)
    assert.equal(Object.keys(harness.dependencies).includes('cleanup'), false)
  }
})

test('composes the development platform through real authority seams and restores the artifact', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-release-production-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const plan = {
    cacheDirectory: path.join(root, 'cache'),
    descriptorPath: path.join(root, 'descriptor', 'artifact.json'),
    outputDirectory: path.join(root, 'package'),
    repositoryRoot,
    runtimeRoot: path.join(root, 'runtime'),
    target: `darwin-${defaultOptions.arch}`
  }
  for (const directory of [
    plan.cacheDirectory,
    path.dirname(plan.descriptorPath)
  ]) {
    fs.mkdirSync(directory, { recursive: true })
  }
  const events = []
  let descriptor
  let released = false
  const dependencies = createProductionReleasePlatformDependencies(
    { options: defaultOptions, plan },
    {
      commandRunner(invocation) {
        events.push(invocation.operation)
        if (invocation.operation === 'assemble-runtime') {
          fs.mkdirSync(plan.runtimeRoot, { recursive: true })
          fs.writeFileSync(
            path.join(plan.runtimeRoot, 'runtime-manifest.json'),
            '{"manifestSchemaVersion":1}\n'
          )
        }
        if (invocation.operation === 'verify-upgrade') {
          return {
            signal: null,
            status: 0,
            stdout: JSON.stringify({
              collected: 3,
              evidenceClass: 'development_fixture',
              skipped: 0,
              status: 'Verified'
            })
          }
        }
        return { signal: null, status: 0, stdout: '' }
      },
      createInstallerAdapterRegistry() {
        events.push('create-adapter-registry')
        return {
          confirmHandoff() {
            return { reason: 'publisher_evidence_not_verified', status: 'Unsupported' }
          },
          inspectBinding() {
            return descriptor
          },
          launch() {
            return { reason: 'publisher_evidence_not_verified', status: 'Unsupported' }
          },
          verifyPublisher() {
            return { reason: 'publisher_evidence_not_verified', status: 'Unsupported' }
          }
        }
      },
      createPaperclipInstallerGate() {
        return {
          consume() {
            events.push('consume-install-token')
            return Object.freeze(Object.create(null))
          },
          inspect() {
            return null
          },
          release() {
            released = true
            return true
          }
        }
      },
      createPaperclipUpgradeCoordinator() {
        return {
          async authorizeInstall(input) {
            events.push('authorize-install')
            const attemptRoot = path.join(plan.outputDirectory, '.upgrade-staging', input.attemptId)
            fs.mkdirSync(attemptRoot)
            const stagedArtifactPath = path.join(attemptRoot, 'installer.artifact')
            fs.renameSync(input.installerSourcePath, stagedArtifactPath)
            const tokenPath = path.join(attemptRoot, 'install-allowed.json')
            fs.writeFileSync(tokenPath, '{}')
            return {
              installAllowedToken: {
                arch: descriptor.arch,
                artifactDigest: descriptor.artifactDigest,
                attemptId: input.attemptId,
                backupDigest: sha256('backup'),
                fromManifestDigest: sha256('old manifest'),
                installerAdapterId: descriptor.adapterId,
                manifestDigest: descriptor.runtimeManifestDigest,
                nonce: 'a1'.repeat(32),
                platform: descriptor.platform,
                stagedFileIdentity: descriptor.fileIdentity,
                toSchemaVersion: 2,
                toVersion: '2.0.0',
                userDataIdentity: input.userDataIdentity,
                writeFenceEpoch: input.epoch
              },
              stagedArtifactPath,
              status: 'install_authorized',
              tokenPath
            }
          },
          claimInstallToken() {
            return null
          },
          prepareExit() {
            return null
          }
        }
      },
      packageArtifact(inputs, packageOptions) {
        events.push('package-artifact')
        assert.equal(packageOptions.descriptorPath, plan.descriptorPath)
        assert.equal(fs.statSync(inputs.outputDirectory).isDirectory(), true)
        const artifactPath = path.join(inputs.outputDirectory, 'GitHave-Paperclip-2.0.0.dmg')
        const bytes = Buffer.from('one production composition artifact\n')
        fs.writeFileSync(artifactPath, bytes)
        const stat = fs.statSync(artifactPath)
        descriptor = {
          adapterId: 'darwin-signed-zip-v1',
          arch: inputs.arch,
          artifactDigest: sha256(bytes),
          artifactName: path.basename(artifactPath),
          artifactPath,
          artifactType: 'dmg',
          builderToolchainDigest: sha256('builder'),
          descriptorDigest: sha256('descriptor'),
          descriptorPath: packageOptions.descriptorPath,
          evidenceClass: 'actual_packaging',
          fileIdentity: {
            device: String(stat.dev),
            fileId: null,
            inode: String(stat.ino),
            mtimeMs: stat.mtimeMs,
            platform: process.platform,
            size: stat.size
          },
          platform: 'darwin',
          runtimeManifestDigest: sha256(
            fs.readFileSync(path.join(plan.runtimeRoot, 'runtime-manifest.json'))
          ),
          support: { reason: 'publisher_evidence_not_verified', state: 'Unsupported' }
        }
        fs.writeFileSync(plan.descriptorPath, JSON.stringify(descriptor))
        return descriptor
      },
      verifyActualPackagedHostResourcesWithArtifact(input) {
        events.push('verify-packaged-host')
        assert.equal(Object.keys(input.verifiedArtifact).length, 0)
        return boundReceiptForProduction(descriptor, 'Verified')
      }
    }
  )

  function boundReceiptForProduction(candidate, status) {
    return {
      collected: 1,
      descriptorDigest: candidate.descriptorDigest,
      fileIdentity: candidate.fileIdentity,
      skipped: 0,
      status
    }
  }

  const result = await runReleasePlatform(defaultOptions, dependencies)
  assert.equal(result.status, 'DevelopmentOnly')
  assert.equal(released, true)
  assert.equal(fs.existsSync(descriptor.artifactPath), true)
  assert.deepEqual(events, [
    'verify-locks',
    'assemble-runtime',
    'package-artifact',
    'authorize-install',
    'consume-install-token',
    'create-adapter-registry',
    'verify-packaged-host',
    'verify-upgrade'
  ])
})

test('contains no second packaging path or unconditional production dependency failure', () => {
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /readdir|glob|electron-updater|download|fetch\s*\(|https?:|latest|\bfind\b/iu
  )
  assert.doesNotMatch(source, /Release platform runtime dependencies are not wired/u)
  const productionSource = fs.readFileSync(productionImplementationPath, 'utf8')
  for (const authority of [
    'packageArtifact',
    'createPaperclipUpgradeCoordinator',
    'createPaperclipInstallerGate',
    'createInstallerAdapterRegistry',
    'verifyActualPackagedHostResourcesWithArtifact'
  ]) {
    assert.match(productionSource, new RegExp(`\\b${authority}\\b`, 'u'))
  }
  assert.doesNotMatch(
    productionSource,
    /readdir|glob|latest|download|fetch\s*\(|https?:|npx|electron-builder(?:\.cmd)?['"]/iu
  )
})
