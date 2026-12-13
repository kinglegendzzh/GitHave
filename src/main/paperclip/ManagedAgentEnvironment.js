import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { validateAgentCliCompatibilityLock } from './agentCliCompatibilityLock.js'

const INPUT_KEYS = Object.freeze([
  'cliId',
  'compatibilityLock',
  'compatibilityResult',
  'authentication',
  'executionPolicy',
  'integrationEvidence'
])
const COMPATIBILITY_KEYS = Object.freeze([
  'schemaVersion',
  'cliId',
  'exactVersion',
  'status',
  'capabilityStatus',
  'reason',
  'executablePath',
  'distribution',
  'version',
  'health'
])
const RUN_RESULT_KEYS = Object.freeze(['exitCode', 'signal', 'stdout', 'stderr'])
const AUTHENTICATION_KEYS = Object.freeze(['status', 'evidenceDigest'])
const EXECUTION_POLICY_KEYS = Object.freeze([
  'executionMode',
  'workspaceStrategy',
  'permissionPolicy'
])
const PERMISSION_POLICY_KEYS = Object.freeze([
  'claudeDangerouslySkipPermissions',
  'codexBypassApprovalsAndSandbox',
  'acpApproveAll',
  'nonInteractive',
  'boardChat',
  'hand'
])
const EVIDENCE_KEYS = Object.freeze([
  'environment',
  'run',
  'sessionContinuity',
  'cancel',
  'failure',
  'toolEvents',
  'cost',
  'skills',
  'verification'
])
const DISTRIBUTION_KEYS = Object.freeze([
  'packageName',
  'publisher',
  'registry',
  'provenance',
  'artifactDigest'
])
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const AUTHORITY_RECEIPTS = new WeakMap()
const AUTHORITY_INPUT_KEYS = Object.freeze([
  'cliId',
  'compatibilityLock',
  'compatibilityResult'
])
const LEGACY_AUTHORITY_BINDING_KEYS = Object.freeze([
  'runtimeManifestDigest',
  'sourceLockDigest',
  'generation',
  'expiresAt'
])
const MANAGED_AUTHORITY_BINDING_KEYS = Object.freeze([
  ...LEGACY_AUTHORITY_BINDING_KEYS,
  'toolReceiptDigest',
  'installationId'
])
const AUTHORITY_FILE_IDENTITY_KEYS = Object.freeze([
  'platform',
  'device',
  'inode',
  'size',
  'mtimeNs'
])
const MAX_EXECUTABLE_BYTES = 512 * 1024 * 1024
const MAX_AUTHORITY_LIFETIME_MS = 5 * 60 * 1000

export class ManagedAgentEnvironmentError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ManagedAgentEnvironmentError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ManagedAgentEnvironmentError(code, message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertExactKeys(value, expected, code = 'MANAGED_AGENT_INPUT_INVALID') {
  if (!isPlainObject(value)) fail(code, 'Managed agent data must be a closed object')
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) {
    fail(code, 'Managed agent data contains a non-string field')
  }
  actual.sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, 'Managed agent data has unknown or missing fields')
  }
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function immutableClone(value) {
  return deepFreeze(structuredClone(value))
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return JSON.stringify(value)
  }
  fail('MANAGED_EXECUTABLE_AUTHORITY_INVALID', 'Executable authority is not canonical')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sameClosedObject(left, right, keys) {
  if (!isPlainObject(left) || !isPlainObject(right)) return false
  return keys.every((key) => left[key] === right[key])
}

function validateRunResult(value, label) {
  if (value === null) return null
  assertExactKeys(value, RUN_RESULT_KEYS)
  if (
    (!Number.isSafeInteger(value.exitCode) && value.exitCode !== null) ||
    (typeof value.signal !== 'string' && value.signal !== null) ||
    typeof value.stdout !== 'string' ||
    typeof value.stderr !== 'string' ||
    Buffer.byteLength(value.stdout) > 1024 * 1024 ||
    Buffer.byteLength(value.stderr) > 1024 * 1024
  ) {
    fail('MANAGED_AGENT_INPUT_INVALID', `${label} result is invalid`)
  }
  return value
}

function selectedOutput(result, probe) {
  if (probe.outputStream === 'stdout') return result.stdout
  if (probe.outputStream === 'stderr') return result.stderr
  return `${result.stdout}${result.stderr}`
}

