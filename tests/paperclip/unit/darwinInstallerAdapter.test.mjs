import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createPaperclipInstallerGate } from '../../../src/main/paperclip/PaperclipInstallerGate.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/DarwinInstallerAdapter.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-06D must provide src/main/paperclip/DarwinInstallerAdapter.js'
)

const { createDarwinInstallerAdapter } = await import(pathToFileURL(implementationPath).href)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function createArtifact(t) {
  const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-darwin-adapter-'))
  t.after(() => fs.rmSync(stagingRoot, { force: true, recursive: true }))
  const attemptRoot = path.join(stagingRoot, 'attempt-darwin')
  fs.mkdirSync(attemptRoot)
  const artifactPath = path.join(attemptRoot, 'installer.artifact')
  const bytes = Buffer.from('locked notarized darwin update zip\n')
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
    attemptId: 'attempt-darwin',
    backupDigest: sha256('darwin backup manifest'),
    expiresAt: 1_786_944_060_000,
    fromManifestDigest: sha256('darwin old runtime manifest'),
    fromSchemaVersion: 1,
    fromVersion: '1.0.0',
    installerAdapterId: 'darwin-signed-zip-v1',
    issuedAt: 1_786_944_000_000,
    manifestDigest: sha256('darwin runtime manifest'),
    nonce: '7c'.repeat(32),
    platform: 'darwin',
    stagedFileIdentity: fileIdentity,
    stagedFileName: 'installer.artifact',
    status: 'install_allowed',
    toSchemaVersion: 2,
    tokenSchemaVersion: 2,
    toVersion: '2.0.0',
    userDataIdentity: sha256('darwin-user-data'),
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
  return { artifact, artifactPath, bytes, fileIdentity, gate, token }
}

function descriptor(fixture, overrides = {}) {
  const appManifestDigest = sha256('same packaged darwin app manifest')
  return {
    adapterId: 'darwin-signed-zip-v1',
    arch: process.arch === 'arm64' ? 'arm64' : 'x64',
    artifactDigest: fixture.token.artifactDigest,
    builderToolchainDigest: sha256('darwin builder toolchain'),
    descriptorDigest: sha256('darwin artifact descriptor'),
    distribution: {
      appManifestDigest,
      artifactType: 'dmg'
    },
    fileIdentity: fixture.fileIdentity,
    platform: 'darwin',
    publisherPolicy: {
      applicationIdentity: 'Developer ID Application: GitHave (TEAM123456)',
      installerIdentity: 'Developer ID Installer: GitHave (TEAM123456)',
      notarized: true,
      signatureKind: 'developer_id',
      stapled: true,
      teamId: 'TEAM123456'
    },
    runtimeManifestDigest: fixture.token.manifestDigest,
    update: {
      appManifestDigest,
      artifactType: 'zip'
    },
    ...overrides
  }
}

function successfulRunner(calls) {
  return (invocation) => {
    calls.push(invocation)
    const lockedStat = fs.fstatSync(invocation.inputFd)
    const lockedBytes = Buffer.alloc(lockedStat.size)
    fs.readSync(invocation.inputFd, lockedBytes, 0, lockedBytes.length, 0)
    assert.equal(sha256(lockedBytes), invocation.artifactDigest)
    if (invocation.operation === 'verify_application') {
      return {
        status: 0,
        stderr: 'TeamIdentifier=TEAM123456 Authority=Developer ID Application: GitHave (TEAM123456)'
      }
    }
    if (invocation.operation === 'verify_installer') {
      return {
        status: 0,
        stdout:
          'accepted source=Notarized Developer ID origin=Developer ID Installer: GitHave (TEAM123456)'
      }
    }
    if (invocation.operation === 'verify_staple') {
      return { status: 0, stdout: 'The validate action worked!' }
    }
    if (invocation.operation === 'launch') return { status: 0, stdout: 'launched' }
    if (invocation.operation === 'confirm_handoff') {
      return { status: 0, stdout: 'handoff confirmed' }
    }
    throw new Error(`unexpected operation ${invocation.operation}`)
  }
}

