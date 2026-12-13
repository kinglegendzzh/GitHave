import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-upgrade-runtimes.mjs')
const lockPath = path.join(repositoryRoot, 'config/paperclip-upgrade-runtimes.lock.json')
const cacheRoot = path.join(repositoryRoot, '.cache')

assert.equal(
  fs.existsSync(verifierPath),
  true,
  'P7-00G must provide scripts/paperclip/verify-upgrade-runtimes.mjs'
)

const { loadUpgradeRuntimeLock, verifyDevelopmentFixturePair, verifyUpgradeRuntimes } =
  await import(pathToFileURL(verifierPath).href)

const digest = (value) => crypto.createHash('sha256').update(value).digest('hex')
const gitIdentity = (character) => character.repeat(40)

function createTaskRoot() {
  try {
    return fs.mkdtempSync(path.join(cacheRoot, 'p7-upgrade-replay-'))
  } catch (error) {
    if (error?.code !== 'EPERM') throw error
    return fs.mkdtempSync(path.join(os.tmpdir(), 'p7-upgrade-replay-'))
  }
}

function writeRuntimeArtifact(root, relativePath, identity) {
  const bytes = Buffer.from(`${JSON.stringify(identity)}\n`)
  const artifactPath = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(artifactPath), { recursive: true })
  fs.writeFileSync(artifactPath, bytes)
  return { bytes, sha256: digest(bytes) }
}

function descriptor({
  artifact,
  evidenceClass,
  patchEpoch,
  relativePath,
  runtimeManifestDigest,
  schemaVersion,
  sourceCommit,
  sourceTree,
  version
}) {
  return {
    acquisition: {
      kind: 'repo_content_addressed',
      repositoryRelativePath: relativePath,
      sha256: artifact.sha256
    },
    arch: 'x64',
    artifactDigest: artifact.sha256,
    evidenceClass,
    patchEpoch,
    platform: 'darwin',
    protocolVersion: 1,
    runtimeInputLockDigest: digest(`input-lock:${version}`),
    runtimeManifestDigest,
    schemaVersion,
    sourceCommit,
    sourceTree,
    version
  }
}

function createDevelopmentFixture(root) {
  const oldRelativePath = 'tests/fixtures/paperclip-upgrade/old.installer.json'
  const newRelativePath = 'tests/fixtures/paperclip-upgrade/new.installer.json'
  const oldManifestDigest = digest('old-runtime-manifest')
  const newManifestDigest = digest('new-runtime-manifest')
  const oldArtifact = writeRuntimeArtifact(root, oldRelativePath, {
    runtimeManifestDigest: oldManifestDigest,
    schemaVersion: 1,
    sourceCommit: gitIdentity('a'),
    version: '1.0.0'
  })
  const newArtifact = writeRuntimeArtifact(root, newRelativePath, {
    runtimeManifestDigest: newManifestDigest,
    schemaVersion: 2,
    sourceCommit: gitIdentity('b'),
    version: '2.0.0'
  })
  return {
    evidenceClass: 'development_fixture',
    fixtureId: 'content-addressed-upgrade-state-machine-v1',
    fixtureSchemaVersion: 1,
    newRuntime: descriptor({
      artifact: newArtifact,
      evidenceClass: 'development_fixture',
      patchEpoch: 8,
      relativePath: newRelativePath,
      runtimeManifestDigest: newManifestDigest,
      schemaVersion: 2,
      sourceCommit: gitIdentity('b'),
      sourceTree: gitIdentity('c'),
      version: '2.0.0'
    }),
    oldRuntime: descriptor({
      artifact: oldArtifact,
      evidenceClass: 'development_fixture',
      patchEpoch: 7,
      relativePath: oldRelativePath,
      runtimeManifestDigest: oldManifestDigest,
      schemaVersion: 1,
      sourceCommit: gitIdentity('a'),
      sourceTree: gitIdentity('d'),
      version: '1.0.0'
    }),
    target: { arch: 'x64', platform: 'darwin' }
  }
}

function createReleasePair(root) {
  const oldRelativePath = 'vendor/paperclip/darwin-x64/old-runtime.tar.zst'
  const newRelativePath = 'vendor/paperclip/darwin-x64/new-runtime.tar.zst'
  const oldArtifact = writeRuntimeArtifact(root, oldRelativePath, { version: '1.0.0' })
  const newArtifact = writeRuntimeArtifact(root, newRelativePath, { version: '2.0.0' })
  return {
    pairManifestVersion: 1,
    status: 'release_pair',
    target: { arch: 'x64', platform: 'darwin' },
    oldRuntime: descriptor({
      artifact: oldArtifact,
      evidenceClass: 'release_artifact',
      patchEpoch: 7,
      relativePath: oldRelativePath,
      runtimeManifestDigest: digest('old-release-manifest'),
      schemaVersion: 1,
      sourceCommit: gitIdentity('1'),
      sourceTree: gitIdentity('2'),
      version: '1.0.0'
    }),
    newRuntime: descriptor({
      artifact: newArtifact,
      evidenceClass: 'release_artifact',
      patchEpoch: 8,
      relativePath: newRelativePath,
      runtimeManifestDigest: digest('new-release-manifest'),
      schemaVersion: 2,
      sourceCommit: gitIdentity('3'),
      sourceTree: gitIdentity('4'),
      version: '2.0.0'
    })
  }
}

