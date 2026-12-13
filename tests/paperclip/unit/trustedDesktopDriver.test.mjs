import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createPaperclipInstallerGate } from '../../../src/main/paperclip/PaperclipInstallerGate.js'
import {
  createDarwinTrustedDesktopDriver,
  createTrustedDesktopDriverFromVerifiedArtifact
} from '../../../scripts/paperclip/trusted-desktop-driver.mjs'
import { verifyActualPackagedHostResourcesWithArtifact } from '../../../scripts/paperclip/verify-packaged-host-resources.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const descriptor = Object.freeze({
  arch: 'arm64',
  artifactDigest: 'a'.repeat(64),
  artifactPath: '/external/package/GitHave-Paperclip-2.0.0-darwin-arm64.dmg',
  descriptorDigest: 'b'.repeat(64),
  platform: 'darwin'
})
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function createHarness(
  factoryInput = { artifactDescriptor: descriptor, repositoryRoot },
  factory = createDarwinTrustedDesktopDriver,
  dependencyOverrides = {}
) {
  const events = []
  const driver = factory(
    factoryInput,
    {
      assertRegularFile(filePath) {
        events.push({ filePath, stage: 'assertRegularFile' })
      },
      commandRunner(invocation) {
        events.push({ invocation, stage: 'command' })
        return { signal: null, status: 0 }
      },
      createNonce() {
        return 'packaged-host-nonce-1'
      },
      killProcess(pid) {
        events.push({ pid, stage: 'killProcess' })
      },
      makeMountRoot() {
        events.push({ stage: 'makeMountRoot' })
        return '/private/tmp/.packaged-host-mount-fixed'
      },
      makeTempRoot() {
        events.push({ stage: 'makeTempRoot' })
        return '/external/package/.packaged-host-e2e-fixed'
      },
      removeTree(root) {
        events.push({ root, stage: 'removeTree' })
      },
      runWorker(input) {
        events.push({ input, stage: 'worker' })
        if (input.action === 'await-ready') {
          return { sessionId: 'desktop-session-1', status: 'Verified' }
        }
        if (input.action === 'terminal') {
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
        if (input.action === 'file') {
          return {
            chunkDigest: 'c'.repeat(64),
            fileId: input.fileId,
            listCount: 1,
            status: 'Verified'
          }
        }
        if (input.action === 'review') {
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
        if (input.action === 'close-tab' || input.action === 'close-window') {
          return { status: 'Verified' }
        }
        if (input.action === 'assert-clean') {
          return { childCount: 0, sessionCount: 0, status: 'Verified' }
        }
        throw new Error(`unexpected worker action ${input.action}`)
      },
      spawnApp(invocation) {
        events.push({ invocation, stage: 'spawnApp' })
        return { pid: 4242 }
      },
      ...dependencyOverrides
    }
  )
  return { driver, events }
}

function createVerifiedArtifact(t) {
  const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-trusted-desktop-'))
  t.after(() => fs.rmSync(stagingRoot, { force: true, recursive: true }))
  const attemptRoot = path.join(stagingRoot, 'attempt-desktop')
  fs.mkdirSync(attemptRoot)
  const artifactPath = path.join(attemptRoot, 'installer.artifact')
  const bytes = Buffer.from('opaque trusted desktop artifact\n')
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
    arch: 'arm64',
    artifactDigest: sha256(bytes),
    attemptId: 'attempt-desktop',
    backupDigest: sha256('desktop backup'),
    expiresAt: 1_786_944_060_000,
    fromManifestDigest: sha256('old desktop runtime'),
    fromSchemaVersion: 1,
    fromVersion: '1.0.0',
    installerAdapterId: 'darwin-dmg-v1',
    issuedAt: 1_786_944_000_000,
    manifestDigest: sha256('desktop runtime'),
    nonce: 'c7'.repeat(32),
    platform: 'darwin',
    stagedFileIdentity: fileIdentity,
    stagedFileName: 'installer.artifact',
    status: 'install_allowed',
    toSchemaVersion: 2,
    tokenSchemaVersion: 2,
    toVersion: '2.0.0',
    userDataIdentity: sha256('desktop user data'),
    writeFenceEpoch: 17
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
  const unsignedDescriptor = {
    adapterId: token.installerAdapterId,
    arch: token.arch,
    artifactDigest: token.artifactDigest,
    artifactName: 'GitHave-Paperclip-2.0.0-darwin-arm64.dmg',
    artifactPath: path.join(stagingRoot, 'original-artifact-no-longer-present.dmg'),
    artifactType: 'dmg',
    builderToolchainDigest: sha256('desktop builder'),
    descriptorPath: path.join(stagingRoot, 'artifact-descriptor.json'),
    evidenceClass: 'actual_packaging',
    fileIdentity,
    platform: token.platform,
    runtimeManifestDigest: token.manifestDigest,
    support: { reason: 'publisher_evidence_not_verified', state: 'Unsupported' }
  }
  const artifactDescriptor = {
    ...unsignedDescriptor,
    descriptorDigest: sha256(JSON.stringify(unsignedDescriptor))
  }
  fs.writeFileSync(artifactDescriptor.descriptorPath, JSON.stringify(artifactDescriptor))
  return { artifact, artifactDescriptor, gate, stagedArtifactPath: artifactPath }
}

test('mounts one explicit DMG and launches only the fixed packaged executable', () => {
  const harness = createHarness()
  assert.deepEqual(Object.keys(harness.driver).sort(), [
    'assertClean',
    'cleanup',
    'closeTab',
    'closeWindow',
    'exerciseFile',
    'exerciseReview',
    'exerciseTerminal',
    'install',
    'launch'
  ])
  const installation = harness.driver.install({ artifactDescriptor: descriptor })
  const session = harness.driver.launch({
    descriptorDigest: descriptor.descriptorDigest,
    installationId: installation.installationId
  })
  assert.equal(installation.status, 'Verified')
  assert.equal(session.status, 'Verified')

  const mount = harness.events.find(
    (event) => event.stage === 'command' && event.invocation.operation === 'mount-dmg'
  )
  assert.equal(mount.invocation.executable, '/usr/bin/hdiutil')
  assert.deepEqual(mount.invocation.args.slice(0, 4), [
    'attach',
    '-readonly',
    '-nobrowse',
    '-mountpoint'
  ])
  assert.equal(mount.invocation.args.at(-1), descriptor.artifactPath)
  assert.equal(mount.invocation.args.at(-2), '/private/tmp/.packaged-host-mount-fixed/mount')
  assert.equal(mount.invocation.shell, false)

  const signatures = harness.events.filter(
    (event) => event.stage === 'command' && event.invocation.operation === 'verify-app-signature'
  )
  assert.equal(signatures.length, 1)
  const signature = signatures[0]
  assert.equal(signature.invocation.executable, '/usr/bin/codesign')
  assert.deepEqual(signature.invocation.args.slice(0, 3), ['--verify', '--deep', '--strict'])
  assert.equal(signature.invocation.args.at(-1).endsWith('/GitHave.app'), true)
  assert.equal(signature.invocation.shell, false)

  const installCopy = harness.events.find(
    (event) => event.stage === 'command' && event.invocation.operation === 'install-app-copy'
  )
  assert.equal(installCopy.invocation.executable, '/usr/bin/ditto')
  assert.deepEqual(installCopy.invocation.args, [
    '/private/tmp/.packaged-host-mount-fixed/mount/GitHave.app',
    '/external/package/.packaged-host-e2e-fixed/installed/GitHave.app'
  ])
  assert.equal(
    signature.invocation.args.at(-1),
    '/external/package/.packaged-host-e2e-fixed/installed/GitHave.app'
  )

  const launch = harness.events.find((event) => event.stage === 'spawnApp').invocation
  assert.equal(
    launch.executable,
    '/external/package/.packaged-host-e2e-fixed/installed/GitHave.app/Contents/MacOS/GitHave'
  )
  assert.deepEqual(launch.args, [
    '--remote-debugging-port=0',
    '--githave-packaged-host-e2e-control-fd=3',
    '--user-data-dir=/external/package/.packaged-host-e2e-fixed/user-data'
  ])
  assert.deepEqual(launch.controlInput, {
    nonce: 'packaged-host-nonce-1',
    operation: 'seed-packaged-host',
    repositoryRoot,
    schemaVersion: 1
  })
  assert.deepEqual(Object.keys(launch.env).sort(), ['HOME', 'LANG', 'LC_ALL', 'PATH', 'TMPDIR'])
  assert.equal(launch.shell, false)
  const source = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/trusted-desktop-driver.mjs'),
    'utf8'
  )
  assert.match(source, /stdio:\s*\['ignore',\s*'ignore',\s*'ignore',\s*'pipe'\]/u)
  assert.match(source, /\.stdio\[3\]\.end/u)
  assert.doesNotMatch(source, /env\.[A-Z_]*E2E|process\.env\.[A-Z_]*E2E/u)
})

test('rejects an invalid packaged app signature before Electron launch', () => {
  const events = []
  const harness = createHarness(undefined, undefined, {
    commandRunner(invocation) {
      events.push(invocation)
      return {
        signal: null,
        status: invocation.operation === 'verify-app-signature' ? 1 : 0
      }
    },
    spawnApp() {
      events.push({ operation: 'spawn-app' })
      return { pid: 4242 }
    }
  })
  assert.throws(
    () => harness.driver.install({ artifactDescriptor: descriptor }),
    (error) => error?.code === 'PACKAGED_HOST_INSTALL_REJECTED'
  )
  assert.equal(events.some((event) => event.operation === 'verify-app-signature'), true)
  assert.equal(events.some((event) => event.operation === 'spawn-app'), false)
  assert.equal(events.some((event) => event.operation === 'detach-dmg'), true)
  assert.equal(harness.events.some((event) => event.stage === 'removeTree'), true)
  assert.deepEqual(
    harness.events
      .filter((event) => event.stage === 'removeTree')
      .map((event) => event.root)
      .sort(),
    ['/external/package/.packaged-host-e2e-fixed', '/private/tmp/.packaged-host-mount-fixed']
  )
})

test('reports packaged app logs when the desktop worker cannot become ready', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-trusted-desktop-logs-'))
  const mountRoot = path.join(root, 'mount-owner')
  const tempRoot = path.join(root, 'desktop-owner')
  fs.mkdirSync(path.join(mountRoot, 'mount'), { recursive: true })
  for (const directory of ['installed', 'logs', 'tmp', 'user-data']) {
    fs.mkdirSync(path.join(tempRoot, directory), { recursive: true })
  }
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const harness = createHarness(undefined, undefined, {
    makeMountRoot() {
      return mountRoot
    },
    makeTempRoot() {
      return tempRoot
    },
    runWorker() {
      throw new Error('worker-cdp-timeout')
    },
    spawnApp() {
      fs.writeFileSync(
        path.join(tempRoot, 'logs', 'packaged-app.stderr.log'),
        'packaged-main-startup-marker\n'
      )
      return { pid: 4242 }
    }
  })
  const installation = harness.driver.install({ artifactDescriptor: descriptor })
  assert.throws(
    () =>
      harness.driver.launch({
        descriptorDigest: descriptor.descriptorDigest,
        installationId: installation.installationId
      }),
    (error) =>
      error?.code === 'PACKAGED_HOST_DRIVER_FAILED' &&
      error.message.includes('worker-cdp-timeout') &&
      error.message.includes('packaged-main-startup-marker')
  )
})

