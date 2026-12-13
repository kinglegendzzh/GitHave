#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const RUNTIME_KEYS = Object.freeze([
  'artifactDigest',
  'runtimeInputLockDigest',
  'runtimeManifestDigest',
  'schemaVersion',
  'sourceCommit',
  'sourceTree',
  'version'
])
const DESCRIPTOR_KEYS = Object.freeze([
  'artifactDigest',
  'descriptorDigest',
  'descriptorPath',
  'evidenceClass',
  'fileIdentity',
  'support'
])

export class UpgradeReleaseVerificationError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'UpgradeReleaseVerificationError'
    this.code = code
  }
}

function fail(code, message) {
  throw new UpgradeReleaseVerificationError(code, message)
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

function validateRuntime(runtime, role) {
  exactKeys(runtime, RUNTIME_KEYS, 'UPGRADE_RELEASE_RUNTIME_REJECTED', `${role} runtime`)
  if (
    typeof runtime.version !== 'string' ||
    runtime.version.length === 0 ||
    !Number.isSafeInteger(runtime.schemaVersion) ||
    runtime.schemaVersion < 1 ||
    !/^[a-f0-9]{40}$/u.test(runtime.sourceCommit) ||
    !/^[a-f0-9]{40}$/u.test(runtime.sourceTree) ||
    !/^[a-f0-9]{64}$/u.test(runtime.artifactDigest) ||
    !/^[a-f0-9]{64}$/u.test(runtime.runtimeInputLockDigest) ||
    !/^[a-f0-9]{64}$/u.test(runtime.runtimeManifestDigest)
  ) {
    fail('UPGRADE_RELEASE_RUNTIME_REJECTED', `${role} runtime identity is invalid`)
  }
  return runtime
}

function validateRuntimePair(runtimePair, mode) {
  if (runtimePair?.status === 'unsupported') {
    const reason = runtimePair?.reason
    fail(
      'UPGRADE_RELEASE_RUNTIME_UNSUPPORTED',
      typeof reason === 'string' ? reason : 'Upgrade runtime pair is unsupported'
    )
  }
  const expectedEvidence = mode === 'release' ? 'release_pair' : 'development_fixture'
  if (runtimePair?.evidenceClass !== expectedEvidence) {
    fail('UPGRADE_RELEASE_EVIDENCE_REJECTED', 'Upgrade runtime evidence class is invalid')
  }
  const expectedKeys =
    mode === 'development'
      ? ['evidenceClass', 'fixtureId', 'newRuntime', 'oldRuntime', 'status']
      : ['evidenceClass', 'newRuntime', 'oldRuntime', 'status']
  exactKeys(runtimePair, expectedKeys, 'UPGRADE_RELEASE_RUNTIME_REJECTED', 'Upgrade runtime pair')
  if (
    runtimePair.status !== 'verified' ||
    runtimePair.evidenceClass !== expectedEvidence ||
    (mode === 'development' &&
      (typeof runtimePair.fixtureId !== 'string' || runtimePair.fixtureId.length === 0))
  ) {
    fail('UPGRADE_RELEASE_EVIDENCE_REJECTED', 'Upgrade runtime evidence class is invalid')
  }
  const oldRuntime = validateRuntime(runtimePair.oldRuntime, 'Old')
  const newRuntime = validateRuntime(runtimePair.newRuntime, 'New')
  if (
    oldRuntime.version === newRuntime.version ||
    oldRuntime.artifactDigest === newRuntime.artifactDigest ||
    oldRuntime.runtimeManifestDigest === newRuntime.runtimeManifestDigest
  ) {
    fail('UPGRADE_RELEASE_RUNTIME_REJECTED', 'Old and new runtime identities must differ')
  }
  return { newRuntime, oldRuntime }
}

function validateArtifactDescriptor(descriptor, mode) {
  exactKeys(
    descriptor,
    DESCRIPTOR_KEYS,
    'UPGRADE_RELEASE_DESCRIPTOR_REJECTED',
    'Artifact descriptor'
  )
  if (
    typeof descriptor.artifactDigest !== 'string' ||
    typeof descriptor.descriptorDigest !== 'string' ||
    typeof descriptor.descriptorPath !== 'string' ||
    !isPlainObject(descriptor.fileIdentity) ||
    !isPlainObject(descriptor.support)
  ) {
    fail('UPGRADE_RELEASE_DESCRIPTOR_REJECTED', 'Artifact descriptor identity is invalid')
  }
  if (
    mode === 'release' &&
    (descriptor.evidenceClass !== 'actual_packaging' ||
      descriptor.support.state !== 'Supported' ||
      descriptor.support.reason !== null)
  ) {
    fail('UPGRADE_RELEASE_DESCRIPTOR_REJECTED', 'Release artifact is not supported packaging')
  }
  if (
    mode === 'development' &&
    (descriptor.evidenceClass !== 'development_packaging' ||
      descriptor.support.state !== 'DevelopmentOnly')
  ) {
    fail('UPGRADE_RELEASE_DESCRIPTOR_REJECTED', 'Development artifact is not marked development')
  }
  return descriptor
}

function validateDependencies(dependencies) {
  exactKeys(
    dependencies,
    ['runIntegration'],
    'UPGRADE_RELEASE_DEPENDENCY_REJECTED',
    'Upgrade verification dependencies'
  )
  if (
    typeof dependencies.runIntegration !== 'function' ||
    dependencies.runIntegration.length !== 1
  ) {
    fail('UPGRADE_RELEASE_DEPENDENCY_REJECTED', 'Integration runner is invalid')
  }
}

function validateMode(mode) {
  if (!['development', 'release'].includes(mode)) {
    fail('UPGRADE_RELEASE_MODE_REJECTED', 'Upgrade verification mode is invalid')
  }
}

export function createUpgradeTestInvocation({ repositoryRoot } = {}) {
  if (typeof repositoryRoot !== 'string' || repositoryRoot.length === 0) {
    fail('UPGRADE_RELEASE_ARGUMENT_REJECTED', 'Explicit repository root is required')
  }
  return {
    argv: [
      '--test',
      '--test-reporter=spec',
      path.join(
        path.resolve(repositoryRoot),
        'tests/paperclip/integration/upgradeRecovery.test.mjs'
      )
    ],
    executable: process.execPath,
    shell: false
  }
}

export function verifyUpgradeEvidence(options, dependencies) {
  exactKeys(
    options,
    ['artifactDescriptor', 'mode', 'runtimePair'],
    'UPGRADE_RELEASE_ARGUMENT_REJECTED',
    'Upgrade verification options'
  )
  validateMode(options.mode)
  validateDependencies(dependencies)
  const pair = validateRuntimePair(options.runtimePair, options.mode)
  const descriptor = validateArtifactDescriptor(options.artifactDescriptor, options.mode)
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const invocation = createUpgradeTestInvocation({ repositoryRoot })
  const receipt = dependencies.runIntegration({
    artifactDescriptor: descriptor,
    invocation,
    mode: options.mode,
    newRuntime: pair.newRuntime,
    oldRuntime: pair.oldRuntime
  })
  const expectedEvidence = options.mode === 'release' ? 'release_pair' : 'development_fixture'
  if (
    !isPlainObject(receipt) ||
    !Number.isSafeInteger(receipt.collected) ||
    receipt.collected < 1 ||
    receipt.skipped !== 0 ||
    receipt.status !== 'Verified' ||
    receipt.evidenceClass !== expectedEvidence ||
    receipt.descriptorDigest !== descriptor.descriptorDigest ||
    canonicalJson(receipt.fileIdentity) !== canonicalJson(descriptor.fileIdentity)
  ) {
    fail('UPGRADE_RELEASE_EVIDENCE_REJECTED', 'Upgrade integration evidence is incomplete')
  }
  return Object.freeze({
    collected: receipt.collected,
    descriptorDigest: descriptor.descriptorDigest,
    evidenceClass: expectedEvidence,
    fileIdentity: Object.freeze(structuredClone(descriptor.fileIdentity)),
    releaseEligible: options.mode === 'release',
    skipped: 0,
    status: 'Verified'
  })
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.length !== 1 || typeof argv[0] !== 'string') {
    fail('UPGRADE_RELEASE_MODE_REJECTED', 'Exactly one mode argument is required')
  }
  const prefix = '--mode='
  if (!argv[0].startsWith(prefix)) {
    fail('UPGRADE_RELEASE_MODE_REJECTED', 'Mode argument is invalid')
  }
  const mode = argv[0].slice(prefix.length)
  validateMode(mode)
  return { mode }
}