test('reports every locked first-release target as stable machine OPEN without skip/pass', async () => {
  const lock = loadUpgradeRuntimeLock({ lockPath, repositoryRoot })
  const report = await verifyUpgradeRuntimes({
    developmentFixtures: [],
    lock,
    mode: 'report',
    repositoryRoot
  })

  assert.equal(report.schemaVersion, 1)
  assert.equal(report.mode, 'report')
  assert.equal(report.entries.length, 5)
  assert.deepEqual(new Set(report.entries.map((entry) => entry.status)), new Set(['OPEN']))
  assert.deepEqual(
    new Set(report.entries.map((entry) => entry.reason)),
    new Set(['unsupported:first_paperclip_release_no_prior_artifact'])
  )
  assert.equal(JSON.stringify(report).includes('skip'), false)
  assert.equal(JSON.stringify(report).includes('pass'), false)
})

test('accepts the fixed report-mode CLI without weakening release mode', () => {
  const result = spawnSync(process.execPath, [verifierPath, '--mode=report'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    shell: false
  })
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.mode, 'report')
  assert.equal(report.entries.length, 5)
  assert.equal(report.entries.every((entry) => entry.status === 'OPEN'), true)
})

test('hard-fails release mode when the actual old runtime pair is unsupported', async () => {
  const lock = loadUpgradeRuntimeLock({ lockPath, repositoryRoot })
  await assert.rejects(
    verifyUpgradeRuntimes({
      developmentFixtures: [],
      lock,
      mode: 'release',
      repositoryRoot
    }),
    (error) =>
      error?.code === 'UPGRADE_RUNTIME_UNSUPPORTED' &&
      error?.report?.entries.every((entry) => entry.status === 'OPEN')
  )
})

test('verifies two content-addressed development installers but never upgrades them to release evidence', async (t) => {
  const taskRoot = createTaskRoot()
  t.after(() => fs.rmSync(taskRoot, { force: true, recursive: true }))
  const fixture = createDevelopmentFixture(taskRoot)
  const receipt = verifyDevelopmentFixturePair({ fixture, repositoryRoot: taskRoot })
  assert.deepEqual(receipt, {
    evidenceClass: 'development_fixture',
    fixtureId: fixture.fixtureId,
    newArtifactDigest: fixture.newRuntime.artifactDigest,
    oldArtifactDigest: fixture.oldRuntime.artifactDigest,
    status: 'development_verified',
    target: fixture.target
  })

  const lock = {
    entries: [],
    lockRevision: '2026-08-17',
    lockSchemaVersion: 1
  }
  const report = await verifyUpgradeRuntimes({
    developmentFixtures: [fixture],
    lock,
    mode: 'report',
    repositoryRoot: taskRoot
  })
  assert.equal(report.developmentFixtures[0].evidenceClass, 'development_fixture')
  await assert.rejects(
    verifyUpgradeRuntimes({
      developmentFixtures: [fixture],
      lock,
      mode: 'release',
      repositoryRoot: taskRoot
    }),
    (error) => error?.code === 'DEVELOPMENT_FIXTURE_RELEASE_FORBIDDEN'
  )
})

test('replays each release descriptor through exact offline acquire, assemble, manifest, SBOM, and license stages', async (t) => {
  const taskRoot = createTaskRoot()
  t.after(() => fs.rmSync(taskRoot, { force: true, recursive: true }))
  const pair = createReleasePair(taskRoot)
  const calls = []
  const runtimeDriver = {
    acquire(input) {
      calls.push({ role: input.role, stage: 'acquire' })
      const bytes = fs.readFileSync(
        path.join(taskRoot, input.descriptor.acquisition.repositoryRelativePath)
      )
      return { artifactDigest: digest(bytes), bytes }
    },
    offlineAssemble(input) {
      calls.push({ role: input.role, stage: 'offline_assemble' })
      return { runtimeManifestDigest: input.descriptor.runtimeManifestDigest }
    },
    verifyRuntimeManifest(input) {
      calls.push({ role: input.role, stage: 'runtime_manifest_verify' })
      return input.assembly.runtimeManifestDigest === input.descriptor.runtimeManifestDigest
    },
    verifySbom(input) {
      calls.push({ role: input.role, stage: 'sbom_verify' })
      return input.offline === true
    },
    verifyLicense(input) {
      calls.push({ role: input.role, stage: 'license_verify' })
      return input.offline === true
    }
  }
  const report = await verifyUpgradeRuntimes({
    developmentFixtures: [],
    lock: {
      entries: [pair],
      lockRevision: 'fixture-only-contract',
      lockSchemaVersion: 1
    },
    mode: 'report',
    repositoryRoot: taskRoot,
    runtimeDriver
  })
  assert.equal(report.entries[0].status, 'VERIFIED')
  assert.deepEqual(
    calls,
    ['oldRuntime', 'newRuntime'].flatMap((role) => [
      { role, stage: 'acquire' },
      { role, stage: 'offline_assemble' },
      { role, stage: 'runtime_manifest_verify' },
      { role, stage: 'sbom_verify' },
      { role, stage: 'license_verify' }
    ])
  )
})
