import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const NONCE_PATTERN = /^[a-f0-9]{64}$/u
const ATTEMPT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const VERIFIED_ARTIFACTS = new WeakMap()

export class PaperclipInstallerGateError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipInstallerGateError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipInstallerGateError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function validatePositiveInteger(value, code, label) {
  if (!Number.isSafeInteger(value) || value < 1) fail(code, `${label} must be positive`)
}

function validateFileIdentity(identity, code) {
  exactKeys(
    identity,
    ['device', 'fileId', 'inode', 'mtimeMs', 'platform', 'size'],
    code,
    'staged file identity'
  )
  if (
    !['darwin', 'linux', 'win32'].includes(identity.platform) ||
    !Number.isSafeInteger(identity.size) ||
    identity.size < 0 ||
    typeof identity.mtimeMs !== 'number' ||
    !Number.isFinite(identity.mtimeMs) ||
    identity.mtimeMs < 0
  ) {
    fail(code, 'Staged file identity metadata is invalid')
  }
  if (identity.platform === 'win32') {
    if (
      typeof identity.fileId !== 'string' ||
      identity.fileId.length === 0 ||
      identity.device !== null ||
      identity.inode !== null
    ) {
      fail(code, 'Windows staged file identity is unavailable')
    }
    return
  }
  if (
    identity.fileId !== null ||
    typeof identity.device !== 'string' ||
    typeof identity.inode !== 'string' ||
    !/^(?:0|[1-9][0-9]*)$/u.test(identity.device) ||
    !/^(?:0|[1-9][0-9]*)$/u.test(identity.inode)
  ) {
    fail(code, 'POSIX staged file identity is unavailable')
  }
}

function validateToken(token) {
  exactKeys(
    token,
    [
      'arch',
      'artifactDigest',
      'attemptId',
      'backupDigest',
      'expiresAt',
      'fromManifestDigest',
      'fromSchemaVersion',
      'fromVersion',
      'installerAdapterId',
      'issuedAt',
      'manifestDigest',
      'nonce',
      'platform',
      'stagedFileIdentity',
      'stagedFileName',
      'status',
      'toSchemaVersion',
      'tokenSchemaVersion',
      'toVersion',
      'userDataIdentity',
      'writeFenceEpoch'
    ],
    'INSTALL_TOKEN_INVALID',
    'install token'
  )
  if (
    token.tokenSchemaVersion !== 2 ||
    token.status !== 'install_allowed' ||
    typeof token.attemptId !== 'string' ||
    !ATTEMPT_PATTERN.test(token.attemptId) ||
    !SEMVER_PATTERN.test(token.fromVersion) ||
    !SEMVER_PATTERN.test(token.toVersion) ||
    !ATTEMPT_PATTERN.test(token.installerAdapterId) ||
    !['darwin', 'linux', 'win32'].includes(token.platform) ||
    !['arm64', 'x64'].includes(token.arch) ||
    !SHA256_PATTERN.test(token.manifestDigest) ||
    !SHA256_PATTERN.test(token.artifactDigest) ||
    !SHA256_PATTERN.test(token.backupDigest) ||
    !SHA256_PATTERN.test(token.fromManifestDigest) ||
    !SHA256_PATTERN.test(token.userDataIdentity) ||
    !NONCE_PATTERN.test(token.nonce) ||
    token.stagedFileName !== 'installer.artifact' ||
    !Number.isSafeInteger(token.issuedAt) ||
    !Number.isSafeInteger(token.expiresAt) ||
    token.expiresAt <= token.issuedAt
  ) {
    fail('INSTALL_TOKEN_INVALID', 'Install token identity is invalid')
  }
  validatePositiveInteger(token.fromSchemaVersion, 'INSTALL_TOKEN_INVALID', 'fromSchemaVersion')
  validatePositiveInteger(token.toSchemaVersion, 'INSTALL_TOKEN_INVALID', 'toSchemaVersion')
  validatePositiveInteger(token.writeFenceEpoch, 'INSTALL_TOKEN_INVALID', 'writeFenceEpoch')
  validateFileIdentity(token.stagedFileIdentity, 'INSTALL_TOKEN_INVALID')
}