function parseTestCount(output, label) {
  const match = output.match(new RegExp(`(?:ℹ|#)\\s+${label}\\s+(\\d+)`, 'u'))
  if (match === null) fail('UPGRADE_RELEASE_EVIDENCE_REJECTED', `Missing ${label} summary`)
  return Number.parseInt(match[1], 10)
}

function runDevelopment(repositoryRoot) {
  const invocation = createUpgradeTestInvocation({ repositoryRoot })
  const child = spawnSync(invocation.executable, invocation.argv, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: invocation.shell
  })
  const output = `${child.stdout ?? ''}\n${child.stderr ?? ''}`
  if (child.status !== 0 || child.signal !== null) {
    fail('UPGRADE_RELEASE_INTEGRATION_FAILED', 'Development upgrade integration failed')
  }
  const collected = parseTestCount(output, 'tests')
  const skipped = parseTestCount(output, 'skipped')
  if (collected < 1 || skipped !== 0) {
    fail('UPGRADE_RELEASE_EVIDENCE_REJECTED', 'Development upgrade evidence is incomplete')
  }
  return Object.freeze({
    collected,
    evidenceClass: 'development_fixture',
    releaseEligible: false,
    skipped,
    status: 'Verified'
  })
}

function rejectUnsupportedRelease(repositoryRoot) {
  const lockPath = path.join(repositoryRoot, 'config/paperclip-upgrade-runtimes.lock.json')
  const stat = fs.lstatSync(lockPath)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    fail('UPGRADE_RELEASE_RUNTIME_REJECTED', 'Upgrade runtime lock is not a regular file')
  }
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  const unsupported = lock.entries?.some(
    (entry) =>
      entry?.status === 'unsupported' &&
      entry?.reason === 'first_paperclip_release_no_prior_artifact'
  )
  if (unsupported) {
    fail('UPGRADE_RELEASE_RUNTIME_UNSUPPORTED', 'first_paperclip_release_no_prior_artifact')
  }
  fail('UPGRADE_RELEASE_DESCRIPTOR_REJECTED', 'Explicit release artifact descriptor is required')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { mode } = parseArguments(process.argv.slice(2))
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    const result =
      mode === 'development'
        ? runDevelopment(repositoryRoot)
        : rejectUnsupportedRelease(repositoryRoot)
    process.stdout.write(`${JSON.stringify(result)}\n`)
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'UPGRADE_RELEASE_FAILED', status: 'Fail' })}\n`
    )
    process.exitCode = 1
  }
}