test('delegates only closed native-input/resource actions and cleans the owned root', () => {
  const harness = createHarness()
  const installation = harness.driver.install({ artifactDescriptor: descriptor })
  const session = harness.driver.launch({
    descriptorDigest: descriptor.descriptorDigest,
    installationId: installation.installationId
  })
  for (const activationKey of ['Enter', 'Space']) {
    assert.equal(
      harness.driver.exerciseTerminal({
        activationKey,
        controlId: 'paperclip-terminal-open',
        sessionId: session.sessionId
      }).activationKey,
      activationKey
    )
  }
  assert.equal(
    harness.driver.exerciseFile({
      companyId: 'company-packaged-e2e',
      fileId: 'file-packaged-e2e',
      sessionId: session.sessionId
    }).status,
    'Verified'
  )
  assert.equal(
    harness.driver.exerciseReview({
      reviewId: 'review-packaged-e2e',
      sessionId: session.sessionId
    }).reviewState,
    'live_unstable'
  )
  assert.equal(harness.driver.closeTab({ sessionId: session.sessionId }).status, 'Verified')
  assert.equal(harness.driver.closeWindow({ sessionId: session.sessionId }).status, 'Verified')
  assert.deepEqual(
    harness.driver.assertClean({
      installationId: installation.installationId,
      sessionId: session.sessionId
    }),
    { childCount: 0, sessionCount: 0, status: 'Verified' }
  )
  assert.equal(
    harness.driver.cleanup({
      installationId: installation.installationId,
      sessionId: session.sessionId
    }).status,
    'Verified'
  )
  const actions = harness.events
    .filter((event) => event.stage === 'worker')
    .map((event) => event.input.action)
  assert.deepEqual(actions, [
    'await-ready',
    'terminal',
    'terminal',
    'file',
    'review',
    'close-tab',
    'close-window',
    'assert-clean'
  ])
  assert.equal(harness.events.some((event) => event.stage === 'killProcess'), true)
  assert.equal(harness.events.some((event) => event.stage === 'removeTree'), true)
})

