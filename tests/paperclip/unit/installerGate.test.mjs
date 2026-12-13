import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/PaperclipInstallerGate.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-06 must provide src/main/paperclip/PaperclipInstallerGate.js'
)

const { createPaperclipInstallerGate } = await import(pathToFileURL(implementationPath).href)
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

function createRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-installer-gate-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

function fileIdentity(stat, overrides = {}) {
  const base =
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
  return { ...base, ...overrides }
}

function createFixture(t, overrides = {}) {
  const stagingRoot = createRoot(t)
  const attemptId = overrides.attemptId ?? 'attempt-1'
  const attemptRoot = path.join(stagingRoot, attemptId)
  fs.mkdirSync(attemptRoot, { mode: 0o700 })
  const artifactPath = path.join(attemptRoot, 'installer.artifact')
  const bytes = Buffer.from(overrides.bytes ?? 'verified installer bytes\n')
  fs.writeFileSync(artifactPath, bytes, { mode: 0o600 })
  const stat = fs.statSync(artifactPath)
  const token = {
    arch: 'x64',
    artifactDigest: sha256(bytes),
    attemptId,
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
    stagedFileIdentity: fileIdentity(stat),
    stagedFileName: 'installer.artifact',
    status: 'install_allowed',
    toSchemaVersion: 2,
    tokenSchemaVersion: 2,
    toVersion: overrides.toVersion ?? '2.0.0',
    userDataIdentity: sha256('paperclip-user-data'),
    writeFenceEpoch: 13,
    ...overrides.token
  }
  const tokenPath = path.join(attemptRoot, 'install-allowed.json')
  fs.writeFileSync(tokenPath, `${JSON.stringify(token)}\n`, { mode: 0o600 })
  return { artifactPath, attemptRoot, stagingRoot, token, tokenPath }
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

test('reopens no-follow, verifies exact identity/digests, consumes token durably, and keeps artifact handle locked', (t) => {
  const fixture = createFixture(t)
  const events = []
  const fsImpl = new Proxy(fs, {
    get(target, property) {
      if (property === 'unlinkSync') {
        return (...args) => {
          events.push('token-delete')
          return target.unlinkSync(...args)
        }
      }
      if (property === 'fsyncSync') {
        return (fd) => {
          events.push('fsync')
          return target.fsyncSync(fd)
        }
      }
      return target[property]
    }
  })
  const gate = createPaperclipInstallerGate({
    fsImpl,
    now: () => 1_786_944_000_001,
    stagingRoot: fixture.stagingRoot
  })
  const artifact = gate.consume({
    expectedBinding: expectedBinding(fixture.token),
    tokenPath: fixture.tokenPath
  })
  assert.deepEqual(Object.keys(artifact), [])
  assert.equal(JSON.stringify(artifact), '{}')
  assert.deepEqual(gate.inspect(artifact), {
    arch: 'x64',
    artifactDigest: fixture.token.artifactDigest,
    attemptId: 'attempt-1',
    backupDigest: fixture.token.backupDigest,
    fileIdentity: fixture.token.stagedFileIdentity,
    fromManifestDigest: fixture.token.fromManifestDigest,
    installerAdapterId: fixture.token.installerAdapterId,
    manifestDigest: fixture.token.manifestDigest,
    platform: 'darwin',
    toSchemaVersion: 2,
    toVersion: '2.0.0',
    userDataIdentity: fixture.token.userDataIdentity,
    writeFenceEpoch: 13
  })
  assert.equal(fs.existsSync(fixture.tokenPath), false)
  const consumedPath = path.join(fixture.attemptRoot, 'install-consumed.json')
  assert.equal(fs.existsSync(consumedPath), true)
  assert.deepEqual(JSON.parse(fs.readFileSync(consumedPath, 'utf8')), {
    authorization: expectedBinding(fixture.token),
    consumedAt: 1_786_944_000_001,
    status: 'token_consumed',
    tokenSchemaVersion: 2
  })
  assert.equal(events.includes('token-delete'), true)
  assert.equal(events.includes('fsync'), true)
  assert.equal(gate.release(artifact), true)
  assert.equal(gate.release(artifact), false)
})

test('rejects token attempt/version/schema/nonce/expiry/manifest/artifact/identity drift', (t) => {
  const mutations = [
    (token) => {
      token.attemptId = 'other-attempt'
    },
    (token) => {
      token.toVersion = '2.0.1'
    },
    (token) => {
      token.toSchemaVersion = 3
    },
    (token) => {
      token.nonce = '6b'.repeat(32)
    },
    (token) => {
      token.manifestDigest = sha256('other manifest')
    },
    (token) => {
      token.artifactDigest = sha256('other artifact')
    },
    (token) => {
      token.backupDigest = sha256('other backup')
    },
    (token) => {
      token.fromManifestDigest = sha256('other old runtime')
    },
    (token) => {
      token.installerAdapterId = 'other-adapter-v1'
    },
    (token) => {
      token.platform = 'linux'
    },
    (token) => {
      token.userDataIdentity = sha256('other-user-data')
    },
    (token) => {
      token.writeFenceEpoch += 1
    },
    (token) => {
      token.stagedFileIdentity.size += 1
    },
    (token) => {
      token.extra = true
    }
  ]
  for (const mutate of mutations) {
    const fixture = createFixture(t)
    const diskToken = structuredClone(fixture.token)
    mutate(diskToken)
    fs.writeFileSync(fixture.tokenPath, JSON.stringify(diskToken))
    const gate = createPaperclipInstallerGate({
      now: () => 1_786_944_000_001,
      stagingRoot: fixture.stagingRoot
    })
    assert.throws(
      () =>
        gate.consume({
          expectedBinding: expectedBinding(fixture.token),
          tokenPath: fixture.tokenPath
        }),
      (error) => error?.code === 'INSTALL_TOKEN_INVALID'
    )
  }

  const expired = createFixture(t)
  const expiredGate = createPaperclipInstallerGate({
    now: () => expired.token.expiresAt + 1,
    stagingRoot: expired.stagingRoot
  })
  assert.throws(
    () =>
      expiredGate.consume({
        expectedBinding: expectedBinding(expired.token),
        tokenPath: expired.tokenPath
      }),
    (error) => error?.code === 'INSTALL_TOKEN_EXPIRED'
  )
})

test('rejects same-version content replacement, rename, symlink, hardlink, and unavailable identity', (t) => {
  for (const scenario of ['replacement', 'rename', 'symlink', 'hardlink', 'identity-unavailable']) {
    const fixture = createFixture(t, { toVersion: '1.0.0' })
    if (scenario === 'replacement') {
      fs.writeFileSync(fixture.artifactPath, 'replacement bytes\n')
    }
    if (scenario === 'rename') {
      fs.renameSync(fixture.artifactPath, `${fixture.artifactPath}.moved`)
    }
    if (scenario === 'symlink') {
      fs.renameSync(fixture.artifactPath, `${fixture.artifactPath}.original`)
      fs.symlinkSync(`${fixture.artifactPath}.original`, fixture.artifactPath)
    }
    if (scenario === 'hardlink') {
      fs.linkSync(fixture.artifactPath, `${fixture.artifactPath}.link`)
    }
    if (scenario === 'identity-unavailable') {
      fixture.token.stagedFileIdentity.inode = null
      fs.writeFileSync(fixture.tokenPath, JSON.stringify(fixture.token))
    }
    const gate = createPaperclipInstallerGate({
      now: () => 1_786_944_000_001,
      stagingRoot: fixture.stagingRoot
    })
    assert.throws(
      () =>
        gate.consume({
          expectedBinding: expectedBinding(fixture.token),
          tokenPath: fixture.tokenPath
        }),
      (error) =>
        ['INSTALL_TOKEN_INVALID', 'STAGED_ARTIFACT_IDENTITY_MISMATCH'].includes(error?.code)
    )
  }
})

test('keeps token before consume crash and makes after-consume crash non-replayable', (t) => {
  const before = createFixture(t)
  const beforeGate = createPaperclipInstallerGate({
    hooks: {
      beforeConsume() {
        throw new Error('crash before consume')
      }
    },
    now: () => 1_786_944_000_001,
    stagingRoot: before.stagingRoot
  })
  assert.throws(
    () =>
      beforeGate.consume({
        expectedBinding: expectedBinding(before.token),
        tokenPath: before.tokenPath
      }),
    /crash before consume/u
  )
  assert.equal(fs.existsSync(before.tokenPath), true)

  const after = createFixture(t)
  const afterGate = createPaperclipInstallerGate({
    hooks: {
      afterConsume() {
        throw new Error('crash after consume')
      }
    },
    now: () => 1_786_944_000_001,
    stagingRoot: after.stagingRoot
  })
  assert.throws(
    () =>
      afterGate.consume({
        expectedBinding: expectedBinding(after.token),
        tokenPath: after.tokenPath
      }),
    /crash after consume/u
  )
  assert.equal(fs.existsSync(after.tokenPath), false)
  assert.throws(
    () =>
      afterGate.consume({
        expectedBinding: expectedBinding(after.token),
        tokenPath: after.tokenPath
      }),
    (error) => error?.code === 'INSTALL_TOKEN_REPLAY'
  )
  const restartedAfterGate = createPaperclipInstallerGate({
    now: () => 1_786_944_000_002,
    stagingRoot: after.stagingRoot
  })
  assert.throws(
    () =>
      restartedAfterGate.consume({
        expectedBinding: expectedBinding(after.token),
        tokenPath: after.tokenPath
      }),
    (error) => error?.code === 'INSTALL_TOKEN_REPLAY'
  )
})