function validateCompatibilityResult(value, cliId, entry) {
  assertExactKeys(value, COMPATIBILITY_KEYS)
  if (
    value.schemaVersion !== 1 ||
    value.cliId !== cliId ||
    !['verified', 'external_prerequisite', 'unsupported'].includes(value.status) ||
    !['verified', 'unknown', 'unsupported'].includes(value.capabilityStatus)
  ) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'Compatibility result header is invalid')
  }
  const capabilityPolicy = entry.compatibilityMode === 'capability_probe'
  if (
    capabilityPolicy
      ? value.status === 'verified'
        ? !SEMVER_PATTERN.test(value.exactVersion ?? '')
        : value.exactVersion !== null && !SEMVER_PATTERN.test(value.exactVersion)
      : value.exactVersion !== entry.exactVersion
  ) {
    fail('MANAGED_AGENT_LOCK_MISMATCH', 'CLI version differs from the compatibility lock')
  }
  const distributionMatchesPolicy =
    value.distribution !== null &&
    capabilityPolicy &&
    isPlainObject(entry.distributionPolicy) &&
    Object.keys(value.distribution).length === DISTRIBUTION_KEYS.length &&
    DISTRIBUTION_KEYS.every((key) => Object.hasOwn(value.distribution, key)) &&
    value.distribution.packageName === entry.distributionPolicy.packageName &&
    value.distribution.publisher === entry.distributionPolicy.publisher &&
    value.distribution.registry === entry.distributionPolicy.registry &&
    typeof value.distribution.provenance === 'string' &&
    (value.exactVersion === null
      ? value.distribution.provenance.startsWith(
          `${entry.distributionPolicy.provenancePrefix}@`
        ) &&
        SEMVER_PATTERN.test(value.distribution.provenance.split('@').at(-1) ?? '')
      : value.distribution.provenance ===
        `${entry.distributionPolicy.provenancePrefix}@${value.exactVersion}`) &&
    SHA256_PATTERN.test(value.distribution.artifactDigest)
  if (
    value.distribution !== null &&
    !(capabilityPolicy
      ? distributionMatchesPolicy
      : sameClosedObject(value.distribution, entry.distribution, DISTRIBUTION_KEYS))
  ) {
    fail('MANAGED_AGENT_LOCK_MISMATCH', 'CLI distribution differs from the compatibility lock')
  }
  const version = validateRunResult(value.version, 'Version probe')
  const health = validateRunResult(value.health, 'Health probe')

  if (value.status === 'verified') {
    const versionMatch = new RegExp(entry.probes.version.outputRegex).exec(
      selectedOutput(version, entry.probes.version)
    )
    if (
      value.capabilityStatus !== 'verified' ||
      value.reason !== null ||
      typeof value.executablePath !== 'string' ||
      (!path.posix.isAbsolute(value.executablePath) && !path.win32.isAbsolute(value.executablePath)) ||
      value.distribution === null ||
      version === null ||
      health === null ||
      version.exitCode !== 0 ||
      version.signal !== null ||
      health.exitCode !== 0 ||
      health.signal !== null ||
      versionMatch === null ||
      (capabilityPolicy && versionMatch.groups?.version !== value.exactVersion) ||
      !new RegExp(entry.probes.health.outputRegex).test(
        selectedOutput(health, entry.probes.health)
      )
    ) {
      fail('MANAGED_AGENT_LOCK_MISMATCH', 'Verified CLI evidence differs from the lock')
    }
  } else if (value.status === 'external_prerequisite') {
    if (
      value.capabilityStatus !== 'unknown' ||
      typeof value.reason !== 'string' ||
      !ID_PATTERN.test(value.reason)
    ) {
      fail('MANAGED_AGENT_INPUT_INVALID', 'External prerequisite result is invalid')
    }
  } else if (
    value.capabilityStatus !== 'unsupported' ||
    value.reason !== 'platform_unsupported'
  ) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'Unsupported compatibility result is invalid')
  }
  return value
}

