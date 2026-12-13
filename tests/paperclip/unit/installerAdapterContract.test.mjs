import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createPaperclipInstallerGate } from '../../../src/main/paperclip/PaperclipInstallerGate.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/InstallerAdapter.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-06B must provide src/main/paperclip/InstallerAdapter.js'
)

const { createInstallerAdapterRegistry } = await import(pathToFileURL(implementationPath).href)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function createArtifact(t) {
  const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-adapter-contract-'))
  t.after(() => fs.rmSync(stagingRoot, { force: true, recursive: true }))
  const attemptRoot = path.join(stagingRoot, 'attempt-1')
  fs.mkdirSync(attemptRoot)
  const artifactPath = path.join(attemptRoot, 'installer.artifact')
  const bytes = Buffer.from('opaque installer adapter artifact\n')
  fs.writeFileSync(artifactPath, bytes)
  const stat = fs.statSync(artifactPath)
  const fileIdentity =
    process.platform === 'win32'
      ? {
          device: null,
          fileId: `${stat.dev}:${stat.ino}`,
          inode: null,
          mtimeMs: stat.mtimeMs,
          platform: 'win32',
          size: stat.size
        }
      : {
          device: String(stat.dev),
          fileId: null,
          inode: String(stat.ino),
          mtimeMs: stat.mtimeMs,
          platform: process.platform,
          size: stat.size
        }
  const token = {
    arch: 'x64',
    artifactDigest: sha256(bytes),
    attemptId: 'attempt-1',
    backupDigest: sha256('backup manifest'),
    expiresAt: 1_786_944_060_000,
    fromManifestDigest: sha256('old runtime manifest'),
    fromSchemaVersion: 1,
    fromVersion: '1.0.0',
    installerAdapterId: 'darwin-installer-v1',
    issuedAt: 1_786_944_000_000,
    manifestDigest: sha256('runtime manifest'),
    nonce: '5a'.repeat(32),
    platform: 'darwin',
    stagedFileIdentity: fileIdentity,
    stagedFileName: 'installer.artifact',
    status: 'install_allowed',
    toSchemaVersion: 2,
    tokenSchemaVersion: 2,
    toVersion: '2.0.0',
    userDataIdentity: sha256('paperclip-user-data'),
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
  return { artifact, fileIdentity, gate, token }
}

function descriptor(fixture, overrides = {}) {
  return {
    adapterId: 'darwin-installer-v1',
    arch: 'x64',
    artifactDigest: fixture.token.artifactDigest,
    artifactType: 'dmg',
    builderToolchainDigest: sha256('builder toolchain'),
    descriptorDigest: sha256('artifact descriptor'),
    fileIdentity: fixture.fileIdentity,
    platform: 'darwin',
    runtimeManifestDigest: fixture.token.manifestDigest,
    ...overrides
  }
}

test('passes only an opaque Gate artifact to verifyPublisher, launch, and confirmHandoff', (t) => {
  const fixture = createArtifact(t)
  const calls = []
  const adapter = {
    adapterId: 'darwin-installer-v1',
    confirmHandoff(artifact) {
      calls.push({ action: 'confirmHandoff', args: [...arguments], artifact })
      return { confirmed: true }
    },
    launch(artifact) {
      calls.push({ action: 'launch', args: [...arguments], artifact })
      return { launched: true }
    },
    verifyPublisher(artifact) {
      calls.push({ action: 'verifyPublisher', args: [...arguments], artifact })
      return { verified: true }
    }
  }
  const lockedDescriptor = descriptor(fixture)
  const registry = createInstallerAdapterRegistry({
    adapters: [adapter],
    artifactDescriptors: [lockedDescriptor]
  })

  assert.deepEqual(registry.inspectBinding(fixture.artifact), lockedDescriptor)
  assert.deepEqual(registry.verifyPublisher(fixture.artifact), { verified: true })
  assert.deepEqual(registry.launch(fixture.artifact), { launched: true })
  assert.deepEqual(registry.confirmHandoff(fixture.artifact), { confirmed: true })
  assert.deepEqual(
    calls.map((call) => call.action),
    ['verifyPublisher', 'launch', 'confirmHandoff']
  )
  for (const call of calls) {
    assert.equal(call.args.length, 1)
    assert.equal(call.artifact, fixture.artifact)
    assert.equal(JSON.stringify(call.artifact), '{}')
  }
  fixture.gate.release(fixture.artifact)
})

test('rejects plain objects, serialized clones, closed handles, and descriptor binding drift', (t) => {
  const fixture = createArtifact(t)
  const actions = {
    adapterId: 'darwin-installer-v1',
    confirmHandoff: (artifact) => Boolean(artifact),
    launch: (artifact) => Boolean(artifact),
    verifyPublisher: (artifact) => Boolean(artifact)
  }
  const registry = createInstallerAdapterRegistry({
    adapters: [actions],
    artifactDescriptors: [descriptor(fixture)]
  })
  for (const fake of [{}, Object.freeze({}), JSON.parse(JSON.stringify(fixture.artifact))]) {
    assert.throws(
      () => registry.launch(fake),
      (error) => error?.code === 'VERIFIED_INSTALLER_ARTIFACT_INVALID'
    )
  }

  fixture.gate.release(fixture.artifact)
  assert.throws(
    () => registry.launch(fixture.artifact),
    (error) => error?.code === 'VERIFIED_INSTALLER_ARTIFACT_INVALID'
  )

  const driftedFixture = createArtifact(t)
  const driftedRegistry = createInstallerAdapterRegistry({
    adapters: [actions],
    artifactDescriptors: [descriptor(driftedFixture, { artifactDigest: sha256('other artifact') })]
  })
  assert.throws(
    () => driftedRegistry.verifyPublisher(driftedFixture.artifact),
    (error) => error?.code === 'INSTALLER_DESCRIPTOR_BINDING_MISMATCH'
  )
  driftedFixture.gate.release(driftedFixture.artifact)
})

test('requires a closed adapter contract and exact descriptor catalog', (t) => {
  const fixture = createArtifact(t)
  const validAdapter = {
    adapterId: 'darwin-installer-v1',
    confirmHandoff: (artifact) => Boolean(artifact),
    launch: (artifact) => Boolean(artifact),
    verifyPublisher: (artifact) => Boolean(artifact)
  }
  for (const adapter of [
    { ...validAdapter, extra: true },
    { ...validAdapter, launch: (_artifact, pathName) => pathName },
    { ...validAdapter, verifyPublisher: 'not-a-function' }
  ]) {
    assert.throws(
      () =>
        createInstallerAdapterRegistry({
          adapters: [adapter],
          artifactDescriptors: [descriptor(fixture)]
        }),
      (error) => error?.code === 'INSTALLER_ADAPTER_CONTRACT_INVALID'
    )
  }
  assert.throws(
    () =>
      createInstallerAdapterRegistry({
        adapters: [validAdapter],
        artifactDescriptors: [{ ...descriptor(fixture), pathname: '/tmp/installer' }]
      }),
    (error) => error?.code === 'INSTALLER_DESCRIPTOR_INVALID'
  )
  fixture.gate.release(fixture.artifact)
})

test('contains no directory discovery, URL, shell, updater cache, or redownload path', () => {
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /readdir|glob|https?:|fetch\s*\(|shell\s*:|electron-updater|quitAndInstall|download|cache/i
  )
})