function validateExpectedBinding(binding) {
  exactKeys(
    binding,
    [
      'arch',
      'artifactDigest',
      'attemptId',
      'backupDigest',
      'fromManifestDigest',
      'installerAdapterId',
      'manifestDigest',
      'nonce',
      'platform',
      'stagedFileIdentity',
      'toSchemaVersion',
      'toVersion',
      'userDataIdentity',
      'writeFenceEpoch'
    ],
    'INSTALL_TOKEN_INVALID',
    'expected install binding'
  )
  if (
    !ATTEMPT_PATTERN.test(binding.attemptId) ||
    !ATTEMPT_PATTERN.test(binding.installerAdapterId) ||
    !['darwin', 'linux', 'win32'].includes(binding.platform) ||
    !['arm64', 'x64'].includes(binding.arch) ||
    !SEMVER_PATTERN.test(binding.toVersion) ||
    !SHA256_PATTERN.test(binding.manifestDigest) ||
    !SHA256_PATTERN.test(binding.artifactDigest) ||
    !SHA256_PATTERN.test(binding.backupDigest) ||
    !SHA256_PATTERN.test(binding.fromManifestDigest) ||
    !SHA256_PATTERN.test(binding.userDataIdentity) ||
    !NONCE_PATTERN.test(binding.nonce)
  ) {
    fail('INSTALL_TOKEN_INVALID', 'Expected install binding is invalid')
  }
  validatePositiveInteger(binding.toSchemaVersion, 'INSTALL_TOKEN_INVALID', 'toSchemaVersion')
  validatePositiveInteger(binding.writeFenceEpoch, 'INSTALL_TOKEN_INVALID', 'writeFenceEpoch')
  validateFileIdentity(binding.stagedFileIdentity, 'INSTALL_TOKEN_INVALID')
}

function identityFromStat(stat) {
  if (process.platform === 'win32') {
    return {
      device: null,
      fileId: `${stat.dev}:${stat.ino}`,
      inode: null,
      mtimeMs: stat.mtimeMs,
      platform: 'win32',
      size: stat.size
    }
  }
  return {
    device: String(stat.dev),
    fileId: null,
    inode: String(stat.ino),
    mtimeMs: stat.mtimeMs,
    platform: process.platform,
    size: stat.size
  }
}

function openNoFollow(fsImpl, filePath) {
  const noFollow = fsImpl.constants?.O_NOFOLLOW ?? 0
  return fsImpl.openSync(filePath, fsImpl.constants.O_RDONLY | noFollow)
}

function readTokenFile(fsImpl, tokenPath) {
  let descriptor = null
  try {
    const stat = fsImpl.lstatSync(tokenPath)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
      fail('INSTALL_TOKEN_INVALID', 'Install token is not a unique regular file')
    }
    descriptor = openNoFollow(fsImpl, tokenPath)
    return JSON.parse(fsImpl.readFileSync(descriptor, 'utf8'))
  } catch (error) {
    if (error?.code === 'INSTALL_TOKEN_INVALID') throw error
    fail('INSTALL_TOKEN_INVALID', 'Install token cannot be reopened or decoded')
  } finally {
    if (descriptor !== null) fsImpl.closeSync(descriptor)
  }
}

function validateConsumedRecord(record) {
  exactKeys(
    record,
    ['authorization', 'consumedAt', 'status', 'tokenSchemaVersion'],
    'INSTALL_TOKEN_INVALID',
    'consumed install record'
  )
  validateExpectedBinding(record.authorization)
  if (
    record.status !== 'token_consumed' ||
    record.tokenSchemaVersion !== 2 ||
    !Number.isSafeInteger(record.consumedAt) ||
    record.consumedAt < 0
  ) {
    fail('INSTALL_TOKEN_INVALID', 'Consumed install record is invalid')
  }
  return record
}

function readConsumedRecord(fsImpl, consumedPath) {
  let descriptor = null
  try {
    const stat = fsImpl.lstatSync(consumedPath)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
      fail('INSTALL_TOKEN_INVALID', 'Consumed install record is not a unique regular file')
    }
    descriptor = openNoFollow(fsImpl, consumedPath)
    return validateConsumedRecord(JSON.parse(fsImpl.readFileSync(descriptor, 'utf8')))
  } catch (error) {
    if (error?.code === 'INSTALL_TOKEN_INVALID') throw error
    fail('INSTALL_TOKEN_INVALID', 'Consumed install record cannot be reopened or decoded')
  } finally {
    if (descriptor !== null) fsImpl.closeSync(descriptor)
  }
}

