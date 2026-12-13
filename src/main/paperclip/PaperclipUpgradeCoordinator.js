import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  validateDevelopmentFixturePair,
  validateUpgradeRuntimeEntry
} from './upgradeRuntimeLock.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const ATTEMPT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const MAX_TOKEN_TTL_MS = 5 * 60 * 1_000
const RECOVERY_CATEGORIES = Object.freeze([
  'attachments',
  'database',
  'journals',
  'keys_config',
  'schema_metadata',
  'skills'
])

export class PaperclipUpgradeCoordinatorError extends Error {
  constructor(code, message, reason) {
    super(message)
    this.name = 'PaperclipUpgradeCoordinatorError'
    this.code = code
    if (reason !== undefined) this.reason = reason
  }
}

function fail(code, message, reason) {
  throw new PaperclipUpgradeCoordinatorError(code, message, reason)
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

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function validateDependencies(options) {
  if (
    !isPlainObject(options) ||
    typeof options.stagingRoot !== 'string' ||
    !path.isAbsolute(options.stagingRoot) ||
    typeof options.mutatingBarrier?.quiesce !== 'function' ||
    typeof options.lifecycle?.inspectBlockers !== 'function' ||
    typeof options.lifecycle?.stop !== 'function' ||
    typeof options.backupService?.backup !== 'function' ||
    typeof options.journal?.write !== 'function' ||
    typeof options.journal?.read !== 'function' ||
    typeof options.now !== 'function' ||
    typeof options.randomBytes !== 'function'
  ) {
    fail('UPGRADE_COORDINATOR_INVALID', 'Upgrade coordinator dependencies are incomplete')
  }
  const stat = options.fsImpl.lstatSync(options.stagingRoot)
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('UPGRADE_COORDINATOR_INVALID', 'Staging root must be an owned real directory')
  }
}

function validateAttempt(input) {
  if (
    !isPlainObject(input) ||
    typeof input.attemptId !== 'string' ||
    !ATTEMPT_PATTERN.test(input.attemptId) ||
    !Number.isSafeInteger(input.epoch) ||
    input.epoch < 1 ||
    !Number.isSafeInteger(input.timeoutMs) ||
    input.timeoutMs < 1
  ) {
    fail('UPGRADE_COORDINATOR_INVALID', 'Upgrade attempt identity is invalid')
  }
}

function resolveRuntimePolicy(mode, runtimePolicy) {
  if (mode === 'development') {
    return validateDevelopmentFixturePair(runtimePolicy)
  }
  if (mode !== 'release') {
    fail('UPGRADE_COORDINATOR_INVALID', 'Upgrade mode must be explicit')
  }
  if (runtimePolicy?.evidenceClass === 'development_fixture') {
    fail(
      'DEVELOPMENT_FIXTURE_RELEASE_FORBIDDEN',
      'Development fixture cannot authorize production install'
    )
  }
  const validated = validateUpgradeRuntimeEntry(runtimePolicy)
  if (validated.status === 'unsupported') {
    fail(
      'UPGRADE_CAPABILITY_UNSUPPORTED',
      'In-app upgrade has no eligible prior release artifact',
      validated.reason
    )
  }
  return validated
}

function assertNoBlockers(blockers) {
  if (
    !isPlainObject(blockers) ||
    !Number.isSafeInteger(blockers.activeRunCount) ||
    blockers.activeRunCount < 0 ||
    typeof blockers.handActive !== 'boolean' ||
    typeof blockers.snapshotLeaseActive !== 'boolean'
  ) {
    fail('UPGRADE_COORDINATOR_INVALID', 'Upgrade blocker snapshot is invalid')
  }
  if (blockers.activeRunCount > 0 || blockers.handActive || blockers.snapshotLeaseActive) {
    fail('UPGRADE_BLOCKED', 'Active run, Hand, or SnapshotLease blocks upgrade')
  }
}

function stagedFileIdentity(stat) {
  if (process.platform === 'win32') {
    return Object.freeze({
      device: null,
      fileId: `${stat.dev}:${stat.ino}`,
      inode: null,
      mtimeMs: stat.mtimeMs,
      platform: 'win32',
      size: stat.size
    })
  }
  return Object.freeze({
    device: String(stat.dev),
    fileId: null,
    inode: String(stat.ino),
    mtimeMs: stat.mtimeMs,
    platform: process.platform,
    size: stat.size
  })
}

function openNoFollow(fsImpl, filePath) {
  const noFollow = fsImpl.constants?.O_NOFOLLOW ?? 0
  return fsImpl.openSync(filePath, fsImpl.constants.O_RDONLY | noFollow)
}

function inspectOpenArtifact(fsImpl, filePath) {
  let descriptor = null
  try {
    descriptor = openNoFollow(fsImpl, filePath)
    const stat = fsImpl.fstatSync(descriptor)
    if (!stat.isFile() || stat.nlink !== 1) {
      fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Staged artifact must have one regular-file link')
    }
    const bytes = fsImpl.readFileSync(descriptor)
    return Object.freeze({
      artifactDigest: sha256(bytes),
      identity: stagedFileIdentity(stat)
    })
  } catch (error) {
    if (error?.code === 'STAGED_ARTIFACT_IDENTITY_MISMATCH') throw error
    fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Staged artifact cannot be reopened safely')
  } finally {
    if (descriptor !== null) fsImpl.closeSync(descriptor)
  }
}