function validateAuthorityBinding(binding, now) {
  const managedBinding =
    isPlainObject(binding) &&
    Object.hasOwn(binding, 'toolReceiptDigest') &&
    Object.hasOwn(binding, 'installationId')
  assertExactKeys(
    binding,
    managedBinding ? MANAGED_AUTHORITY_BINDING_KEYS : LEGACY_AUTHORITY_BINDING_KEYS,
    'MANAGED_EXECUTABLE_AUTHORITY_INVALID'
  )
  if (
    !SHA256_PATTERN.test(binding.runtimeManifestDigest) ||
    !SHA256_PATTERN.test(binding.sourceLockDigest) ||
    !Number.isSafeInteger(binding.generation) ||
    binding.generation < 1 ||
    !Number.isSafeInteger(binding.expiresAt) ||
    binding.expiresAt < 1 ||
    binding.expiresAt > now + MAX_AUTHORITY_LIFETIME_MS ||
    (managedBinding &&
      (!SHA256_PATTERN.test(binding.toolReceiptDigest) ||
        !ID_PATTERN.test(binding.installationId)))
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_EXPIRED', 'Executable authority lifetime is invalid')
  }
  return Object.freeze({
    ...binding,
    toolReceiptDigest: managedBinding ? binding.toolReceiptDigest : null,
    installationId: managedBinding ? binding.installationId : null
  })
}

function inspectExecutable(executablePath) {
  if (
    typeof executablePath !== 'string' ||
    executablePath.length < 2 ||
    executablePath.length > 4096 ||
    !path.isAbsolute(executablePath) ||
    path.normalize(executablePath) !== executablePath
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_DRIFT', 'Executable path is not canonical')
  }
  let canonicalPath
  let linkStats
  let descriptor
  try {
    canonicalPath = fs.realpathSync(executablePath)
    linkStats = fs.lstatSync(executablePath, { bigint: true })
    if (
      canonicalPath !== executablePath ||
      !linkStats.isFile() ||
      linkStats.isSymbolicLink() ||
      linkStats.nlink !== 1n ||
      linkStats.size < 1n ||
      linkStats.size > BigInt(MAX_EXECUTABLE_BYTES) ||
      (process.platform !== 'win32' && (linkStats.mode & 0o111n) === 0n)
    ) {
      fail('MANAGED_EXECUTABLE_AUTHORITY_DRIFT', 'Executable filesystem identity is unsafe')
    }
    descriptor = fs.openSync(canonicalPath, 'r')
    const stats = fs.fstatSync(descriptor, { bigint: true })
    if (
      !stats.isFile() ||
      stats.dev !== linkStats.dev ||
      stats.ino !== linkStats.ino ||
      stats.size !== linkStats.size ||
      stats.mtimeNs !== linkStats.mtimeNs
    ) {
      fail('MANAGED_EXECUTABLE_AUTHORITY_DRIFT', 'Executable changed while being opened')
    }
    const bytes = fs.readFileSync(descriptor)
    const after = fs.fstatSync(descriptor, { bigint: true })
    if (
      after.dev !== stats.dev ||
      after.ino !== stats.ino ||
      after.size !== stats.size ||
      after.mtimeNs !== stats.mtimeNs ||
      BigInt(bytes.length) !== stats.size
    ) {
      bytes.fill(0)
      fail('MANAGED_EXECUTABLE_AUTHORITY_DRIFT', 'Executable changed while being hashed')
    }
    const digest = sha256(bytes)
    bytes.fill(0)
    return Object.freeze({
      canonicalPath,
      fileIdentity: Object.freeze({
        platform: process.platform,
        device: stats.dev.toString(),
        inode: stats.ino.toString(),
        size: Number(stats.size),
        mtimeNs: stats.mtimeNs.toString()
      }),
      sha256: digest
    })
  } catch (error) {
    if (error instanceof ManagedAgentEnvironmentError) throw error
    fail('MANAGED_EXECUTABLE_AUTHORITY_DRIFT', 'Executable identity cannot be verified')
  } finally {
    if (descriptor !== undefined) {
      try {
        fs.closeSync(descriptor)
      } catch {
        // The identity check has already completed or failed closed.
      }
    }
  }
}

function sameFileIdentity(left, right) {
  return AUTHORITY_FILE_IDENTITY_KEYS.every((key) => left[key] === right[key])
}