function durableConsumedWrite(fsImpl, attemptRoot, consumedPath, record) {
  const temporaryPath = `${consumedPath}.tmp`
  let fileDescriptor = null
  let directoryDescriptor = null
  try {
    fileDescriptor = fsImpl.openSync(temporaryPath, 'wx', 0o600)
    fsImpl.writeFileSync(fileDescriptor, Buffer.from(`${canonicalJson(record)}\n`))
    fsImpl.fsyncSync(fileDescriptor)
    fsImpl.closeSync(fileDescriptor)
    fileDescriptor = null
    fsImpl.renameSync(temporaryPath, consumedPath)
    directoryDescriptor = fsImpl.openSync(attemptRoot, 'r')
    fsImpl.fsyncSync(directoryDescriptor)
    fsImpl.closeSync(directoryDescriptor)
    directoryDescriptor = null
  } catch (error) {
    if (fileDescriptor !== null) {
      try {
        fsImpl.closeSync(fileDescriptor)
      } catch (closeError) {
        void closeError
      }
    }
    if (directoryDescriptor !== null) {
      try {
        fsImpl.closeSync(directoryDescriptor)
      } catch (closeError) {
        void closeError
      }
    }
    try {
      fsImpl.rmSync(temporaryPath, { force: true })
    } catch (cleanupError) {
      void cleanupError
    }
    if (error?.code === 'EEXIST') fail('INSTALL_TOKEN_REPLAY', 'Install token was already consumed')
    fail('INSTALL_TOKEN_INVALID', 'Consumed install record was not durable')
  }
}

export function withVerifiedInstallerArtifact(artifact, callback) {
  const record = VERIFIED_ARTIFACTS.get(artifact)
  if (record === undefined || record.released) {
    fail('VERIFIED_INSTALLER_ARTIFACT_INVALID', 'Verified installer artifact is invalid')
  }
  if (typeof callback !== 'function') {
    fail('VERIFIED_INSTALLER_ARTIFACT_INVALID', 'Artifact consumer is invalid')
  }
  return callback(record)
}

