import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createPaperclipInstallerGate } from '../../../src/main/paperclip/PaperclipInstallerGate.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/WindowsInstallerAdapter.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-06F must provide src/main/paperclip/WindowsInstallerAdapter.js'
)

const { createWindowsInstallerAdapter } = await import(pathToFileURL(implementationPath).href)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function asPlatform(platform, callback) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { configurable: true, value: platform })
  try {
    return callback()
  } finally {
    Object.defineProperty(process, 'platform', original)
  }
}

function createArtifact(t) {
  const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-windows-adapter-'))
  t.after(() => fs.rmSync(stagingRoot, { force: true, recursive: true }))
  const attemptRoot = path.join(stagingRoot, 'attempt-windows')
  fs.mkdirSync(attemptRoot)
  const artifactPath = path.join(attemptRoot, 'installer.artifact')
  const bytes = Buffer.from('locked authenticode nsis x64 installer\n')
  fs.writeFileSync(artifactPath, bytes)
  const stat = fs.statSync(artifactPath)
  const fileIdentity = {
    device: null,
    fileId: `${stat.dev}:${stat.ino}`,
    inode: null,
    mtimeMs: stat.mtimeMs,
    platform: 'win32',
    size: stat.size
  }
  const token = {
    arch: 'x64',
    artifactDigest: sha256(bytes),
    attemptId: 'attempt-windows',
    backupDigest: sha256('windows backup manifest'),
    expiresAt: 1_786_944_060_000,
    fromManifestDigest: sha256('windows old runtime manifest'),
    fromSchemaVersion: 1,
    fromVersion: '1.0.0',
    installerAdapterId: 'win32-nsis-x64-v1',
    issuedAt: 1_786_944_000_000,
    manifestDigest: sha256('windows runtime manifest'),
    nonce: '8d'.repeat(32),
    platform: 'win32',
    stagedFileIdentity: fileIdentity,
    stagedFileName: 'installer.artifact',
    status: 'install_allowed',
    toSchemaVersion: 2,
    tokenSchemaVersion: 2,
    toVersion: '2.0.0',
    userDataIdentity: sha256('windows-user-data'),
    writeFenceEpoch: 13
  }
  const tokenPath = path.join(attemptRoot, 'install-allowed.json')
  fs.writeFileSync(tokenPath, JSON.stringify(token))
  const gate = createPaperclipInstallerGate({
    now: () => 1_786_944_000_001,
    stagingRoot
  })
  const artifact = asPlatform('win32', () =>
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
  return { artifact, artifactPath, bytes, fileIdentity, gate, token }
}

function descriptor(fixture, overrides = {}) {
  return {
    adapterId: 'win32-nsis-x64-v1',
    arch: 'x64',
    artifactDigest: fixture.token.artifactDigest,
    artifactType: 'nsis',
    builderToolchainDigest: sha256('windows builder toolchain'),
    descriptorDigest: sha256('windows artifact descriptor'),
    fileIdentity: fixture.fileIdentity,
    handlePolicy: 'deny_write_delete',
    peArchitecture: 'x64',
    platform: 'win32',
    publisherPolicy: {
      certificateThumbprint: 'A1B2C3D4E5F60718293A4B5C6D7E8F9012345678',
      publisher: 'GitHave Software LLC',
      signatureKind: 'authenticode',
      timestampRequired: true
    },
    runtimeManifestDigest: fixture.token.manifestDigest,
    ...overrides
  }
}

function successfulDriver(calls, overrides = {}) {
  return (invocation) => {
    calls.push(invocation)
    const lockedStat = fs.fstatSync(invocation.inputHandle)
    const lockedBytes = Buffer.alloc(lockedStat.size)
    fs.readSync(invocation.inputHandle, lockedBytes, 0, lockedBytes.length, 0)
    assert.equal(sha256(lockedBytes), invocation.artifactDigest)
    return {
      artifactType: 'nsis',
      certificateThumbprint: 'A1B2C3D4E5F60718293A4B5C6D7E8F9012345678',
      fileId: invocation.expectedFileId,
      peArchitecture: 'x64',
      publisher: 'GitHave Software LLC',
      signatureValid: true,
      status: 0,
      timestampValid: true,
      ...overrides
    }
  }
}

test('holds one Windows file identity through Authenticode verification and handoff', (t) => {
  const fixture = createArtifact(t)
  const calls = []
  const adapter = createWindowsInstallerAdapter({
    descriptor: descriptor(fixture),
    nativeDriver: successfulDriver(calls)
  })

  assert.equal(adapter.adapterId, 'win32-nsis-x64-v1')
  assert.deepEqual(adapter.verifyPublisher(fixture.artifact), {
    reason: null,
    status: 'Supported'
  })
  assert.deepEqual(adapter.launch(fixture.artifact), {
    reason: null,
    status: 'Supported'
  })
  assert.deepEqual(adapter.confirmHandoff(fixture.artifact), {
    reason: null,
    status: 'Supported'
  })
  assert.deepEqual(
    calls.map((call) => call.operation),
    ['verify_authenticode', 'launch_exact_installer', 'confirm_process_identity']
  )
  for (const call of calls) {
    assert.equal(call.inputHandle > 0, true)
    assert.equal(call.expectedFileId, fixture.fileIdentity.fileId)
    assert.equal(Object.hasOwn(call, 'fileName'), false)
    assert.equal(Object.hasOwn(call, 'url'), false)
  }
  fixture.gate.release(fixture.artifact)
})

test('keeps the held file ID when the staged pathname is replaced', (t) => {
  const fixture = createArtifact(t)
  fs.renameSync(fixture.artifactPath, `${fixture.artifactPath}.original`)
  fs.writeFileSync(fixture.artifactPath, 'unsigned ia32 replacement\n')
  const calls = []
  const adapter = createWindowsInstallerAdapter({
    descriptor: descriptor(fixture),
    nativeDriver: successfulDriver(calls)
  })
  assert.equal(adapter.verifyPublisher(fixture.artifact).status, 'Supported')
  assert.equal(
    calls.every((call) => call.expectedFileId === fixture.fileIdentity.fileId),
    true
  )
  fixture.gate.release(fixture.artifact)
})

test('reports unsupported for unsigned, ia32, publisher, thumbprint, or timestamp drift', (t) => {
  const fixture = createArtifact(t)
  const scenarios = [
    { signatureValid: false },
    { peArchitecture: 'ia32' },
    { publisher: 'Unknown Publisher' },
    { certificateThumbprint: '0'.repeat(40) },
    { timestampValid: false },
    { artifactType: 'zip' },
    { fileId: 'different-file-id' }
  ]
  for (const mutation of scenarios) {
    const adapter = createWindowsInstallerAdapter({
      descriptor: descriptor(fixture),
      nativeDriver: successfulDriver([], mutation)
    })
    const result = adapter.verifyPublisher(fixture.artifact)
    assert.equal(result.status, 'Unsupported')
    assert.equal(typeof result.reason, 'string')
  }

  for (const candidate of [
    descriptor(fixture, { arch: 'ia32' }),
    descriptor(fixture, { artifactType: 'zip' }),
    descriptor(fixture, { handlePolicy: 'shared' })
  ]) {
    const calls = []
    const adapter = createWindowsInstallerAdapter({
      descriptor: candidate,
      nativeDriver: successfulDriver(calls)
    })
    assert.equal(adapter.verifyPublisher(fixture.artifact).status, 'Unsupported')
    assert.equal(calls.length, 0)
  }
  fixture.gate.release(fixture.artifact)
})

test('rejects released artifacts and contains no alternate acquisition seam', (t) => {
  const fixture = createArtifact(t)
  const adapter = createWindowsInstallerAdapter({
    descriptor: descriptor(fixture),
    nativeDriver: successfulDriver([])
  })
  fixture.gate.release(fixture.artifact)
  assert.throws(
    () => adapter.launch(fixture.artifact),
    (error) => error?.code === 'VERIFIED_INSTALLER_ARTIFACT_INVALID'
  )
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.doesNotMatch(
    source,
    /electron-updater|quitAndInstall|download|cache|powershell|cmd\.exe|shell|readdir|glob|https?:|record\.path|artifactPath/iu
  )
})
