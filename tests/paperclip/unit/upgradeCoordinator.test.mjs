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
  'src/main/paperclip/PaperclipUpgradeCoordinator.js'
)
const journalPath = path.join(repositoryRoot, 'src/main/paperclip/UpgradeJournal.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-04 must provide src/main/paperclip/PaperclipUpgradeCoordinator.js'
)

const { createPaperclipUpgradeCoordinator } = await import(pathToFileURL(implementationPath).href)
const { createUpgradeJournal } = await import(pathToFileURL(journalPath).href)

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const gitIdentity = (character) => character.repeat(40)
const installAuthority = Object.freeze({
  installerAdapterId: 'darwin-installer-v1',
  userDataIdentity: sha256('paperclip-user-data')
})
const recoveryCategories = Object.freeze([
  'attachments',
  'database',
  'journals',
  'keys_config',
  'schema_metadata',
  'skills'
])

function createRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-upgrade-coordinator-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

function runtimeDescriptor({ bytes, evidenceClass, relativePath, version, schemaVersion }) {
  const artifactDigest = sha256(bytes)
  return {
    acquisition: {
      kind: 'repo_content_addressed',
      repositoryRelativePath: relativePath,
      sha256: artifactDigest
    },
    arch: 'x64',
    artifactDigest,
    evidenceClass,
    patchEpoch: schemaVersion + 6,
    platform: 'darwin',
    protocolVersion: 1,
    runtimeInputLockDigest: sha256(`input:${version}`),
    runtimeManifestDigest: sha256(`manifest:${version}`),
    schemaVersion,
    sourceCommit: gitIdentity(schemaVersion === 1 ? 'a' : 'b'),
    sourceTree: gitIdentity(schemaVersion === 1 ? 'c' : 'd'),
    version
  }
}

function developmentFixture(root) {
  const oldBytes = Buffer.from('development old installer\n')
  const newBytes = Buffer.from('development new installer\n')
  const oldRelativePath = 'tests/fixtures/paperclip-upgrade/old.bin'
  const newRelativePath = 'tests/fixtures/paperclip-upgrade/new.bin'
  fs.mkdirSync(path.join(root, path.dirname(oldRelativePath)), { recursive: true })
  fs.writeFileSync(path.join(root, oldRelativePath), oldBytes)
  fs.writeFileSync(path.join(root, newRelativePath), newBytes)
  return {
    evidenceClass: 'development_fixture',
    fixtureId: 'upgrade-coordinator-state-machine-v1',
    fixtureSchemaVersion: 1,
    newRuntime: runtimeDescriptor({
      bytes: newBytes,
      evidenceClass: 'development_fixture',
      relativePath: newRelativePath,
      schemaVersion: 2,
      version: '2.0.0'
    }),
    oldRuntime: runtimeDescriptor({
      bytes: oldBytes,
      evidenceClass: 'development_fixture',
      relativePath: oldRelativePath,
      schemaVersion: 1,
      version: '1.0.0'
    }),
    target: { arch: 'x64', platform: 'darwin' }
  }
}

function unsupportedPolicy() {
  return {
    pairManifestVersion: 1,
    reason: 'first_paperclip_release_no_prior_artifact',
    status: 'unsupported',
    target: { arch: 'x64', platform: 'darwin' }
  }
}

function createHarness(t, options = {}) {
  const root = createRoot(t)
  const stagingRoot = path.join(root, 'app-owned-staging')
  fs.mkdirSync(stagingRoot, { mode: 0o700 })
  const barrierCalls = []
  const backupCalls = []
  const lifecycleCalls = []
  const mutatingBarrier = options.mutatingBarrier ?? {
    async quiesce(input) {
      barrierCalls.push(structuredClone(input))
      return {
        activeMainMutations: 0,
        attemptId: input.attemptId,
        epoch: input.epoch,
        state: 'drained'
      }
    }
  }
  const lifecycle = {
    inspectBlockers() {
      return (
        options.blockers ?? {
          activeRunCount: 0,
          handActive: false,
          snapshotLeaseActive: false
        }
      )
    },
    async stop() {
      lifecycleCalls.push('stop')
    }
  }
  const backupService = {
    async backup(request) {
      backupCalls.push(structuredClone(request))
      return {
        categories: [...request.categories],
        digest: sha256(JSON.stringify(request)),
        status: 'verified',
        userDataIdentity: request.userDataIdentity,
        writeFenceEpoch: request.writeFenceEpoch
      }
    }
  }
  const journal = createUpgradeJournal({
    journalPath: path.join(root, 'upgrade-journal.json')
  })
  const coordinator = createPaperclipUpgradeCoordinator({
    backupService,
    journal,
    lifecycle,
    mutatingBarrier,
    now: options.now ?? (() => 1_786_944_000_000),
    randomBytes: () => Buffer.alloc(32, 0x5a),
    stagingRoot
  })
  return {
    backupCalls,
    barrierCalls,
    coordinator,
    journal,
    lifecycleCalls,
    root,
    stagingRoot
  }
}