test('verifies Developer ID, Team ID, notarization, and staple before locked launch', (t) => {
  const fixture = createArtifact(t)
  const calls = []
  const adapter = createDarwinInstallerAdapter({
    commandRunner: successfulRunner(calls),
    descriptor: descriptor(fixture)
  })

  assert.equal(adapter.adapterId, 'darwin-signed-zip-v1')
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
    ['verify_application', 'verify_installer', 'verify_staple', 'launch', 'confirm_handoff']
  )
  for (const call of calls) {
    assert.equal(call.inputFd > 0, true)
    assert.equal(call.shell, false)
    assert.equal(call.args.at(-1), `/dev/fd/${call.inputFd}`)
    assert.equal(call.args.includes(fixture.artifactPath), false)
    assert.equal(
      ['/usr/bin/codesign', '/usr/bin/open', '/usr/bin/xcrun', '/usr/sbin/spctl'].includes(
        call.executable
      ),
      true
    )
  }
  fixture.gate.release(fixture.artifact)
})

test('uses the held descriptor after the staged pathname is replaced', (t) => {
  const fixture = createArtifact(t)
  const movedPath = `${fixture.artifactPath}.original`
  fs.renameSync(fixture.artifactPath, movedPath)
  fs.writeFileSync(fixture.artifactPath, 'unsigned replacement bytes\n')
  const calls = []
  const adapter = createDarwinInstallerAdapter({
    commandRunner: successfulRunner(calls),
    descriptor: descriptor(fixture)
  })
  assert.equal(adapter.verifyPublisher(fixture.artifact).status, 'Supported')
  assert.equal(
    calls.every((call) => call.args.includes(fixture.artifactPath) === false),
    true
  )
  fixture.gate.release(fixture.artifact)
})

test('reports unsupported for packaging or publisher evidence drift', (t) => {
  const fixture = createArtifact(t)
  const base = descriptor(fixture)
  const cases = [
    {
      ...base,
      distribution: { ...base.distribution, appManifestDigest: sha256('other app') }
    },
    { ...base, update: { ...base.update, artifactType: 'dmg' } },
    {
      ...base,
      publisherPolicy: { ...base.publisherPolicy, signatureKind: 'ad_hoc' }
    },
    {
      ...base,
      publisherPolicy: { ...base.publisherPolicy, applicationIdentity: '' }
    },
    { ...base, publisherPolicy: { ...base.publisherPolicy, notarized: false } },
    { ...base, publisherPolicy: { ...base.publisherPolicy, stapled: false } }
  ]
  for (const candidate of cases) {
    const calls = []
    const adapter = createDarwinInstallerAdapter({
      commandRunner: successfulRunner(calls),
      descriptor: candidate
    })
    const result = adapter.verifyPublisher(fixture.artifact)
    assert.equal(result.status, 'Unsupported')
    assert.equal(typeof result.reason, 'string')
    assert.equal(calls.length, 0)
  }

  const rejected = createDarwinInstallerAdapter({
    commandRunner(invocation) {
      return { status: 1, stderr: `rejected ${invocation.operation}` }
    },
    descriptor: base
  })
  assert.equal(rejected.verifyPublisher(fixture.artifact).status, 'Unsupported')
  fixture.gate.release(fixture.artifact)
})

test('rejects ordinary objects and released artifacts', (t) => {
  const fixture = createArtifact(t)
  const adapter = createDarwinInstallerAdapter({
    commandRunner: successfulRunner([]),
    descriptor: descriptor(fixture)
  })
  assert.throws(
    () => adapter.verifyPublisher({}),
    (error) => error?.code === 'VERIFIED_INSTALLER_ARTIFACT_INVALID'
  )
  fixture.gate.release(fixture.artifact)
  assert.throws(
    () => adapter.launch(fixture.artifact),
    (error) => error?.code === 'VERIFIED_INSTALLER_ARTIFACT_INVALID'
  )
})
