import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createInstallerAdapterRegistry } from '../../../src/main/paperclip/InstallerAdapter.js'
import { createMutatingOperationBarrier } from '../../../src/main/paperclip/MutatingOperationBarrier.js'
import { createPaperclipInstallerGate } from '../../../src/main/paperclip/PaperclipInstallerGate.js'
import { createPaperclipUpgradeCoordinator } from '../../../src/main/paperclip/PaperclipUpgradeCoordinator.js'
import { createUpgradeJournal } from '../../../src/main/paperclip/UpgradeJournal.js'

const operationCatalog = JSON.parse(
  fs.readFileSync(
    new URL('../../../config/paperclip-transport-operations.json', import.meta.url),
    'utf8'
  )
)

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const gitIdentity = (character) => character.repeat(40)

function createDeferred() {
  let resolve
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.fail('Timed out waiting for deterministic integration state')
}

function createRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-upgrade-recovery-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

function runtimeDescriptor({ bytes, relativePath, schemaVersion, version }) {
  const artifactDigest = sha256(bytes)
  return {
    acquisition: {
      kind: 'repo_content_addressed',
      repositoryRelativePath: relativePath,
      sha256: artifactDigest
    },
    arch: 'x64',
    artifactDigest,
    evidenceClass: 'development_fixture',
    patchEpoch: schemaVersion + 6,
    platform: process.platform,
    protocolVersion: 1,
    runtimeInputLockDigest: sha256(`input:${version}`),
    runtimeManifestDigest: sha256(`manifest:${version}`),
    schemaVersion,
    sourceCommit: gitIdentity(schemaVersion === 1 ? 'a' : 'b'),
    sourceTree: gitIdentity(schemaVersion === 1 ? 'c' : 'd'),
    version
  }
}

function developmentFixture(root, suffix) {
  const oldBytes = Buffer.from(`development old installer ${suffix}\n`)
  const newBytes = Buffer.from(`development new installer ${suffix}\n`)
  const oldRelativePath = `tests/fixtures/${suffix}/old.installer`
  const newRelativePath = `tests/fixtures/${suffix}/new.installer`
  fs.mkdirSync(path.join(root, `tests/fixtures/${suffix}`), { recursive: true })
  fs.writeFileSync(path.join(root, oldRelativePath), oldBytes)
  fs.writeFileSync(path.join(root, newRelativePath), newBytes)
  return {
    evidenceClass: 'development_fixture',
    fixtureId: `upgrade-recovery-${suffix}`,
    fixtureSchemaVersion: 1,
    newRuntime: runtimeDescriptor({
      bytes: newBytes,
      relativePath: newRelativePath,
      schemaVersion: 2,
      version: '2.0.0'
    }),
    oldRuntime: runtimeDescriptor({
      bytes: oldBytes,
      relativePath: oldRelativePath,
      schemaVersion: 1,
      version: '1.0.0'
    }),
    target: { arch: 'x64', platform: process.platform }
  }
}

function expectedBinding(token) {
  return {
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
  }
}

function createHarness(t, suffix, options = {}) {
  const root = createRoot(t)
  const stagingRoot = path.join(root, 'staging')
  fs.mkdirSync(stagingRoot)
  const fixture = developmentFixture(root, suffix)
  const sidecarEvents = []
  const sidecarGate = options.sidecarGate ?? {
    close(identity) {
      sidecarEvents.push({ identity: structuredClone(identity), stage: 'close' })
    },
    async waitForDrain(identity) {
      sidecarEvents.push({ identity: structuredClone(identity), stage: 'drained' })
      await options.sidecarDrainPromise
    }
  }
  const barrier = createMutatingOperationBarrier({ operationCatalog, sidecarGate })
  const journal = createUpgradeJournal({
    journalPath: path.join(root, 'upgrade-journal.json')
  })
  const backupEvents = []
  const lifecycleEvents = []
  const coordinator = createPaperclipUpgradeCoordinator({
    backupService: {
      async backup(request) {
        backupEvents.push(structuredClone(request))
        return {
          categories: [...request.categories],
          digest: sha256(JSON.stringify(request)),
          status: 'verified',
          userDataIdentity: request.userDataIdentity,
          writeFenceEpoch: request.writeFenceEpoch
        }
      }
    },
    journal,
    lifecycle: {
      inspectBlockers() {
        return {
          activeRunCount: 0,
          handActive: false,
          snapshotLeaseActive: false
        }
      },
      async stop() {
        lifecycleEvents.push('stop')
      }
    },
    mutatingBarrier: barrier,
    now: () => 1_786_944_000_000,
    randomBytes: () => Buffer.alloc(32, 0x6c),
    stagingRoot
  })
  return {
    backupEvents,
    barrier,
    coordinator,
    fixture,
    journal,
    lifecycleEvents,
    root,
    sidecarEvents,
    stagingRoot
  }
}

