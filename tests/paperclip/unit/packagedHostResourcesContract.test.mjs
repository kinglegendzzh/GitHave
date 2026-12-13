import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'scripts/paperclip/verify-packaged-host-resources.mjs'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-12B must provide scripts/paperclip/verify-packaged-host-resources.mjs'
)

const { parseArguments, verifyPackagedHostResources } = await import(
  pathToFileURL(implementationPath).href
)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function makeDescriptor(t, mutations = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-packaged-host-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const artifactPath = path.join(root, 'GitHave-Paperclip-2.0.0.dmg')
  const bytes = Buffer.from('deterministic packaged artifact fixture\n')
  fs.writeFileSync(artifactPath, bytes)
  const stat = fs.statSync(artifactPath)
  const unsigned = {
    adapterId: 'darwin-dmg-v1',
    arch: 'arm64',
    artifactDigest: sha256(bytes),
    artifactName: path.basename(artifactPath),
    artifactPath,
    artifactType: 'dmg',
    builderToolchainDigest: sha256('locked electron builder toolchain'),
    descriptorPath: `${artifactPath}.descriptor.json`,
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
    runtimeManifestDigest: sha256('runtime manifest'),
    support: { reason: 'development_only', state: 'DevelopmentOnly' }
  }
  const descriptor = {
    ...unsigned,
    descriptorDigest: sha256(JSON.stringify(unsigned)),
    ...mutations
  }
  fs.writeFileSync(descriptor.descriptorPath, JSON.stringify(descriptor))
  return descriptor
}

function createDriver(descriptor, mutations = {}) {
  const calls = []
  const driver = {
    assertClean(input) {
      calls.push({ input, stage: 'assertClean' })
      return { childCount: 0, sessionCount: 0, status: 'Verified' }
    },
    cleanup(input) {
      calls.push({ input, stage: 'cleanup' })
      return { status: 'Verified' }
    },
    closeTab(input) {
      calls.push({ input, stage: 'closeTab' })
      return { status: 'Verified' }
    },
    closeWindow(input) {
      calls.push({ input, stage: 'closeWindow' })
      return { status: 'Verified' }
    },
    install(input) {
      calls.push({ input, stage: 'install' })
      return { installationId: 'installation-1', status: 'Verified' }
    },
    launch(input) {
      calls.push({ input, stage: 'launch' })
      return { sessionId: 'packaged-session-1', status: 'Verified' }
    },
    exerciseFile(input) {
      calls.push({ input, stage: 'exerciseFile' })
      return {
        chunkDigest: sha256('file chunk'),
        fileId: 'file-1',
        listCount: 1,
        status: 'Verified'
      }
    },
    exerciseReview(input) {
      calls.push({ input, stage: 'exerciseReview' })
      return {
        consistency: 'managed_snapshot',
        evidenceCount: 1,
        evidenceState: 'bound',
        evidenceVerdict: 'passed',
        policyRequirementCount: 1,
        reviewState: 'verified_snapshot',
        status: 'Verified',
        verificationStatus: 'verified_snapshot'
      }
    },
    exerciseTerminal(input) {
      calls.push({ input, stage: 'exerciseTerminal' })
      return {
        activationKey: input.activationKey,
        closeObserved: true,
        outputObserved: true,
        resizeObserved: true,
        sameEventTurn: true,
        status: 'Verified',
        trusted: true,
        userActivation: true
      }
    }
  }
  return {
    calls,
    driver: Object.assign(driver, mutations),
    receipt: {
      collected: 5,
      descriptorDigest: descriptor.descriptorDigest,
      evidenceClass: 'development_driver',
      fileIdentity: descriptor.fileIdentity,
      skipped: 0,
      status: 'Verified'
    }
  }
}

test('drives the closed packaged Terminal, File, Review, and cleanup contract sequence', (t) => {
  const descriptor = makeDescriptor(t)
  const harness = createDriver(descriptor)
  const result = verifyPackagedHostResources(
    { artifactDescriptor: descriptor, mode: 'development' },
    harness.driver
  )
  assert.deepEqual(
    harness.calls.map((call) => call.stage),
    [
      'install',
      'launch',
      'exerciseTerminal',
      'exerciseTerminal',
      'exerciseFile',
      'exerciseReview',
      'closeTab',
      'closeWindow',
      'assertClean',
      'cleanup'
    ]
  )
  assert.deepEqual(
    harness.calls
      .filter((call) => call.stage === 'exerciseTerminal')
      .map((call) => call.input.activationKey),
    ['Enter', 'Space']
  )
  assert.equal(result.evidenceClass, 'development_driver')
  assert.equal(result.releaseEligible, false)
  assert.equal(result.descriptorDigest, descriptor.descriptorDigest)
  assert.deepEqual(result.fileIdentity, descriptor.fileIdentity)
})

