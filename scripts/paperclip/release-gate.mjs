#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DESCRIPTOR_KEYS = Object.freeze([
  'adapterId',
  'arch',
  'artifactDigest',
  'artifactName',
  'artifactPath',
  'artifactType',
  'builderToolchainDigest',
  'descriptorDigest',
  'descriptorPath',
  'evidenceClass',
  'fileIdentity',
  'platform',
  'runtimeManifestDigest',
  'support'
])
const DEPENDENCY_KEYS = Object.freeze([
  'verifyCliLocks',
  'verifyInstaller',
  'verifyLifecycle',
  'verifyPackagedHostResources',
  'verifyProcessRecovery',
  'verifyRuntimeClosure',
  'verifySnapshotCapability',
  'verifyUpgrade'
])

export class PaperclipReleaseGateError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipReleaseGateError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipReleaseGateError(code, message)
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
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
  if (!isPlainObject(value)) fail(code, `${label} is invalid`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} is not closed`)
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

function requireRegularFile(filePath, code, label) {
  let stat
  try {
    stat = fs.lstatSync(filePath)
  } catch {
    fail(code, `${label} is missing`)
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    fail(code, `${label} identity is invalid`)
  }
  return stat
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

function loadDescriptor(descriptorPath) {
  if (typeof descriptorPath !== 'string' || !path.isAbsolute(descriptorPath)) {
    fail('PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED', 'Explicit descriptor path is required')
  }
  requireRegularFile(descriptorPath, 'PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED', 'Artifact descriptor')
  let descriptor
  try {
    descriptor = JSON.parse(fs.readFileSync(descriptorPath, 'utf8'))
  } catch {
    fail('PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED', 'Artifact descriptor bytes are invalid')
  }
  exactKeys(
    descriptor,
    DESCRIPTOR_KEYS,
    'PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED',
    'Artifact descriptor'
  )
  if (
    descriptor.descriptorPath !== descriptorPath ||
    descriptor.evidenceClass !== 'actual_packaging' ||
    descriptor.support?.state !== 'Supported' ||
    descriptor.support?.reason !== null ||
    !path.isAbsolute(descriptor.artifactPath) ||
    !isPlainObject(descriptor.fileIdentity)
  ) {
    fail('PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED', 'Artifact descriptor is not release eligible')
  }
  const unsigned = { ...descriptor }
  delete unsigned.descriptorDigest
  if (sha256(canonicalJson(unsigned)) !== descriptor.descriptorDigest) {
    fail('PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED', 'Artifact descriptor digest drifted')
  }
  const artifactStat = requireRegularFile(
    descriptor.artifactPath,
    'PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED',
    'Release artifact'
  )
  if (
    sha256(fs.readFileSync(descriptor.artifactPath)) !== descriptor.artifactDigest ||
    canonicalJson(identityFromStat(artifactStat)) !== canonicalJson(descriptor.fileIdentity)
  ) {
    fail('PAPERCLIP_RELEASE_DESCRIPTOR_REJECTED', 'Release artifact bytes or identity drifted')
  }
  return descriptor
}

function validateDependencies(dependencies) {
  exactKeys(
    dependencies,
    DEPENDENCY_KEYS,
    'PAPERCLIP_RELEASE_DEPENDENCY_REJECTED',
    'Release gate dependencies'
  )
  if (DEPENDENCY_KEYS.some((key) => typeof dependencies[key] !== 'function')) {
    fail('PAPERCLIP_RELEASE_DEPENDENCY_REJECTED', 'Release gate dependency is invalid')
  }
}

function requireBound(receipt, descriptor, code, label) {
  if (
    !isPlainObject(receipt) ||
    receipt.status !== 'Verified' ||
    !Number.isSafeInteger(receipt.collected) ||
    receipt.collected < 1 ||
    receipt.skipped !== 0 ||
    receipt.descriptorDigest !== descriptor.descriptorDigest ||
    canonicalJson(receipt.fileIdentity) !== canonicalJson(descriptor.fileIdentity)
  ) {
    fail(code, `${label} is incomplete or drifted`)
  }
  return receipt
}

function containsForbiddenPathKey(value) {
  if (Array.isArray(value)) return value.some(containsForbiddenPathKey)
  if (!isPlainObject(value)) return false
  return Object.entries(value).some(
    ([key, nested]) =>
      /(?:userData|workspace|artifact|runtime)Path$/u.test(key) || containsForbiddenPathKey(nested)
  )
}

function requireLifecycle(receipt, descriptor) {
  requireBound(receipt, descriptor, 'PAPERCLIP_RELEASE_LIFECYCLE_REJECTED', 'Lifecycle evidence')
  if (
    receipt.install !== true ||
    receipt.firstMigrate !== true ||
    receipt.query !== true ||
    receipt.stop !== true ||
    receipt.restart !== true ||
    typeof receipt.launchNonce !== 'string' ||
    receipt.launchNonce.length === 0 ||
    receipt.runtimeManifestDigest !== descriptor.runtimeManifestDigest ||
    typeof receipt.userDataIdentity !== 'string' ||
    receipt.userDataIdentity.length === 0 ||
    containsForbiddenPathKey(receipt)
  ) {
    fail('PAPERCLIP_RELEASE_LIFECYCLE_REJECTED', 'Lifecycle identity is incomplete')
  }
}

function requireInstaller(receipt, descriptor) {
  requireBound(receipt, descriptor, 'PAPERCLIP_RELEASE_INSTALLER_REJECTED', 'Installer evidence')
  if (receipt.signature !== 'Verified' || receipt.publisher !== 'Verified') {
    fail('PAPERCLIP_RELEASE_INSTALLER_REJECTED', 'Installer signature or publisher is unverified')
  }
}

function requireUpgrade(receipt, descriptor) {
  requireBound(receipt, descriptor, 'PAPERCLIP_RELEASE_UPGRADE_REJECTED', 'Upgrade evidence')
  if (receipt.evidenceClass !== 'release_pair') {
    fail('PAPERCLIP_RELEASE_UPGRADE_REJECTED', 'Upgrade evidence is not an actual release pair')
  }
}

function requirePackagedHost(receipt, descriptor) {
  requireBound(
    receipt,
    descriptor,
    'PAPERCLIP_RELEASE_PACKAGED_HOST_REJECTED',
    'Packaged host evidence'
  )
  if (receipt.evidenceClass !== 'packaged_actual') {
    fail('PAPERCLIP_RELEASE_PACKAGED_HOST_REJECTED', 'Packaged host evidence is not actual')
  }
}

function requireCliLocks(receipt, descriptor) {
  requireBound(receipt, descriptor, 'PAPERCLIP_RELEASE_CLI_REJECTED', 'CLI evidence')
  if (receipt.claude !== 'Verified' || receipt.codex !== 'Verified') {
    fail('PAPERCLIP_RELEASE_CLI_REJECTED', 'Managed CLI compatibility remains open')
  }
}

function requireClosure(receipt, descriptor) {
  requireBound(
    receipt,
    descriptor,
    'PAPERCLIP_RELEASE_CLOSURE_REJECTED',
    'Runtime closure evidence'
  )
  for (const field of [
    'fileHashes',
    'sbom',
    'licenses',
    'dynamicDependencies',
    'executablePluginAllowlist'
  ]) {
    if (receipt[field] !== 'Verified') {
      fail('PAPERCLIP_RELEASE_CLOSURE_REJECTED', 'Runtime closure remains open')
    }
  }
}

function requireRecovery(receipt, descriptor) {
  requireBound(
    receipt,
    descriptor,
    'PAPERCLIP_RELEASE_RECOVERY_REJECTED',
    'Process recovery evidence'
  )
  if (descriptor.platform === 'win32') {
    if (
      receipt.suspendedCreate !== true ||
      receipt.assignBeforeResume !== true ||
      receipt.nestedChildKilled !== true ||
      receipt.parentCrashTreeKilled !== true ||
      receipt.helperCrashTreeKilled !== true ||
      receipt.pidReuseRejected !== true ||
      receipt.publisher !== 'Verified' ||
      receipt.peArch !== 'x64'
    ) {
      fail('PAPERCLIP_RELEASE_RECOVERY_REJECTED', 'Windows Job recovery evidence is incomplete')
    }
    return
  }
  if (
    receipt.mainControlPipeEofRecovered !== true ||
    receipt.supervisorCrashRecovered !== true ||
    receipt.noOrphans !== true
  ) {
    fail('PAPERCLIP_RELEASE_RECOVERY_REJECTED', 'Unix process recovery evidence is incomplete')
  }
}

function requireSnapshot(receipt, descriptor) {
  requireBound(receipt, descriptor, 'PAPERCLIP_RELEASE_SNAPSHOT_REJECTED', 'Snapshot evidence')
  if (receipt.capability !== 'Supported') {
    fail('PAPERCLIP_RELEASE_SNAPSHOT_REJECTED', 'Stable snapshot capability remains open')
  }
}

export function runReleaseGate(options, dependencies) {
  exactKeys(
    options,
    ['artifactDescriptorPath'],
    'PAPERCLIP_RELEASE_ARGUMENT_REJECTED',
    'Release gate options'
  )
  validateDependencies(dependencies)
  const descriptor = loadDescriptor(options.artifactDescriptorPath)
  const input = Object.freeze({
    artifactDescriptorPath: descriptor.descriptorPath,
    descriptorDigest: descriptor.descriptorDigest,
    fileIdentity: Object.freeze(structuredClone(descriptor.fileIdentity)),
    platform: descriptor.platform,
    runtimeManifestDigest: descriptor.runtimeManifestDigest
  })
  requireInstaller(dependencies.verifyInstaller(input), descriptor)
  requireLifecycle(dependencies.verifyLifecycle(input), descriptor)
  requireUpgrade(dependencies.verifyUpgrade(input), descriptor)
  requirePackagedHost(dependencies.verifyPackagedHostResources(input), descriptor)
  requireCliLocks(dependencies.verifyCliLocks(input), descriptor)
  requireClosure(dependencies.verifyRuntimeClosure(input), descriptor)
  requireRecovery(dependencies.verifyProcessRecovery(input), descriptor)
  requireSnapshot(dependencies.verifySnapshotCapability(input), descriptor)
  return Object.freeze({
    descriptorDigest: descriptor.descriptorDigest,
    platform: descriptor.platform,
    releaseEligible: true,
    status: 'Verified'
  })
}

function validateProductionEvidenceInput(input, descriptor) {
  exactKeys(
    input,
    [
      'artifactDescriptorPath',
      'descriptorDigest',
      'fileIdentity',
      'platform',
      'runtimeManifestDigest'
    ],
    'PAPERCLIP_RELEASE_EVIDENCE_REJECTED',
    'Production release evidence input'
  )
  if (
    input.artifactDescriptorPath !== descriptor.descriptorPath ||
    input.descriptorDigest !== descriptor.descriptorDigest ||
    input.platform !== descriptor.platform ||
    input.runtimeManifestDigest !== descriptor.runtimeManifestDigest ||
    canonicalJson(input.fileIdentity) !== canonicalJson(descriptor.fileIdentity)
  ) {
    fail('PAPERCLIP_RELEASE_EVIDENCE_REJECTED', 'Production release evidence binding drifted')
  }
}

function openEvidence(descriptor, status, extras = {}) {
  return Object.freeze({
    collected: 0,
    descriptorDigest: descriptor.descriptorDigest,
    fileIdentity: Object.freeze(structuredClone(descriptor.fileIdentity)),
    skipped: 0,
    status,
    ...extras
  })
}

function oneBoundArgument(descriptor, callback) {
  return function productionEvidence(input) {
    validateProductionEvidenceInput(input, descriptor)
    return callback()
  }
}

function loadUpgradeOpenState(repositoryRoot, descriptor) {
  const lockPath = path.join(repositoryRoot, 'config/paperclip-upgrade-runtimes.lock.json')
  requireRegularFile(lockPath, 'PAPERCLIP_RELEASE_EVIDENCE_REJECTED', 'Upgrade runtime lock')
  let lock
  try {
    lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  } catch {
    fail('PAPERCLIP_RELEASE_EVIDENCE_REJECTED', 'Upgrade runtime lock is invalid')
  }
  let entry
  for (const candidate of lock.entries ?? []) {
    if (
      candidate?.target?.platform === descriptor.platform &&
      candidate?.target?.arch === descriptor.arch
    ) {
      entry = candidate
      break
    }
  }
  if (
    entry?.status !== 'unsupported' ||
    entry.reason !== 'first_paperclip_release_no_prior_artifact'
  ) {
    return Object.freeze({ reason: 'release_pair_evidence_unavailable', status: 'Unknown' })
  }
  return Object.freeze({
    reason: 'unsupported:first_paperclip_release_no_prior_artifact',
    status: 'Unsupported'
  })
}

export function createProductionReleaseGateDependencies(input) {
  exactKeys(
    input,
    ['artifactDescriptorPath', 'repositoryRoot'],
    'PAPERCLIP_RELEASE_ARGUMENT_REJECTED',
    'Production release gate input'
  )
  if (
    typeof input.repositoryRoot !== 'string' ||
    !path.isAbsolute(input.repositoryRoot) ||
    typeof input.artifactDescriptorPath !== 'string' ||
    !path.isAbsolute(input.artifactDescriptorPath)
  ) {
    fail('PAPERCLIP_RELEASE_ARGUMENT_REJECTED', 'Production release gate input is invalid')
  }
  const rootStat = fs.lstatSync(input.repositoryRoot)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    fail('PAPERCLIP_RELEASE_ARGUMENT_REJECTED', 'Repository root is invalid')
  }
  const descriptor = loadDescriptor(input.artifactDescriptorPath)
  const upgrade = loadUpgradeOpenState(input.repositoryRoot, descriptor)
  requireRegularFile(
    path.join(input.repositoryRoot, 'config/paperclip-agent-cli.lock.json'),
    'PAPERCLIP_RELEASE_EVIDENCE_REJECTED',
    'Managed CLI lock'
  )
  return Object.freeze({
    verifyCliLocks: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, 'Unknown', { claude: 'Unknown', codex: 'Unknown' })
    ),
    verifyInstaller: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, 'Unknown', { publisher: 'Unknown', signature: 'Unknown' })
    ),
    verifyLifecycle: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, 'Unknown', {
        firstMigrate: false,
        install: false,
        launchNonce: null,
        query: false,
        restart: false,
        runtimeManifestDigest: descriptor.runtimeManifestDigest,
        stop: false,
        userDataIdentity: null
      })
    ),
    verifyPackagedHostResources: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, 'Unknown', { evidenceClass: 'packaged_actual' })
    ),
    verifyProcessRecovery: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, 'Unknown', {
        mainControlPipeEofRecovered: false,
        noOrphans: false,
        supervisorCrashRecovered: false
      })
    ),
    verifyRuntimeClosure: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, 'Unknown', {
        dynamicDependencies: 'Unknown',
        executablePluginAllowlist: 'Unknown',
        fileHashes: 'Unknown',
        licenses: 'Unknown',
        sbom: 'Unknown'
      })
    ),
    verifySnapshotCapability: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, 'Unsupported', { capability: 'Unsupported' })
    ),
    verifyUpgrade: oneBoundArgument(descriptor, () =>
      openEvidence(descriptor, upgrade.status, {
        evidenceClass: 'release_pair',
        reason: upgrade.reason
      })
    )
  })
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.length !== 1 || typeof argv[0] !== 'string') {
    fail('PAPERCLIP_RELEASE_ARGUMENT_REJECTED', 'One explicit artifact descriptor is required')
  }
  const prefix = '--artifact-descriptor='
  if (!argv[0].startsWith(prefix) || argv[0].slice(prefix.length).length === 0) {
    fail('PAPERCLIP_RELEASE_ARGUMENT_REJECTED', 'Artifact descriptor argument is invalid')
  }
  return { artifactDescriptorPath: argv[0].slice(prefix.length) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArguments(process.argv.slice(2))
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    const dependencies = createProductionReleaseGateDependencies({
      artifactDescriptorPath: options.artifactDescriptorPath,
      repositoryRoot
    })
    const receipt = runReleaseGate(options, dependencies)
    process.stdout.write(`${JSON.stringify(receipt)}\n`)
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'PAPERCLIP_RELEASE_FAILED', status: 'Fail' })}\n`
    )
    process.exitCode = 1
  }
}