function durableTokenWrite(fsImpl, directory, tokenPath, token) {
  const temporaryPath = `${tokenPath}.tmp`
  let fileDescriptor = null
  let directoryDescriptor = null
  try {
    fileDescriptor = fsImpl.openSync(temporaryPath, 'wx', 0o600)
    fsImpl.writeFileSync(fileDescriptor, Buffer.from(`${canonicalJson(token)}\n`))
    fsImpl.fsyncSync(fileDescriptor)
    fsImpl.closeSync(fileDescriptor)
    fileDescriptor = null
    fsImpl.renameSync(temporaryPath, tokenPath)
    directoryDescriptor = fsImpl.openSync(directory, 'r')
    fsImpl.fsyncSync(directoryDescriptor)
    fsImpl.closeSync(directoryDescriptor)
    directoryDescriptor = null
  } catch {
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
    fail('INSTALL_TOKEN_WRITE_FAILED', 'Install authorization token was not durable')
  }
}

export function createPaperclipUpgradeCoordinator(options = {}) {
  const resolved = {
    ...options,
    fsImpl: options.fsImpl ?? fs,
    now: options.now ?? Date.now,
    randomBytes: options.randomBytes ?? crypto.randomBytes
  }
  validateDependencies(resolved)
  const issuedTokens = new Map()

  async function prepareExit(input) {
    validateAttempt(input)
    await resolved.mutatingBarrier.quiesce({
      attemptId: input.attemptId,
      epoch: input.epoch,
      timeoutMs: input.timeoutMs
    })
    await resolved.lifecycle.stop()
    return Object.freeze({
      attemptId: input.attemptId,
      installAllowedToken: null,
      status: 'prepared_exit'
    })
  }

  async function authorizeInstall(input) {
    validateAttempt(input)
    if (
      typeof input.installerSourcePath !== 'string' ||
      !path.isAbsolute(input.installerSourcePath) ||
      typeof input.installerAdapterId !== 'string' ||
      !ATTEMPT_PATTERN.test(input.installerAdapterId) ||
      typeof input.userDataIdentity !== 'string' ||
      !SHA256_PATTERN.test(input.userDataIdentity) ||
      !Number.isSafeInteger(input.tokenTtlMs) ||
      input.tokenTtlMs < 1 ||
      input.tokenTtlMs > MAX_TOKEN_TTL_MS
    ) {
      fail('UPGRADE_COORDINATOR_INVALID', 'Installer staging input is invalid')
    }
    const policy = resolveRuntimePolicy(input.mode, input.runtimePolicy)
    assertNoBlockers(resolved.lifecycle.inspectBlockers())
    await resolved.mutatingBarrier.quiesce({
      attemptId: input.attemptId,
      epoch: input.epoch,
      timeoutMs: input.timeoutMs
    })

    const backupRequest = Object.freeze({
      attemptId: input.attemptId,
      categories: RECOVERY_CATEGORIES,
      userDataIdentity: input.userDataIdentity,
      writeFenceEpoch: input.epoch
    })
    const backupReceipt = await resolved.backupService.backup(backupRequest)
    if (
      !isPlainObject(backupReceipt) ||
      backupReceipt.status !== 'verified' ||
      !SHA256_PATTERN.test(backupReceipt.digest) ||
      canonicalJson(backupReceipt.categories) !== canonicalJson(RECOVERY_CATEGORIES) ||
      backupReceipt.userDataIdentity !== input.userDataIdentity ||
      backupReceipt.writeFenceEpoch !== input.epoch
    ) {
      fail('UPGRADE_BACKUP_FAILED', 'Complete upgrade recovery-set backup is not verified')
    }
    await resolved.lifecycle.stop()

    let sourceStat
    try {
      sourceStat = resolved.fsImpl.lstatSync(input.installerSourcePath)
    } catch {
      fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Installer source is missing')
    }
    if (!sourceStat.isFile() || sourceStat.isSymbolicLink() || sourceStat.nlink !== 1) {
      fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Installer source identity is unsafe')
    }

    const attemptDirectory = path.join(resolved.stagingRoot, input.attemptId)
    try {
      resolved.fsImpl.mkdirSync(attemptDirectory, { mode: 0o700 })
    } catch {
      fail('UPGRADE_ATTEMPT_REPLAY', 'Upgrade staging attempt already exists')
    }
    const stagedArtifactPath = path.join(attemptDirectory, 'installer.artifact')
    resolved.fsImpl.renameSync(input.installerSourcePath, stagedArtifactPath)
    const opened = inspectOpenArtifact(resolved.fsImpl, stagedArtifactPath)
    if (opened.artifactDigest !== policy.newRuntime.artifactDigest) {
      fail('STAGED_ARTIFACT_DIGEST_MISMATCH', 'Staged installer digest does not match policy')
    }
    let stagedDescriptor = null
    try {
      stagedDescriptor = openNoFollow(resolved.fsImpl, stagedArtifactPath)
      resolved.fsImpl.fsyncSync(stagedDescriptor)
    } finally {
      if (stagedDescriptor !== null) resolved.fsImpl.closeSync(stagedDescriptor)
    }

    const updatedAt = new Date(resolved.now()).toISOString()
    const journalBase = {
      arch: policy.target.arch,
      artifactDigest: policy.newRuntime.artifactDigest,
      attemptId: input.attemptId,
      backupDigest: backupReceipt.digest,
      fromManifestDigest: policy.oldRuntime.runtimeManifestDigest,
      fromSchemaVersion: policy.oldRuntime.schemaVersion,
      fromVersion: policy.oldRuntime.version,
      installerAdapterId: input.installerAdapterId,
      journalSchemaVersion: 2,
      manifestDigest: policy.newRuntime.runtimeManifestDigest,
      migrationState: 'not_started',
      platform: policy.target.platform,
      stagedFileIdentity: opened.identity,
      state: 'staged',
      toSchemaVersion: policy.newRuntime.schemaVersion,
      toVersion: policy.newRuntime.version,
      updatedAt,
      userDataIdentity: input.userDataIdentity,
      writeFenceEpoch: input.epoch
    }
    resolved.journal.write(journalBase)

    const nonceBytes = resolved.randomBytes(32)
    if (!Buffer.isBuffer(nonceBytes) || nonceBytes.length !== 32) {
      fail('INSTALL_TOKEN_RANDOM_INVALID', 'Install token nonce source is invalid')
    }
    const issuedAt = resolved.now()
    const installAllowedToken = deepFreeze({
      arch: policy.target.arch,
      artifactDigest: policy.newRuntime.artifactDigest,
      attemptId: input.attemptId,
      backupDigest: backupReceipt.digest,
      expiresAt: issuedAt + input.tokenTtlMs,
      fromManifestDigest: policy.oldRuntime.runtimeManifestDigest,
      fromSchemaVersion: policy.oldRuntime.schemaVersion,
      fromVersion: policy.oldRuntime.version,
      installerAdapterId: input.installerAdapterId,
      issuedAt,
      manifestDigest: policy.newRuntime.runtimeManifestDigest,
      nonce: nonceBytes.toString('hex'),
      platform: policy.target.platform,
      stagedFileIdentity: opened.identity,
      stagedFileName: 'installer.artifact',
      status: 'install_allowed',
      toSchemaVersion: policy.newRuntime.schemaVersion,
      tokenSchemaVersion: 2,
      toVersion: policy.newRuntime.version,
      userDataIdentity: input.userDataIdentity,
      writeFenceEpoch: input.epoch
    })
    const tokenPath = path.join(attemptDirectory, 'install-allowed.json')
    durableTokenWrite(resolved.fsImpl, attemptDirectory, tokenPath, installAllowedToken)
    resolved.journal.write({ ...journalBase, state: 'install_allowed' })
    issuedTokens.set(installAllowedToken.nonce, {
      claimed: false,
      stagedArtifactPath,
      token: installAllowedToken,
      tokenPath
    })
    return Object.freeze({
      installAllowedToken,
      stagedArtifactPath,
      status: 'install_authorized',
      tokenPath
    })
  }

  function claimInstallToken(token) {
    if (!isPlainObject(token) || typeof token.nonce !== 'string') {
      fail('INSTALL_TOKEN_INVALID', 'Install token is invalid')
    }
    const issued = issuedTokens.get(token.nonce)
    if (issued === undefined || canonicalJson(issued.token) !== canonicalJson(token)) {
      fail('INSTALL_TOKEN_INVALID', 'Install token binding is invalid')
    }
    if (issued.claimed) fail('INSTALL_TOKEN_REPLAY', 'Install token was already claimed')
    if (resolved.now() > issued.token.expiresAt) {
      fail('INSTALL_TOKEN_EXPIRED', 'Install token expired')
    }
    const opened = inspectOpenArtifact(resolved.fsImpl, issued.stagedArtifactPath)
    if (
      opened.artifactDigest !== issued.token.artifactDigest ||
      canonicalJson(opened.identity) !== canonicalJson(issued.token.stagedFileIdentity)
    ) {
      fail('STAGED_ARTIFACT_IDENTITY_MISMATCH', 'Staged installer identity drifted')
    }
    issued.claimed = true
    return Object.freeze({
      arch: issued.token.arch,
      artifactDigest: issued.token.artifactDigest,
      attemptId: issued.token.attemptId,
      backupDigest: issued.token.backupDigest,
      claimed: true,
      fromManifestDigest: issued.token.fromManifestDigest,
      installerAdapterId: issued.token.installerAdapterId,
      manifestDigest: issued.token.manifestDigest,
      platform: issued.token.platform,
      stagedArtifactPath: issued.stagedArtifactPath,
      userDataIdentity: issued.token.userDataIdentity,
      writeFenceEpoch: issued.token.writeFenceEpoch
    })
  }

  return Object.freeze({ authorizeInstall, claimInstallToken, prepareExit })
}
