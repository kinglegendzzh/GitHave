#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  createTrustedDesktopDriver,
  createTrustedDesktopDriverFromVerifiedArtifact
} from './trusted-desktop-driver.mjs'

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
const DRIVER_METHODS = Object.freeze([
  'assertClean',
  'cleanup',
  'closeTab',
  'closeWindow',
  'exerciseFile',
  'exerciseReview',
  'exerciseTerminal',
  'install',
  'launch'
])

export class PackagedHostResourcesError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PackagedHostResourcesError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PackagedHostResourcesError(code, message)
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

function validateArtifactDescriptor(descriptor, mode, { requireArtifactPath = true } = {}) {
  exactKeys(
    descriptor,
    DESCRIPTOR_KEYS,
    'PACKAGED_HOST_DESCRIPTOR_REJECTED',
    'Packaged artifact descriptor'
  )
  if (
    descriptor.evidenceClass !== 'actual_packaging' ||
    typeof descriptor.artifactPath !== 'string' ||
    !path.isAbsolute(descriptor.artifactPath) ||
    typeof descriptor.descriptorPath !== 'string' ||
    !path.isAbsolute(descriptor.descriptorPath) ||
    typeof descriptor.artifactDigest !== 'string' ||
    typeof descriptor.descriptorDigest !== 'string' ||
    !isPlainObject(descriptor.fileIdentity) ||
    !isPlainObject(descriptor.support)
  ) {
    fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Packaged artifact descriptor is invalid')
  }
  if (
    (mode === 'release' &&
      (descriptor.support.state !== 'Supported' || descriptor.support.reason !== null)) ||
    (mode === 'development' &&
      !['DevelopmentOnly', 'Supported', 'Unsupported', 'Unknown'].includes(
        descriptor.support.state
      )) ||
    (mode === 'local' &&
      (descriptor.platform !== 'darwin' ||
        descriptor.arch !== 'arm64' ||
        descriptor.support.state !== 'LocalOnly' ||
        descriptor.support.reason !== 'adhoc_local_distribution'))
  ) {
    fail('PACKAGED_HOST_UNSUPPORTED', 'Packaged artifact is not supported for this mode')
  }
  const descriptorStat = requireRegularFile(
    descriptor.descriptorPath,
    'PACKAGED_HOST_DESCRIPTOR_REJECTED',
    'Artifact descriptor'
  )
  if (descriptorStat.size < 2) {
    fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Artifact descriptor is empty')
  }
  let persisted
  try {
    persisted = JSON.parse(fs.readFileSync(descriptor.descriptorPath, 'utf8'))
  } catch {
    fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Artifact descriptor bytes are invalid')
  }
  if (canonicalJson(persisted) !== canonicalJson(descriptor)) {
    fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Artifact descriptor bytes drifted')
  }
  if (requireArtifactPath) {
    const artifactStat = requireRegularFile(
      descriptor.artifactPath,
      'PACKAGED_HOST_DESCRIPTOR_REJECTED',
      'Packaged artifact'
    )
    if (
      sha256(fs.readFileSync(descriptor.artifactPath)) !== descriptor.artifactDigest ||
      canonicalJson(identityFromStat(artifactStat)) !== canonicalJson(descriptor.fileIdentity)
    ) {
      fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Packaged artifact bytes or identity drifted')
    }
  }
  return descriptor
}

function validateDriver(driver) {
  exactKeys(driver, DRIVER_METHODS, 'PACKAGED_HOST_RUNNER_UNAVAILABLE', 'Packaged host driver')
  if (DRIVER_METHODS.some((method) => typeof driver[method] !== 'function')) {
    fail('PACKAGED_HOST_RUNNER_UNAVAILABLE', 'Packaged host driver is incomplete')
  }
  return driver
}

function requireVerified(receipt, code, label) {
  if (!isPlainObject(receipt) || receipt.status !== 'Verified') {
    fail(code, `${label} did not verify`)
  }
  return receipt
}

function requireTerminal(receipt, activationKey) {
  requireVerified(receipt, 'PACKAGED_HOST_TERMINAL_REJECTED', 'Packaged terminal')
  if (
    receipt.activationKey !== activationKey ||
    receipt.trusted !== true ||
    receipt.sameEventTurn !== true ||
    receipt.userActivation !== true ||
    receipt.outputObserved !== true ||
    receipt.resizeObserved !== true ||
    receipt.closeObserved !== true
  ) {
    fail('PACKAGED_HOST_TERMINAL_REJECTED', 'Packaged terminal evidence is incomplete')
  }
}