export function createPaperclipInstallerGate({
  fsImpl = fs,
  hooks = {},
  now = Date.now,
  stagingRoot
} = {}) {
  if (
    typeof stagingRoot !== 'string' ||
    !path.isAbsolute(stagingRoot) ||
    typeof now !== 'function' ||
    !isPlainObject(hooks)
  ) {
    fail('INSTALLER_GATE_INVALID', 'Installer gate dependencies are invalid')
  }
  const rootStat = fsImpl.lstatSync(stagingRoot)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    fail('INSTALLER_GATE_INVALID', 'Staging root must be a real directory')
  }
  const consumedNonces = new Set()

  function consume({ expectedBinding, tokenPath } = {}) {
    validateExpectedBinding(expectedBinding)
    if (consumedNonces.has(expectedBinding.nonce)) {
      fail('INSTALL_TOKEN_REPLAY', 'Install token was already consumed')
    }
    if (typeof tokenPath !== 'string' || !path.isAbsolute(tokenPath)) {
      fail('INSTALL_TOKEN_INVALID', 'Install token path is invalid')
    }
    const resolvedRoot = path.resolve(stagingRoot)
    const resolvedTokenPath = path.resolve(tokenPath)
    if (
      !resolvedTokenPath.startsWith(`${resolvedRoot}${path.sep}`) ||
      path.basename(resolvedTokenPath) !== 'install-allowed.json'
    ) {
      fail('INSTALL_TOKEN_INVALID', 'Install token is outside app-owned staging')
    }
    const attemptRoot = path.dirname(resolvedTokenPath)
    const attemptStat = fsImpl.lstatSync(attemptRoot)
    if (
      !attemptStat.isDirectory() ||
      attemptStat.isSymbolicLink() ||
      path.basename(attemptRoot) !== expectedBinding.attemptId
    ) {
      fail('INSTALL_TOKEN_INVALID', 'Install attempt directory identity is invalid')
    }
    const consumedPath = path.join(attemptRoot, 'install-consumed.json')
    if (fsImpl.existsSync(consumedPath)) {
      const consumed = readConsumedRecord(fsImpl, consumedPath)
      if (canonicalJson(consumed.authorization) !== canonicalJson(expectedBinding)) {
        fail('INSTALL_TOKEN_INVALID', 'Consumed install record binding drifted')
      }
      fail('INSTALL_TOKEN_REPLAY', 'Install token was already consumed')
    }
    if (!fsImpl.existsSync(resolvedTokenPath)) {
      fail('INSTALL_TOKEN_INVALID', 'Install token is missing')
    }
    const token = readTokenFile(fsImpl, resolvedTokenPath)
    validateToken(token)
    const tokenBinding = {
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
    if (canonicalJson(tokenBinding) !== canonicalJson(expectedBinding)) {
      fail('INSTALL_TOKEN_INVALID', 'Install token binding drifted')
    }
    if (now() > token.expiresAt) fail('INSTALL_TOKEN_EXPIRED', 'Install token expired')

    const artifactPath = path.join(attemptRoot, token.stagedFileName)
    let artifactDescriptor = null
    try {
      let artifactStat
      try {
        artifactStat = fsImpl.lstatSync(artifactPath)
      } catch {
        fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Staged artifact is missing')
      }
      if (!artifactStat.isFile() || artifactStat.isSymbolicLink() || artifactStat.nlink !== 1) {
        fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Staged artifact is not a unique regular file')
      }
      artifactDescriptor = openNoFollow(fsImpl, artifactPath)
      const lockedStat = fsImpl.fstatSync(artifactDescriptor)
      if (!lockedStat.isFile() || lockedStat.nlink !== 1) {
        fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Locked artifact identity is invalid')
      }
      const actualIdentity = identityFromStat(lockedStat)
      const actualDigest = sha256(fsImpl.readFileSync(artifactDescriptor))
      if (
        canonicalJson(actualIdentity) !== canonicalJson(token.stagedFileIdentity) ||
        actualDigest !== token.artifactDigest
      ) {
        fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Staged artifact bytes or identity drifted')
      }

      hooks.beforeConsume?.()
      durableConsumedWrite(fsImpl, attemptRoot, consumedPath, {
        authorization: tokenBinding,
        consumedAt: now(),
        status: 'token_consumed',
        tokenSchemaVersion: 2
      })
      fsImpl.unlinkSync(resolvedTokenPath)
      let directoryDescriptor = null
      try {
        directoryDescriptor = fsImpl.openSync(attemptRoot, 'r')
        fsImpl.fsyncSync(directoryDescriptor)
      } finally {
        if (directoryDescriptor !== null) fsImpl.closeSync(directoryDescriptor)
      }
      consumedNonces.add(token.nonce)

      const artifact = Object.freeze(Object.create(null))
      VERIFIED_ARTIFACTS.set(artifact, {
        arch: token.arch,
        artifactDigest: token.artifactDigest,
        attemptId: token.attemptId,
        backupDigest: token.backupDigest,
        fd: artifactDescriptor,
        fileIdentity: Object.freeze(actualIdentity),
        fromManifestDigest: token.fromManifestDigest,
        installerAdapterId: token.installerAdapterId,
        manifestDigest: token.manifestDigest,
        path: artifactPath,
        platform: token.platform,
        released: false,
        toSchemaVersion: token.toSchemaVersion,
        toVersion: token.toVersion,
        userDataIdentity: token.userDataIdentity,
        writeFenceEpoch: token.writeFenceEpoch
      })
      artifactDescriptor = null
      hooks.afterConsume?.()
      return artifact
    } catch (error) {
      if (artifactDescriptor !== null) fsImpl.closeSync(artifactDescriptor)
      throw error
    }
  }

  function inspect(artifact) {
    return withVerifiedInstallerArtifact(artifact, (record) =>
      Object.freeze({
        arch: record.arch,
        artifactDigest: record.artifactDigest,
        attemptId: record.attemptId,
        backupDigest: record.backupDigest,
        fileIdentity: record.fileIdentity,
        fromManifestDigest: record.fromManifestDigest,
        installerAdapterId: record.installerAdapterId,
        manifestDigest: record.manifestDigest,
        platform: record.platform,
        toSchemaVersion: record.toSchemaVersion,
        toVersion: record.toVersion,
        userDataIdentity: record.userDataIdentity,
        writeFenceEpoch: record.writeFenceEpoch
      })
    )
  }

  function release(artifact) {
    const record = VERIFIED_ARTIFACTS.get(artifact)
    if (record === undefined || record.released) return false
    fsImpl.closeSync(record.fd)
    record.released = true
    return true
  }

  return Object.freeze({ consume, inspect, release })
}