test('rejects descriptor/session drift and does not mount or launch twice', () => {
  const harness = createHarness()
  assert.throws(() => harness.driver.install({ artifactDescriptor: { ...descriptor } }))
  const installation = harness.driver.install({ artifactDescriptor: descriptor })
  assert.throws(() => harness.driver.install({ artifactDescriptor: descriptor }))
  assert.throws(() =>
    harness.driver.launch({
      descriptorDigest: 'd'.repeat(64),
      installationId: installation.installationId
    })
  )
})

test('uses only native CDP input and never synthetic DOM activation', () => {
  const driverSource = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/trusted-desktop-driver.mjs'),
    'utf8'
  )
  const workerSource = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/trusted-desktop-driver-worker.mjs'),
    'utf8'
  )
  assert.match(workerSource, /Input\.dispatchMouseEvent/u)
  assert.match(workerSource, /Input\.dispatchKeyEvent/u)
  assert.match(workerSource, /Input\.insertText/u)
  assert.doesNotMatch(workerSource, /\.click\s*\(|dispatchEvent\s*\(/u)
  assert.match(workerSource, /PACKAGED_HOST_STARTUP_TIMEOUT_MS\s*=\s*300_000/u)
  assert.match(workerSource, /lastError\s+instanceof\s+WorkerError/u)
  assert.doesNotMatch(workerSource, /lastError\?\.code/u)
  assert.match(driverSource, /timeout:\s*360_000/u)
  assert.match(
    workerSource,
    /path\.join\(input\.userDataRoot,\s*'paperclip',\s*'packaged-e2e-seed\.json'\)/u
  )
  assert.doesNotMatch(workerSource, /'Library',\s*'Application Support',\s*'GitHave'/u)
  const onboardingSeed = workerSource.indexOf("localStorage.setItem('onboarding_completed', 'true')")
  const coreServiceStart = workerSource.indexOf('window.electron.startApp(config.configPath)')
  const repositoryWait = workerSource.indexOf('await ensureRepository(input', onboardingSeed)
  assert.ok(
    onboardingSeed >= 0 &&
      coreServiceStart > onboardingSeed &&
      repositoryWait > coreServiceStart
  )
})

