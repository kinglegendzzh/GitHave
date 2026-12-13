import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createPaperclipInstallerGate } from '../../../src/main/paperclip/PaperclipInstallerGate.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/LinuxInstallerAdapter.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-06H must provide src/main/paperclip/LinuxInstallerAdapter.js'
)

const { createLinuxInstallerAdapter } = await import(pathToFileURL(implementationPath).href)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function asLinux(callback) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' })
  try {
    return callback()
  } finally {
    Object.defineProperty(process, 'platform', original)
  }
}

function createArtifact(t, arch = 'x64') {
  const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-linux-adapter-'))
  t.after(() => fs.rmSync(stagingRoot, { force: true, recursive: true }))
  const attemptRoot = path.join(stagingRoot, `attempt-linux-${arch}`)
  fs.mkdirSync(attemptRoot)
  const artifactPath = path.join(attemptRoot, 'installer.artifact')
  const bytes = Buffer.from(`locked detached-signed linux ${arch} AppImage\n`)
  fs.writeFileSync(artifactPath, bytes)
  const stat = fs.statSync(artifactPath)
  const fileIdentity = {
    device: String(stat.dev),
    fileId: null,
    inode: String(stat.ino),
    mtimeMs: stat.mtimeMs,
    platform: 'linux',
    size: stat.size
  }
  const token = {
    arch,
    artifactDigest: sha256(bytes),
    attemptId: `attempt-linux-${arch}`,
    backupDigest: sha256(`linux ${arch} backup manifest`),
    expiresAt: 1_786_944_060_000,
    fromManifestDigest: sha256(`linux ${arch} old runtime manifest`),
    fromSchemaVersion: 1,
    fromVersion: '1.0.0',
    installerAdapterId: 'linux-appimage-v1',
    issuedAt: 1_786_944_000_000,
    manifestDigest: sha256(`linux ${arch} runtime manifest`),
    nonce: arch === 'x64' ? '9e'.repeat(32) : 'af'.repeat(32),
    platform: 'linux',
    stagedFileIdentity: fileIdentity,
    stagedFileName: 'installer.artifact',
    status: 'install_allowed',
    toSchemaVersion: 2,
    tokenSchemaVersion: 2,
    toVersion: '2.0.0',
    userDataIdentity: sha256(`linux ${arch} user-data`),
    writeFenceEpoch: 13
  }
  const tokenPath = path.join(attemptRoot, 'install-allowed.json')
  fs.writeFileSync(tokenPath, JSON.stringify(token))
  const gate = createPaperclipInstallerGate({
    now: () => 1_786_944_000_001,
    stagingRoot
  })
  const artifact = asLinux(() =>
    gate.consume({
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
  )
  return { arch, artifact, artifactPath, bytes, fileIdentity, gate, token }
}

function descriptor(fixture, overrides = {}) {
  const elfArchitecture = fixture.arch === 'arm64' ? 'aarch64' : 'x86_64'
  return {
    adapterId: 'linux-appimage-v1',
    arch: fixture.arch,
    artifactDigest: fixture.token.artifactDigest,
    artifactName: `GitHave-Paperclip-2.0.0-linux-${fixture.arch}.AppImage`,
    artifactType: 'appimage',
    builderToolchainDigest: sha256('linux builder toolchain'),
    descriptorDigest: sha256('linux artifact descriptor'),
    destinationPolicy: 'same_directory_new_inode_atomic_rename',
    elfArchitecture,
    fileIdentity: fixture.fileIdentity,
    platform: 'linux',
    publisherPolicy: {
      checksumAlgorithm: 'sha256',
      detachedSignatureRequired: true,
      publisherKeyFingerprint: 'B1'.repeat(32),
      signatureKind: 'detached_signature'
    },
    runtimeManifestDigest: fixture.token.manifestDigest,
    ...overrides
  }
}

function successfulDriver(calls, overrides = {}) {
  return (invocation) => {
    calls.push(invocation)
    const lockedStat = fs.fstatSync(invocation.inputFd)
    const lockedBytes = Buffer.alloc(lockedStat.size)
    fs.readSync(invocation.inputFd, lockedBytes, 0, lockedBytes.length, 0)
    assert.equal(sha256(lockedBytes), invocation.artifactDigest)
    return {
      artifactDigest: invocation.artifactDigest,
      atomicRename: true,
      detachedSignatureValid: true,
      directoryFsynced: true,
      elfArchitecture: invocation.expectedElfArchitecture,
      fileFsynced: true,
      installedDevice: invocation.expectedDevice,
      installedInode: `${BigInt(invocation.expectedInode) + 1000n}`,
      publisherKeyFingerprint: 'B1'.repeat(32),
      status: 0,
      ...overrides
    }
  }
}

for (const arch of ['x64', 'arm64']) {
  test(`verifies and installs the locked ${arch} AppImage through a new inode`, (t) => {
    const fixture = createArtifact(t, arch)
    const calls = []
    const adapter = createLinuxInstallerAdapter({
      descriptor: descriptor(fixture),
      nativeDriver: successfulDriver(calls)
    })
    assert.equal(adapter.adapterId, 'linux-appimage-v1')
    assert.deepEqual(adapter.verifyPublisher(fixture.artifact), {
      reason: null,
      status: 'Supported'
    })
    assert.equal(adapter.launch(fixture.artifact).status, 'Supported')
    assert.equal(adapter.confirmHandoff(fixture.artifact).status, 'Supported')
    assert.deepEqual(
      calls.map((call) => call.operation),
      ['verify_detached_signature', 'copy_fsync_new_inode', 'atomic_rename', 'confirm_handoff']
    )
    for (const call of calls) {
      assert.equal(call.inputFd > 0, true)
      assert.equal(call.artifactName.includes(arch), true)
      assert.equal(Object.hasOwn(call, 'sourceFileName'), false)
      assert.equal(Object.hasOwn(call, 'url'), false)
    }
    fixture.gate.release(fixture.artifact)
  })
}

test('uses the held fd after the staged pathname is replaced', (t) => {
  const fixture = createArtifact(t)
  fs.renameSync(fixture.artifactPath, `${fixture.artifactPath}.original`)
  fs.writeFileSync(fixture.artifactPath, 'unsigned replacement AppImage\n')
  const calls = []
  const adapter = createLinuxInstallerAdapter({
    descriptor: descriptor(fixture),
    nativeDriver: successfulDriver(calls)
  })
  assert.equal(adapter.verifyPublisher(fixture.artifact).status, 'Supported')
  assert.equal(
    calls.every((call) => call.inputFd > 0),
    true
  )
  fixture.gate.release(fixture.artifact)
})

test('reports unsupported for naming, arch, format, publisher, or copy identity drift', (t) => {
  const fixture = createArtifact(t)
  for (const candidate of [
    descriptor(fixture, { artifactName: 'GitHave-Paperclip-2.0.0-linux.AppImage' }),
    descriptor(fixture, { artifactName: 'GitHave-Paperclip-2.0.0-linux-arm64.AppImage' }),
    descriptor(fixture, { artifactType: 'deb' }),
    descriptor(fixture, { artifactType: 'snap' }),
    descriptor(fixture, { destinationPolicy: 'replace_in_place' }),
    descriptor(fixture, {
      publisherPolicy: {
        ...descriptor(fixture).publisherPolicy,
        detachedSignatureRequired: false
      }
    })
  ]) {
    const calls = []
    const adapter = createLinuxInstallerAdapter({
      descriptor: candidate,
      nativeDriver: successfulDriver(calls)
    })
    assert.equal(adapter.verifyPublisher(fixture.artifact).status, 'Unsupported')
    assert.equal(calls.length, 0)
  }

  for (const mutation of [
    { detachedSignatureValid: false },
    { publisherKeyFingerprint: 'C2'.repeat(32) },
    { elfArchitecture: 'aarch64' },
    { artifactDigest: sha256('different bytes') },
    { installedInode: fixture.fileIdentity.inode },
    { fileFsynced: false },
    { directoryFsynced: false },
    { atomicRename: false }
  ]) {
    const adapter = createLinuxInstallerAdapter({
      descriptor: descriptor(fixture),
      nativeDriver: successfulDriver([], mutation)
    })
    const verified = adapter.verifyPublisher(fixture.artifact)
    if (verified.status === 'Supported') {
      assert.equal(adapter.launch(fixture.artifact).status, 'Unsupported')
    } else {
      assert.equal(verified.status, 'Unsupported')
    }
  }
  fixture.gate.release(fixture.artifact)
})

test('rejects released artifacts and contains no alternate acquisition seam', (t) => {
  const fixture = createArtifact(t)
  const adapter = createLinuxInstallerAdapter({
    descriptor: descriptor(fixture),
    nativeDriver: successfulDriver([])
  })
  fixture.gate.release(fixture.artifact)
  assert.throws(
    () => adapter.verifyPublisher(fixture.artifact),
    (error) => error?.code === 'VERIFIED_INSTALLER_ARTIFACT_INVALID'
  )
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /electron-updater|download|cache|shell|readdir|glob|https?:|record\.path|artifactPath|sourceFileName/iu
  )
})