async function authorize(harness, attemptId, epoch = 21) {
  return harness.coordinator.authorizeInstall({
    attemptId,
    epoch,
    installerAdapterId: 'integration-adapter-v1',
    installerSourcePath: path.join(
      harness.root,
      harness.fixture.newRuntime.acquisition.repositoryRelativePath
    ),
    mode: 'development',
    runtimePolicy: harness.fixture,
    timeoutMs: 5_000,
    tokenTtlMs: 60_000,
    userDataIdentity: sha256(`user-data:${harness.root}`)
  })
}

function createRegistry(result, events) {
  const descriptor = {
    adapterId: 'integration-adapter-v1',
    arch: 'x64',
    artifactDigest: result.installAllowedToken.artifactDigest,
    artifactType:
      process.platform === 'darwin' ? 'dmg' : process.platform === 'win32' ? 'nsis' : 'appimage',
    builderToolchainDigest: sha256('integration builder'),
    descriptorDigest: sha256('integration descriptor'),
    fileIdentity: result.installAllowedToken.stagedFileIdentity,
    platform: process.platform,
    runtimeManifestDigest: result.installAllowedToken.manifestDigest
  }
  const adapter = {
    adapterId: descriptor.adapterId,
    confirmHandoff(artifact) {
      events.push({ artifact, stage: 'confirm' })
      return { status: 'Supported' }
    },
    launch(artifact) {
      events.push({ artifact, stage: 'launch' })
      return { status: 'Supported' }
    },
    verifyPublisher(artifact) {
      events.push({ artifact, stage: 'verify' })
      return { status: 'Supported' }
    }
  }
  return createInstallerAdapterRegistry({
    adapters: [adapter],
    artifactDescriptors: [descriptor]
  })
}

function advanceJournal(journal, state, migrationState) {
  const current = journal.read()
  journal.write({
    ...current,
    migrationState,
    state,
    updatedAt: new Date(Date.parse(current.updatedAt) + 1_000).toISOString()
  })
}

test('runs gate, backup, opaque adapter handoff, migration, and data preservation end to end', async (t) => {
  const sidecarDrain = createDeferred()
  const mainDrain = createDeferred()
  const harness = createHarness(t, 'happy', { sidecarDrainPromise: sidecarDrain.promise })
  const userData = path.join(harness.root, 'user-data.json')
  const originalData = {
    attachment: 'sha256:attachment',
    skill: { id: 'skill-1', source: 'locked' },
    task: { id: 'task-1', state: 'open' }
  }
  fs.writeFileSync(userData, JSON.stringify(originalData))
  const activeMainMutation = harness.barrier.runMain(
    'paperclip.embedded.issues.update.v2',
    () => mainDrain.promise
  )
  let authorizeSettled = false
  const authorizePending = authorize(harness, 'upgrade-happy').then((result) => {
    authorizeSettled = true
    return result
  })
  await waitFor(() => harness.sidecarEvents.length === 2)
  assert.equal(authorizeSettled, false)
  assert.deepEqual(
    harness.sidecarEvents.map((entry) => entry.stage),
    ['close', 'drained']
  )
  mainDrain.resolve('main-drained')
  await activeMainMutation
  await Promise.resolve()
  assert.equal(authorizeSettled, false)
  sidecarDrain.resolve()
  const result = await authorizePending
  assert.equal(harness.backupEvents.length, 1)
  assert.deepEqual(harness.backupEvents[0].categories, [
    'attachments',
    'database',
    'journals',
    'keys_config',
    'schema_metadata',
    'skills'
  ])
  assert.deepEqual(harness.lifecycleEvents, ['stop'])
  assert.deepEqual(
    harness.sidecarEvents.map((entry) => entry.stage),
    ['close', 'drained']
  )

  harness.coordinator.claimInstallToken(result.installAllowedToken)
  const gate = createPaperclipInstallerGate({
    now: () => 1_786_944_000_001,
    stagingRoot: harness.stagingRoot
  })
  const artifact = gate.consume({
    expectedBinding: expectedBinding(result.installAllowedToken),
    tokenPath: result.tokenPath
  })
  const adapterEvents = []
  const registry = createRegistry(result, adapterEvents)
  assert.equal(registry.verifyPublisher(artifact).status, 'Supported')
  assert.equal(registry.launch(artifact).status, 'Supported')
  assert.equal(registry.confirmHandoff(artifact).status, 'Supported')
  assert.deepEqual(
    adapterEvents.map((entry) => entry.stage),
    ['verify', 'launch', 'confirm']
  )
  assert.equal(
    adapterEvents.every((entry) => entry.artifact === artifact),
    true
  )

  advanceJournal(harness.journal, 'installing', 'not_started')
  advanceJournal(harness.journal, 'migration_started', 'started')
  fs.writeFileSync(userData, JSON.stringify({ ...originalData, schemaVersion: 2 }))
  advanceJournal(harness.journal, 'migration_completed', 'completed')
  advanceJournal(harness.journal, 'ready', 'completed')
  assert.deepEqual(harness.journal.recoveryPlan(), {
    action: 'none',
    attemptId: 'upgrade-happy',
    state: 'ready'
  })
  assert.deepEqual(JSON.parse(fs.readFileSync(userData, 'utf8')), {
    ...originalData,
    schemaVersion: 2
  })
  assert.equal(gate.release(artifact), true)
})