test('mounts only the private InstallerGate path while retaining the verified artifact FD', (t) => {
  const fixture = createVerifiedArtifact(t)
  const harness = createHarness(
    {
      artifactDescriptor: fixture.artifactDescriptor,
      repositoryRoot,
      verifiedArtifact: fixture.artifact
    },
    createTrustedDesktopDriverFromVerifiedArtifact
  )
  const installation = harness.driver.install({ artifactDescriptor: fixture.artifactDescriptor })
  assert.equal(installation.status, 'Verified')
  const mount = harness.events.find(
    (event) => event.stage === 'command' && event.invocation.operation === 'mount-dmg'
  )
  assert.equal(mount.invocation.args.at(-1), fixture.stagedArtifactPath)
  assert.equal(Number.isSafeInteger(mount.invocation.inputFd), true)
  assert.equal(mount.invocation.args.includes(fixture.artifactDescriptor.artifactPath), false)
  assert.equal(typeof verifyActualPackagedHostResourcesWithArtifact, 'function')
  assert.throws(
    () =>
      verifyActualPackagedHostResourcesWithArtifact({
        artifactDescriptor: fixture.artifactDescriptor,
        mode: 'development',
        repositoryRoot,
        verifiedArtifact: Object.freeze(Object.create(null))
      }),
    (error) => error?.code?.startsWith('PACKAGED_HOST_')
  )
})