export function issueVerifiedManagedExecutableAuthority(input, binding, options = {}) {
  assertExactKeys(
    input,
    AUTHORITY_INPUT_KEYS,
    'MANAGED_EXECUTABLE_AUTHORITY_INVALID'
  )
  if (
    !isPlainObject(options) ||
    Object.keys(options).some((key) => key !== 'now')
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_INVALID', 'Authority options are invalid')
  }
  if (
    typeof input.cliId !== 'string' ||
    (options.now !== undefined && typeof options.now !== 'function')
  ) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'CLI authority input is invalid')
  }
  const now = options.now ?? Date.now
  const issuedAt = now()
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_INVALID', 'Authority clock is invalid')
  }
  const lock = validateAgentCliCompatibilityLock(input.compatibilityLock)
  if (!Object.hasOwn(lock.clis, input.cliId)) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'CLI authority input is invalid')
  }
  const entry = lock.clis[input.cliId]
  const compatibility = validateCompatibilityResult(
    input.compatibilityResult,
    input.cliId,
    entry
  )
  if (compatibility.status !== 'verified') {
    fail('MANAGED_EXECUTABLE_AUTHORITY_INVALID', 'Only verified compatibility can issue authority')
  }
  const validatedBinding = validateAuthorityBinding(binding, issuedAt)
  const inspected = inspectExecutable(compatibility.executablePath)
  if (inspected.sha256 !== compatibility.distribution.artifactDigest) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_DRIFT', 'Executable digest differs from distribution')
  }
  const authority = immutableClone({
    cliId: input.cliId,
    canonicalPath: inspected.canonicalPath,
    fileIdentity: inspected.fileIdentity,
    sha256: inspected.sha256,
    distribution: compatibility.distribution,
    exactVersion: compatibility.exactVersion,
    versionOutputDigest: sha256(
      Buffer.from(selectedOutput(compatibility.version, entry.probes.version))
    ),
    healthOutputDigest: sha256(
      Buffer.from(selectedOutput(compatibility.health, entry.probes.health))
    ),
    runtimeManifestDigest: validatedBinding.runtimeManifestDigest,
    sourceLockDigest: validatedBinding.sourceLockDigest,
    toolReceiptDigest: validatedBinding.toolReceiptDigest,
    installationId: validatedBinding.installationId,
    generation: validatedBinding.generation,
    expiresAt: validatedBinding.expiresAt
  })
  const authorityDigest = sha256(Buffer.from(canonicalJson(authority)))
  const receipt = Object.freeze({
    schemaVersion: 1,
    status: 'verified',
    cliId: input.cliId,
    authorityDigest
  })
  AUTHORITY_RECEIPTS.set(receipt, { authority, status: 'issued' })
  return receipt
}

export function consumeVerifiedManagedExecutableAuthorityReceipt(
  receipt,
  expectedBinding,
  options = {}
) {
  if (
    !isPlainObject(options) ||
    Object.keys(options).some((key) => key !== 'now')
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_INVALID', 'Authority options are invalid')
  }
  if (options.now !== undefined && typeof options.now !== 'function') {
    fail('MANAGED_EXECUTABLE_AUTHORITY_INVALID', 'Authority clock is invalid')
  }
  const state = AUTHORITY_RECEIPTS.get(receipt)
  if (!state || state.status !== 'issued') {
    fail('MANAGED_EXECUTABLE_AUTHORITY_REPLAY', 'Executable authority receipt is not usable')
  }
  const managedExpectedBinding =
    isPlainObject(expectedBinding) &&
    Object.hasOwn(expectedBinding, 'toolReceiptDigest') &&
    Object.hasOwn(expectedBinding, 'installationId')
  assertExactKeys(
    expectedBinding,
    managedExpectedBinding
      ? ['runtimeManifestDigest', 'sourceLockDigest', 'generation', 'toolReceiptDigest', 'installationId']
      : ['runtimeManifestDigest', 'sourceLockDigest', 'generation'],
    'MANAGED_EXECUTABLE_AUTHORITY_INVALID'
  )
  const authority = state.authority
  if (
    authority.runtimeManifestDigest !== expectedBinding.runtimeManifestDigest ||
    authority.sourceLockDigest !== expectedBinding.sourceLockDigest ||
    authority.generation !== expectedBinding.generation ||
    authority.toolReceiptDigest !== (managedExpectedBinding ? expectedBinding.toolReceiptDigest : null) ||
    authority.installationId !== (managedExpectedBinding ? expectedBinding.installationId : null)
  ) {
    fail(
      'MANAGED_EXECUTABLE_AUTHORITY_BINDING_MISMATCH',
      'Executable authority binding differs from the Sidecar channel'
    )
  }
  const currentTime = (options.now ?? Date.now)()
  if (!Number.isSafeInteger(currentTime) || authority.expiresAt <= currentTime) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_EXPIRED', 'Executable authority has expired')
  }
  const inspected = inspectExecutable(authority.canonicalPath)
  if (
    inspected.sha256 !== authority.sha256 ||
    !sameFileIdentity(inspected.fileIdentity, authority.fileIdentity)
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_DRIFT', 'Executable changed after authority issuance')
  }
  state.status = 'consumed'
  return authority
}