test('ordinary exit closes and drains both sides, stops runtime, and never creates an install token', async (t) => {
  const harness = createHarness(t)
  const result = await harness.coordinator.prepareExit({
    attemptId: 'ordinary-exit-1',
    epoch: 11,
    timeoutMs: 5_000
  })
  assert.deepEqual(result, {
    attemptId: 'ordinary-exit-1',
    installAllowedToken: null,
    status: 'prepared_exit'
  })
  assert.deepEqual(harness.barrierCalls, [
    {
      attemptId: 'ordinary-exit-1',
      epoch: 11,
      timeoutMs: 5_000
    }
  ])
  assert.deepEqual(harness.lifecycleCalls, ['stop'])
  assert.equal(harness.journal.read(), null)
  assert.equal(fs.readdirSync(harness.stagingRoot).length, 0)
})

test('blocks active run, Hand, and SnapshotLease before gate close or backup', async (t) => {
  for (const [index, blockers] of [
    { activeRunCount: 1, handActive: false, snapshotLeaseActive: false },
    { activeRunCount: 0, handActive: true, snapshotLeaseActive: false },
    { activeRunCount: 0, handActive: false, snapshotLeaseActive: true }
  ].entries()) {
    const harness = createHarness(t, { blockers })
    const fixture = developmentFixture(harness.root)
    await assert.rejects(
      harness.coordinator.authorizeInstall({
        ...installAuthority,
        attemptId: `blocked-${index}`,
        epoch: 12,
        installerSourcePath: path.join(
          harness.root,
          fixture.newRuntime.acquisition.repositoryRelativePath
        ),
        mode: 'development',
        runtimePolicy: fixture,
        timeoutMs: 5_000,
        tokenTtlMs: 60_000
      }),
      (error) => error?.code === 'UPGRADE_BLOCKED'
    )
    assert.deepEqual(harness.barrierCalls, [])
    assert.deepEqual(harness.backupCalls, [])
  }
})

test('drains, backs up all custody classes, stages by identity, journals, and issues one short-lived token', async (t) => {
  const harness = createHarness(t)
  const fixture = developmentFixture(harness.root)
  const sourcePath = path.join(harness.root, fixture.newRuntime.acquisition.repositoryRelativePath)
  const result = await harness.coordinator.authorizeInstall({
    ...installAuthority,
    attemptId: 'upgrade-attempt-1',
    epoch: 13,
    installerSourcePath: sourcePath,
    mode: 'development',
    runtimePolicy: fixture,
    timeoutMs: 5_000,
    tokenTtlMs: 60_000
  })

  assert.equal(fs.existsSync(sourcePath), false)
  assert.equal(fs.existsSync(result.stagedArtifactPath), true)
  assert.deepEqual(harness.backupCalls, [
    {
      attemptId: 'upgrade-attempt-1',
      categories: recoveryCategories,
      userDataIdentity: installAuthority.userDataIdentity,
      writeFenceEpoch: 13
    }
  ])
  assert.deepEqual(harness.lifecycleCalls, ['stop'])
  assert.equal(result.installAllowedToken.status, 'install_allowed')
  assert.equal(result.installAllowedToken.attemptId, 'upgrade-attempt-1')
  assert.equal(result.installAllowedToken.artifactDigest, fixture.newRuntime.artifactDigest)
  assert.equal(result.installAllowedToken.manifestDigest, fixture.newRuntime.runtimeManifestDigest)
  assert.equal(result.installAllowedToken.fromManifestDigest, fixture.oldRuntime.runtimeManifestDigest)
  assert.equal(result.installAllowedToken.installerAdapterId, installAuthority.installerAdapterId)
  assert.equal(result.installAllowedToken.platform, 'darwin')
  assert.equal(result.installAllowedToken.arch, 'x64')
  assert.equal(result.installAllowedToken.userDataIdentity, installAuthority.userDataIdentity)
  assert.equal(result.installAllowedToken.writeFenceEpoch, 13)
  assert.match(result.installAllowedToken.backupDigest, /^[a-f0-9]{64}$/u)
  assert.match(result.installAllowedToken.nonce, /^[a-f0-9]{64}$/u)
  assert.equal(result.installAllowedToken.expiresAt, 1_786_944_060_000)
  assert.equal(result.installAllowedToken.stagedFileIdentity.platform, process.platform)
  assert.equal(fs.existsSync(result.tokenPath), true)
  assert.equal(harness.journal.read().state, 'install_allowed')
  assert.deepEqual(harness.coordinator.claimInstallToken(result.installAllowedToken), {
    arch: 'x64',
    artifactDigest: fixture.newRuntime.artifactDigest,
    attemptId: 'upgrade-attempt-1',
    backupDigest: result.installAllowedToken.backupDigest,
    claimed: true,
    fromManifestDigest: fixture.oldRuntime.runtimeManifestDigest,
    installerAdapterId: installAuthority.installerAdapterId,
    manifestDigest: fixture.newRuntime.runtimeManifestDigest,
    platform: 'darwin',
    stagedArtifactPath: result.stagedArtifactPath,
    userDataIdentity: installAuthority.userDataIdentity,
    writeFenceEpoch: 13
  })
  assert.throws(
    () => harness.coordinator.claimInstallToken(result.installAllowedToken),
    (error) => error?.code === 'INSTALL_TOKEN_REPLAY'
  )
})