test('requires trusted same-turn activation and exact verified review evidence', (t) => {
  const terminalCases = [
    { sameEventTurn: false },
    { trusted: false },
    { userActivation: false },
    { outputObserved: false },
    { resizeObserved: false },
    { closeObserved: false }
  ]
  for (const mutation of terminalCases) {
    const descriptor = makeDescriptor(t)
    const harness = createDriver(descriptor, {
      exerciseTerminal(input) {
        return {
          activationKey: input.activationKey,
          closeObserved: true,
          outputObserved: true,
          resizeObserved: true,
          sameEventTurn: true,
          status: 'Verified',
          trusted: true,
          userActivation: true,
          ...mutation
        }
      }
    })
    assert.throws(
      () =>
        verifyPackagedHostResources(
          { artifactDescriptor: descriptor, mode: 'development' },
          harness.driver
        ),
      (error) => error?.code === 'PACKAGED_HOST_TERMINAL_REJECTED'
    )
  }

  for (const mutation of [
    { evidenceCount: 0 },
    { evidenceCount: 2 },
    { evidenceState: 'unbound' },
    { evidenceVerdict: 'failed' },
    { policyRequirementCount: 0 },
    { consistency: 'live_unstable' },
    { verificationStatus: 'unverified' }
  ]) {
    const descriptor = makeDescriptor(t)
    const harness = createDriver(descriptor, {
      exerciseReview() {
        return {
          consistency: 'managed_snapshot',
          evidenceCount: 1,
          evidenceState: 'bound',
          evidenceVerdict: 'passed',
          policyRequirementCount: 1,
          reviewState: 'verified_snapshot',
          status: 'Verified',
          verificationStatus: 'verified_snapshot',
          ...mutation
        }
      }
    })
    assert.throws(
      () =>
        verifyPackagedHostResources(
          { artifactDescriptor: descriptor, mode: 'development' },
          harness.driver
        ),
      (error) => error?.code === 'PACKAGED_HOST_REVIEW_REJECTED'
    )
  }
})

test('accepts an honest live_unstable review while keeping stable review unsupported', (t) => {
  const descriptor = makeDescriptor(t)
  const harness = createDriver(descriptor, {
    exerciseReview(input) {
      harness.calls.push({ input, stage: 'exerciseReview' })
      return {
        consistency: 'live_unstable',
        evidenceCount: 0,
        evidenceState: 'missing',
        evidenceVerdict: 'unknown',
        policyRequirementCount: 1,
        reviewState: 'live_unstable',
        status: 'Verified',
        verificationStatus: 'unverified'
      }
    }
  })

  const result = verifyPackagedHostResources(
    { artifactDescriptor: descriptor, mode: 'development' },
    harness.driver
  )
  assert.equal(result.reviewState, 'live_unstable')
  assert.equal(result.stableReview, 'unsupported')
})

test('rejects a live review that claims verified snapshot evidence', (t) => {
  const descriptor = makeDescriptor(t)
  const harness = createDriver(descriptor, {
    exerciseReview() {
      return {
        consistency: 'live_unstable',
        evidenceCount: 1,
        evidenceState: 'bound',
        evidenceVerdict: 'passed',
        policyRequirementCount: 1,
        reviewState: 'live_unstable',
        status: 'Verified',
        verificationStatus: 'verified_snapshot'
      }
    }
  })
  assert.throws(
    () =>
      verifyPackagedHostResources(
        { artifactDescriptor: descriptor, mode: 'development' },
        harness.driver
      ),
    (error) => error?.code === 'PACKAGED_HOST_REVIEW_REJECTED'
  )
})

test('fails closed for descriptor drift, unsupported runner, skipped work, or leaked sessions', (t) => {
  const cases = [
    { descriptor: { artifactDigest: sha256('drift') } },
    { descriptor: { evidenceClass: 'development_fixture' } },
    { driver: { install: () => ({ status: 'Unsupported' }) } },
    { driver: { exerciseFile: () => ({ status: 'Skipped' }) } },
    { driver: { assertClean: () => ({ childCount: 1, sessionCount: 0, status: 'Verified' }) } }
  ]
  for (const mutation of cases) {
    const descriptor = makeDescriptor(t, mutation.descriptor)
    const harness = createDriver(descriptor, mutation.driver)
    assert.throws(
      () =>
        verifyPackagedHostResources(
          { artifactDescriptor: descriptor, mode: 'development' },
          harness.driver
        ),
      (error) => error?.code?.startsWith('PACKAGED_HOST_')
    )
  }
})

test('allows an actual unsupported-signed artifact only for development Host proof', (t) => {
  const descriptor = makeDescriptor(t, {
    support: { reason: 'publisher_evidence_not_verified', state: 'Unsupported' }
  })
  const harness = createDriver(descriptor)
  const result = verifyPackagedHostResources(
    { artifactDescriptor: descriptor, mode: 'development' },
    harness.driver
  )
  assert.equal(result.releaseEligible, false)
  assert.throws(
    () =>
      verifyPackagedHostResources(
        { artifactDescriptor: descriptor, mode: 'release' },
        createDriver(descriptor).driver
      ),
    (error) => error?.code === 'PACKAGED_HOST_UNSUPPORTED'
  )
})

test('accepts only an explicit descriptor CLI and contains no alternate app source', () => {
  assert.deepEqual(parseArguments(['--artifact-descriptor=/explicit/artifact.json']), {
    artifactDescriptorPath: '/explicit/artifact.json'
  })
  for (const argv of [
    [],
    ['--artifact-descriptor'],
    ['--artifact-descriptor=/a', '--artifact-descriptor=/b'],
    ['--app=/unpacked'],
    ['--dev-server=http://localhost']
  ]) {
    assert.throws(() => parseArguments(argv))
  }
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /readdir|glob|latest|download|fetch\s*\(|https?:|devServer|unpacked|mockIpc|tabStoreSpy/iu
  )
  assert.match(source, /createTrustedDesktopDriver/u)
  assert.match(source, /evidenceClass:\s*'packaged_actual'/u)
  assert.doesNotMatch(source, /A trusted packaged desktop runner is required/u)
})