function validateAuthentication(value) {
  assertExactKeys(value, AUTHENTICATION_KEYS)
  if (!['authenticated', 'external_prerequisite', 'unknown'].includes(value.status)) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'Authentication status is invalid')
  }
  if (value.status === 'authenticated') {
    if (!SHA256_PATTERN.test(value.evidenceDigest)) {
      fail('MANAGED_AGENT_INPUT_INVALID', 'Authentication evidence is invalid')
    }
  } else if (value.evidenceDigest !== null) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'Unverified authentication cannot carry evidence')
  }
  return value
}

function validateExecutionPolicy(value) {
  assertExactKeys(value, EXECUTION_POLICY_KEYS, 'MANAGED_AGENT_POLICY_INVALID')
  assertExactKeys(
    value.permissionPolicy,
    PERMISSION_POLICY_KEYS,
    'MANAGED_AGENT_POLICY_INVALID'
  )
  const permissions = value.permissionPolicy
  if (
    value.executionMode !== 'managed' ||
    value.workspaceStrategy !== 'git_worktree' ||
    permissions.claudeDangerouslySkipPermissions !== false ||
    permissions.codexBypassApprovalsAndSandbox !== false ||
    permissions.acpApproveAll !== false ||
    permissions.nonInteractive !== 'deny' ||
    permissions.boardChat !== false ||
    permissions.hand !== false
  ) {
    fail('MANAGED_AGENT_POLICY_INVALID', 'Managed agent execution policy is unsafe')
  }
  return value
}

function validateIntegrationEvidence(value) {
  assertExactKeys(value, EVIDENCE_KEYS)
  if (EVIDENCE_KEYS.some((key) => typeof value[key] !== 'boolean')) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'Integration evidence is invalid')
  }
  return value
}

function result(cliId, status, capabilityStatus, reason, policy) {
  return immutableClone({
    schemaVersion: 1,
    cliId,
    status,
    capabilityStatus,
    reason,
    executionMode: policy.executionMode,
    workspaceStrategy: policy.workspaceStrategy,
    permissionPolicy: policy.permissionPolicy
  })
}

export function evaluateManagedAgentEnvironment(input) {
  assertExactKeys(input, INPUT_KEYS)
  const lock = validateAgentCliCompatibilityLock(input.compatibilityLock)
  if (typeof input.cliId !== 'string' || !Object.hasOwn(lock.clis, input.cliId)) {
    fail('MANAGED_AGENT_INPUT_INVALID', 'CLI ID is invalid')
  }
  const entry = lock.clis[input.cliId]
  const policy = validateExecutionPolicy(input.executionPolicy)
  const compatibility = validateCompatibilityResult(
    input.compatibilityResult,
    input.cliId,
    entry
  )
  const authentication = validateAuthentication(input.authentication)
  const evidence = validateIntegrationEvidence(input.integrationEvidence)

  if (compatibility.status === 'unsupported') {
    return result(input.cliId, 'unsupported', 'unsupported', compatibility.reason, policy)
  }
  if (compatibility.status === 'external_prerequisite') {
    return result(
      input.cliId,
      'external_prerequisite',
      'unknown',
      compatibility.reason,
      policy
    )
  }
  if (authentication.status !== 'authenticated') {
    return result(
      input.cliId,
      'external_prerequisite',
      'unknown',
      'authentication_missing',
      policy
    )
  }
  if (EVIDENCE_KEYS.some((key) => evidence[key] !== true)) {
    return result(
      input.cliId,
      'partial',
      'partial',
      'integration_evidence_incomplete',
      policy
    )
  }
  return result(input.cliId, 'verified', 'verified', null, policy)
}