test('makes token consume exactly once and exposes fail-closed crash recovery states', async (t) => {
  const before = createHarness(t, 'crash-before')
  const beforeResult = await authorize(before, 'crash-before')
  assert.equal(before.journal.recoveryPlan().state, 'recovery_required')
  assert.equal(fs.existsSync(beforeResult.tokenPath), true)
  const restartedGate = createPaperclipInstallerGate({
    now: () => 1_786_944_000_001,
    stagingRoot: before.stagingRoot
  })
  const artifact = restartedGate.consume({
    expectedBinding: expectedBinding(beforeResult.installAllowedToken),
    tokenPath: beforeResult.tokenPath
  })
  assert.equal(fs.existsSync(beforeResult.tokenPath), false)
  assert.throws(
    () =>
      restartedGate.consume({
        expectedBinding: expectedBinding(beforeResult.installAllowedToken),
        tokenPath: beforeResult.tokenPath
      }),
    (error) => error?.code === 'INSTALL_TOKEN_REPLAY'
  )
  restartedGate.release(artifact)

  advanceJournal(before.journal, 'migration_started', 'started')
  assert.deepEqual(before.journal.recoveryPlan(), {
    action: 'resume_or_rollback_migration',
    attemptId: 'crash-before',
    fromSchemaVersion: 1,
    state: 'recovery_required',
    toSchemaVersion: 2
  })
})

test('rejects same-version replacement, rename, symlink, and hardlink swaps at the Gate boundary', async (t) => {
  for (const scenario of ['replacement', 'rename', 'symlink', 'hardlink']) {
    const harness = createHarness(t, `swap-${scenario}`)
    const result = await authorize(harness, `swap-${scenario}`, 30)
    if (scenario === 'replacement') fs.writeFileSync(result.stagedArtifactPath, 'replacement\n')
    if (scenario === 'rename') {
      fs.renameSync(result.stagedArtifactPath, `${result.stagedArtifactPath}.moved`)
    }
    if (scenario === 'symlink') {
      fs.renameSync(result.stagedArtifactPath, `${result.stagedArtifactPath}.original`)
      fs.symlinkSync(`${result.stagedArtifactPath}.original`, result.stagedArtifactPath)
    }
    if (scenario === 'hardlink') {
      fs.linkSync(result.stagedArtifactPath, `${result.stagedArtifactPath}.link`)
    }
    const gate = createPaperclipInstallerGate({
      now: () => 1_786_944_000_001,
      stagingRoot: harness.stagingRoot
    })
    assert.throws(
      () =>
        gate.consume({
          expectedBinding: expectedBinding(result.installAllowedToken),
          tokenPath: result.tokenPath
        }),
      (error) => error?.code === 'STAGED_ARTIFACT_IDENTITY_MISMATCH'
    )
  }
})

test('keeps release mode OPEN for unsupported old artifacts and rejects fixture promotion', async (t) => {
  const harness = createHarness(t, 'release-policy')
  const input = {
    attemptId: 'release-policy',
    epoch: 41,
    installerAdapterId: 'integration-adapter-v1',
    installerSourcePath: path.join(
      harness.root,
      harness.fixture.newRuntime.acquisition.repositoryRelativePath
    ),
    mode: 'release',
    timeoutMs: 5_000,
    tokenTtlMs: 60_000,
    userDataIdentity: sha256(`user-data:${harness.root}`)
  }
  await assert.rejects(
    harness.coordinator.authorizeInstall({
      ...input,
      runtimePolicy: {
        pairManifestVersion: 1,
        reason: 'first_paperclip_release_no_prior_artifact',
        status: 'unsupported',
        target: harness.fixture.target
      }
    }),
    (error) =>
      error?.code === 'UPGRADE_CAPABILITY_UNSUPPORTED' &&
      error?.reason === 'first_paperclip_release_no_prior_artifact'
  )
  await assert.rejects(
    harness.coordinator.authorizeInstall({
      ...input,
      runtimePolicy: harness.fixture
    }),
    (error) => error?.code === 'DEVELOPMENT_FIXTURE_RELEASE_FORBIDDEN'
  )
  assert.equal(fs.readdirSync(harness.stagingRoot).length, 0)
})