function requireFile(receipt) {
  requireVerified(receipt, 'PACKAGED_HOST_FILE_REJECTED', 'Packaged file resource')
  if (
    typeof receipt.fileId !== 'string' ||
    receipt.fileId.length === 0 ||
    !Number.isSafeInteger(receipt.listCount) ||
    receipt.listCount < 1 ||
    !/^[a-f0-9]{64}$/u.test(receipt.chunkDigest)
  ) {
    fail('PACKAGED_HOST_FILE_REJECTED', 'Packaged file evidence is incomplete')
  }
}

function requireReview(receipt) {
  requireVerified(receipt, 'PACKAGED_HOST_REVIEW_REJECTED', 'Packaged review resource')
  const managedVerified =
    receipt.consistency === 'managed_snapshot' &&
    receipt.policyRequirementCount === 1 &&
    receipt.evidenceCount === 1 &&
    receipt.evidenceState === 'bound' &&
    receipt.evidenceVerdict === 'passed' &&
    receipt.reviewState === 'verified_snapshot' &&
    receipt.verificationStatus === 'verified_snapshot'
  const honestLive =
    receipt.consistency === 'live_unstable' &&
    receipt.policyRequirementCount === 1 &&
    receipt.evidenceCount === 0 &&
    receipt.evidenceState === 'missing' &&
    receipt.evidenceVerdict === 'unknown' &&
    receipt.reviewState === 'live_unstable' &&
    receipt.verificationStatus === 'unverified'
  if (!managedVerified && !honestLive) {
    fail('PACKAGED_HOST_REVIEW_REJECTED', 'Packaged review evidence is incomplete')
  }
  return Object.freeze({
    reviewState: honestLive ? 'live_unstable' : 'verified_snapshot',
    stableReview: honestLive ? 'unsupported' : 'verified'
  })
}

function requireClean(receipt) {
  requireVerified(receipt, 'PACKAGED_HOST_CLEANUP_REJECTED', 'Packaged cleanup')
  if (receipt.sessionCount !== 0 || receipt.childCount !== 0) {
    fail('PACKAGED_HOST_CLEANUP_REJECTED', 'Packaged resources leaked after close')
  }
}

function runPackagedHostResources(options, suppliedDriver, descriptor) {
  if (!['development', 'local', 'release'].includes(options.mode)) {
    fail('PACKAGED_HOST_ARGUMENT_REJECTED', 'Packaged host mode is invalid')
  }
  const driver = validateDriver(suppliedDriver)
  let installation
  let session
  let reviewEvidence
  try {
    installation = requireVerified(
      driver.install({ artifactDescriptor: descriptor }),
      'PACKAGED_HOST_INSTALL_REJECTED',
      'Packaged installation'
    )
    if (
      typeof installation.installationId !== 'string' ||
      installation.installationId.length === 0
    ) {
      fail('PACKAGED_HOST_INSTALL_REJECTED', 'Packaged installation identity is invalid')
    }
    session = requireVerified(
      driver.launch({
        descriptorDigest: descriptor.descriptorDigest,
        installationId: installation.installationId
      }),
      'PACKAGED_HOST_LAUNCH_REJECTED',
      'Packaged launch'
    )
    if (typeof session.sessionId !== 'string' || session.sessionId.length === 0) {
      fail('PACKAGED_HOST_LAUNCH_REJECTED', 'Packaged session identity is invalid')
    }
    for (const activationKey of ['Enter', 'Space']) {
      requireTerminal(
        driver.exerciseTerminal({
          activationKey,
          controlId: 'paperclip-terminal-open',
          sessionId: session.sessionId
        }),
        activationKey
      )
    }
    requireFile(
      driver.exerciseFile({
        companyId: 'company-packaged-e2e',
        fileId: 'file-packaged-e2e',
        sessionId: session.sessionId
      })
    )
    reviewEvidence = requireReview(
      driver.exerciseReview({
        reviewId: 'review-packaged-e2e',
        sessionId: session.sessionId
      })
    )
    requireVerified(
      driver.closeTab({ sessionId: session.sessionId }),
      'PACKAGED_HOST_CLEANUP_REJECTED',
      'Packaged tab close'
    )
    requireVerified(
      driver.closeWindow({ sessionId: session.sessionId }),
      'PACKAGED_HOST_CLEANUP_REJECTED',
      'Packaged window close'
    )
    requireClean(
      driver.assertClean({
        installationId: installation.installationId,
        sessionId: session.sessionId
      })
    )
  } finally {
    if (installation !== undefined) {
      requireVerified(
        driver.cleanup({
          installationId: installation.installationId,
          sessionId: session?.sessionId ?? null
        }),
        'PACKAGED_HOST_CLEANUP_REJECTED',
        'Packaged cleanup'
      )
    }
  }
  return Object.freeze({
    collected: 5,
    descriptorDigest: descriptor.descriptorDigest,
    evidenceClass:
      options.mode === 'release'
        ? 'packaged_actual'
        : options.mode === 'local'
          ? 'local_packaged_actual'
          : 'development_driver',
    fileIdentity: Object.freeze(structuredClone(descriptor.fileIdentity)),
    releaseEligible: options.mode === 'release',
    reviewState: reviewEvidence.reviewState,
    skipped: 0,
    stableReview: reviewEvidence.stableReview,
    status: 'Verified'
  })
}