test('keeps unsupported and development fixture policies out of production authorization', async (t) => {
  const harness = createHarness(t)
  const fixture = developmentFixture(harness.root)
  const sourcePath = path.join(harness.root, fixture.newRuntime.acquisition.repositoryRelativePath)
  await assert.rejects(
    harness.coordinator.authorizeInstall({
      ...installAuthority,
      attemptId: 'unsupported-release',
      epoch: 14,
      installerSourcePath: sourcePath,
      mode: 'release',
      runtimePolicy: unsupportedPolicy(),
      timeoutMs: 5_000,
      tokenTtlMs: 60_000
    }),
    (error) =>
      error?.code === 'UPGRADE_CAPABILITY_UNSUPPORTED' &&
      error?.reason === 'first_paperclip_release_no_prior_artifact'
  )
  await assert.rejects(
    harness.coordinator.authorizeInstall({
      ...installAuthority,
      attemptId: 'fixture-release',
      epoch: 15,
      installerSourcePath: sourcePath,
      mode: 'release',
      runtimePolicy: fixture,
      timeoutMs: 5_000,
      tokenTtlMs: 60_000
    }),
    (error) => error?.code === 'DEVELOPMENT_FIXTURE_RELEASE_FORBIDDEN'
  )
  assert.deepEqual(harness.barrierCalls, [])
})

test('propagates gate/drain failure without staging or token issuance', async (t) => {
  const harness = createHarness(t, {
    mutatingBarrier: {
      async quiesce() {
        const error = new Error('drain timed out')
        error.code = 'MUTATION_DRAIN_TIMEOUT'
        throw error
      }
    }
  })
  const fixture = developmentFixture(harness.root)
  await assert.rejects(
    harness.coordinator.authorizeInstall({
      ...installAuthority,
      attemptId: 'drain-timeout',
      epoch: 16,
      installerSourcePath: path.join(
        harness.root,
        fixture.newRuntime.acquisition.repositoryRelativePath
      ),
      mode: 'development',
      runtimePolicy: fixture,
      timeoutMs: 1,
      tokenTtlMs: 60_000
    }),
    (error) => error?.code === 'MUTATION_DRAIN_TIMEOUT'
  )
  assert.deepEqual(harness.backupCalls, [])
  assert.equal(harness.journal.read(), null)
})

test('rejects expired tokens and staged rename, symlink, hardlink, or same-version replacement', async (t) => {
  let now = 1_786_944_000_000
  for (const scenario of ['expired', 'rename', 'symlink', 'hardlink', 'replacement']) {
    const harness = createHarness(t, { now: () => now })
    const fixture = developmentFixture(harness.root)
    fixture.oldRuntime.version = '2.0.0'
    const result = await harness.coordinator.authorizeInstall({
      ...installAuthority,
      attemptId: `identity-${scenario}`,
      epoch: 17,
      installerSourcePath: path.join(
        harness.root,
        fixture.newRuntime.acquisition.repositoryRelativePath
      ),
      mode: 'development',
      runtimePolicy: fixture,
      timeoutMs: 5_000,
      tokenTtlMs: 10
    })
    if (scenario === 'expired') now += 11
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
    if (scenario === 'replacement') {
      fs.writeFileSync(result.stagedArtifactPath, 'replacement bytes\n')
    }
    assert.throws(
      () => harness.coordinator.claimInstallToken(result.installAllowedToken),
      (error) =>
        ['INSTALL_TOKEN_EXPIRED', 'STAGED_ARTIFACT_IDENTITY_MISMATCH'].includes(error?.code)
    )
  }
})