export function verifyPackagedHostResources(options, suppliedDriver) {
  exactKeys(
    options,
    ['artifactDescriptor', 'mode'],
    'PACKAGED_HOST_ARGUMENT_REJECTED',
    'Packaged host options'
  )
  const descriptor = validateArtifactDescriptor(options.artifactDescriptor, options.mode)
  return runPackagedHostResources(options, suppliedDriver, descriptor)
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.length !== 1 || typeof argv[0] !== 'string') {
    fail('PACKAGED_HOST_ARGUMENT_REJECTED', 'One explicit artifact descriptor is required')
  }
  const prefix = '--artifact-descriptor='
  if (!argv[0].startsWith(prefix) || argv[0].slice(prefix.length).length === 0) {
    fail('PACKAGED_HOST_ARGUMENT_REJECTED', 'Artifact descriptor argument is invalid')
  }
  return { artifactDescriptorPath: argv[0].slice(prefix.length) }
}

export function verifyActualPackagedHostResources(options) {
  exactKeys(
    options,
    ['artifactDescriptorPath'],
    'PACKAGED_HOST_ARGUMENT_REJECTED',
    'Actual packaged host options'
  )
  if (
    typeof options.artifactDescriptorPath !== 'string' ||
    !path.isAbsolute(options.artifactDescriptorPath)
  ) {
    fail('PACKAGED_HOST_ARGUMENT_REJECTED', 'Artifact descriptor path must be absolute')
  }
  const descriptorStat = requireRegularFile(
    options.artifactDescriptorPath,
    'PACKAGED_HOST_DESCRIPTOR_REJECTED',
    'Artifact descriptor'
  )
  if (descriptorStat.size < 2) {
    fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Artifact descriptor is empty')
  }
  let artifactDescriptor
  try {
    artifactDescriptor = JSON.parse(fs.readFileSync(options.artifactDescriptorPath, 'utf8'))
  } catch {
    fail('PACKAGED_HOST_DESCRIPTOR_REJECTED', 'Artifact descriptor bytes are invalid')
  }
  const repositoryRoot = path.resolve(import.meta.dirname, '../..')
  const driver = createTrustedDesktopDriver({ artifactDescriptor, repositoryRoot })
  const mode = artifactDescriptor.support?.state === 'LocalOnly' ? 'local' : 'development'
  const receipt = verifyPackagedHostResources({ artifactDescriptor, mode }, driver)
  return Object.freeze({
    ...receipt,
    evidenceClass: mode === 'local' ? 'local_packaged_actual' : 'packaged_actual',
    releaseEligible: false
  })
}

export function verifyActualPackagedHostResourcesWithArtifact(options) {
  exactKeys(
    options,
    ['artifactDescriptor', 'mode', 'repositoryRoot', 'verifiedArtifact'],
    'PACKAGED_HOST_ARGUMENT_REJECTED',
    'Verified packaged host options'
  )
  if (
    !['development', 'local', 'release'].includes(options.mode) ||
    typeof options.repositoryRoot !== 'string' ||
    !path.isAbsolute(options.repositoryRoot)
  ) {
    fail('PACKAGED_HOST_ARGUMENT_REJECTED', 'Verified packaged host options are invalid')
  }
  const descriptor = validateArtifactDescriptor(options.artifactDescriptor, options.mode, {
    requireArtifactPath: false
  })
  const driver = createTrustedDesktopDriverFromVerifiedArtifact({
    artifactDescriptor: descriptor,
    repositoryRoot: options.repositoryRoot,
    verifiedArtifact: options.verifiedArtifact
  })
  const receipt = runPackagedHostResources(options, driver, descriptor)
  return Object.freeze({
    ...receipt,
    evidenceClass: 'packaged_actual',
    releaseEligible: options.mode === 'release'
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const receipt = verifyActualPackagedHostResources(parseArguments(process.argv.slice(2)))
    process.stdout.write(`${JSON.stringify(receipt)}\n`)
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        code: error?.code ?? 'PACKAGED_HOST_FAILED',
        message: typeof error?.message === 'string' ? error.message : 'Packaged host failed',
        status: 'Fail'
      })}\n`
    )
    process.exitCode = 1
  }
}
