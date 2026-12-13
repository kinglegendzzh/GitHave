import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { AGENT_TOOLCHAIN_CLI_IDS } from '../agentToolchains/LockedToolRegistry.js'

const LOCK_KEYS = Object.freeze(['schemaVersion', 'lockRevision', 'clis'])
const CLI_KEYS = Object.freeze([
  'cliId',
  'exactVersion',
  'distribution',
  'supportedPlatforms',
  'probes',
  'capabilities',
  'adapterVersion',
  'sessionCodecVersion',
  'testedAt',
  'evidenceDigest'
])
const CLI_KEYS_V2 = Object.freeze([
  'cliId',
  'compatibilityMode',
  'distributionPolicy',
  'supportedPlatforms',
  'probes',
  'capabilities',
  'adapterVersion',
  'sessionCodecVersion',
  'testedAt',
  'evidenceDigest'
])
const DISTRIBUTION_KEYS = Object.freeze([
  'packageName',
  'publisher',
  'registry',
  'provenance',
  'artifactDigest'
])
const DISTRIBUTION_POLICY_KEYS = Object.freeze([
  'packageName',
  'publisher',
  'registry',
  'provenancePrefix'
])
const PROBES_KEYS = Object.freeze(['version', 'health'])
const PROBE_KEYS = Object.freeze([
  'argv',
  'outputRegex',
  'outputStream',
  'timeoutMs',
  'maxOutputBytes'
])
const CAPABILITY_KEYS = Object.freeze(['capabilityId', 'evidenceDigest'])
const LOCATE_RESULT_KEYS = Object.freeze(['executablePath', 'distribution'])
const RUN_RESULT_KEYS = Object.freeze(['exitCode', 'signal', 'stdout', 'stderr'])
const OPTION_KEYS = Object.freeze(['cliId', 'platform', 'driver'])
const LEGACY_CLI_IDS = Object.freeze(['claude', 'codex'])
const CLI_IDS = AGENT_TOOLCHAIN_CLI_IDS
const CLI_ID_SET = new Set(CLI_IDS)
const VERSION_PROBE_SAMPLES = Object.freeze({
  claude: '2.1.226 (Claude Code)\n',
  codex: 'codex-cli 0.145.0\n',
  opencode: '1.17.18\n',
  pi: '0.83.0\n',
  hermes:
    'Hermes Agent v0.20.4 (2026.8.18) · upstream fc9cbc8\n' +
    'Install directory: /opt/hermes\nPython: 3.11.15\nOpenAI SDK: 2.0.0\n'
})
const SUPPORTED_PLATFORM_IDS = new Set([
  'darwin-arm64',
  'darwin-x64',
  'linux-arm64',
  'linux-x64',
  'win32-arm64',
  'win32-x64'
])
const REQUIRED_CAPABILITIES = Object.freeze([
  'cancel',
  'cost',
  'managed_run',
  'session_continuity',
  'skills',
  'tool_events',
  'verification'
])
const REQUIRED_CAPABILITY_SET = new Set(REQUIRED_CAPABILITIES)
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const VERSIONED_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const MUTABLE_PROVENANCE_PATTERN = /(?:^|[/@:._-])(?:latest|main|master|head)(?:$|[/@:._-])/i
const MAX_STRING_BYTES = 16 * 1024
const CLI_PATH_ENV = Object.freeze({
  claude: 'GITHAVE_CLAUDE_CLI_PATH',
  codex: 'GITHAVE_CODEX_CLI_PATH',
  opencode: 'GITHAVE_OPENCODE_CLI_PATH',
  pi: 'GITHAVE_PI_CLI_PATH',
  hermes: 'GITHAVE_HERMES_CLI_PATH'
})
const PRODUCTION_COMPOSITIONS = new WeakMap()
const PRODUCTION_COMPOSITION_KEYS = Object.freeze([
  'compatibilityLock',
  'runtimeManifest',
  'runtimeRoot',
  'target'
])
const APP_PRIVATE_COMPOSITION_KEYS = Object.freeze(['provision', 'release'])
const PRODUCTION_TARGET_KEYS = Object.freeze(['platform', 'arch'])
const PRODUCTION_PROVISION_KEYS = Object.freeze([
  'generation',
  'install',
  'runtimeManifestDigest',
  'sourceLockDigest'
])
const LEGACY_BUNDLED_CODEX_RELATIVE_PATH =
  'server/node_modules/@openai/codex-darwin-x64/vendor/x86_64-apple-darwin/bin/codex'
const BUNDLED_CODEX_LAYOUTS = Object.freeze({
  'darwin-arm64': Object.freeze({
    cpu: 'arm64',
    packageDirectory: 'codex-darwin-arm64',
    vendorTriple: 'aarch64-apple-darwin'
  }),
  'darwin-x64': Object.freeze({
    cpu: 'x64',
    packageDirectory: 'codex-darwin-x64',
    vendorTriple: 'x86_64-apple-darwin'
  })
})
const CLAUDE_CASKROOM_ROOT = '/opt/homebrew/Caskroom'
const AUTHORITY_LIFETIME_MS = 60_000

export class AgentCliCompatibilityError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentCliCompatibilityError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentCliCompatibilityError(code, message)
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

function exactKeys(value, expected, code = 'CLI_COMPATIBILITY_LOCK_INVALID') {
  if (!isPlainObject(value)) fail(code, 'Compatibility data must be a closed object')
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) {
    fail(code, 'Compatibility data contains a non-string field')
  }
  actual.sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, 'Compatibility data has unknown or missing fields')
  }
}

function boundedString(value, label, code = 'CLI_COMPATIBILITY_LOCK_INVALID') {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value) > MAX_STRING_BYTES ||
    value.includes('\0')
  ) {
    fail(code, `${label} is invalid`)
  }
  return value
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function immutableClone(value) {
  return deepFreeze(structuredClone(value))
}

function validateDistribution(value, exactVersion) {
  exactKeys(value, DISTRIBUTION_KEYS)
  const packageName = boundedString(value.packageName, 'distribution packageName')
  const publisher = boundedString(value.publisher, 'distribution publisher')
  const registry = boundedString(value.registry, 'distribution registry')
  let parsedRegistry
  try {
    parsedRegistry = new URL(registry)
  } catch {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Distribution registry is invalid')
  }
  if (
    parsedRegistry.protocol !== 'https:' ||
    parsedRegistry.username ||
    parsedRegistry.password ||
    parsedRegistry.search ||
    parsedRegistry.hash
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Distribution registry is not immutable HTTPS metadata')
  }
  const provenance = boundedString(value.provenance, 'distribution provenance')
  if (MUTABLE_PROVENANCE_PATTERN.test(provenance) || !provenance.endsWith(`@${exactVersion}`)) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Distribution provenance is mutable or unversioned')
  }
  if (!SHA256_PATTERN.test(value.artifactDigest)) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Distribution artifact digest is invalid')
  }
  return {
    packageName,
    publisher,
    registry: parsedRegistry.href.replace(/\/$/, ''),
    provenance,
    artifactDigest: value.artifactDigest
  }
}

function validateDistributionPolicy(value) {
  exactKeys(value, DISTRIBUTION_POLICY_KEYS)
  const packageName = boundedString(value.packageName, 'distribution packageName')
  const publisher = boundedString(value.publisher, 'distribution publisher')
  const registry = boundedString(value.registry, 'distribution registry')
  let parsedRegistry
  try {
    parsedRegistry = new URL(registry)
  } catch {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Distribution registry is invalid')
  }
  if (
    parsedRegistry.protocol !== 'https:' ||
    parsedRegistry.username ||
    parsedRegistry.password ||
    parsedRegistry.search ||
    parsedRegistry.hash
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Distribution registry is not immutable HTTPS metadata')
  }
  const provenancePrefix = boundedString(value.provenancePrefix, 'distribution provenance prefix')
  if (
    MUTABLE_PROVENANCE_PATTERN.test(provenancePrefix) ||
    (provenancePrefix.includes('@') && !provenancePrefix.startsWith('npm:@'))
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Distribution provenance prefix is mutable')
  }
  return {
    packageName,
    publisher,
    registry: parsedRegistry.href.replace(/\/$/, ''),
    provenancePrefix
  }
}

function validateArgv(value, label) {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > 16 ||
    value.some(
      (argument) =>
        typeof argument !== 'string' ||
        argument.length === 0 ||
        Buffer.byteLength(argument) > 1024 ||
        argument.includes('\0')
    )
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', `${label} argv is invalid`)
  }
  return [...value]
}

function validateProbe(value, label) {
  exactKeys(value, PROBE_KEYS)
  const argv = validateArgv(value.argv, label)
  const outputRegex = boundedString(value.outputRegex, `${label} output regex`)
  if (!outputRegex.startsWith('^') || !outputRegex.endsWith('$')) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', `${label} output regex is not closed`)
  }
  try {
    new RegExp(outputRegex)
  } catch {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', `${label} output regex is invalid`)
  }
  if (!['stdout', 'stderr', 'combined'].includes(value.outputStream)) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', `${label} output stream is invalid`)
  }
  if (
    !Number.isSafeInteger(value.timeoutMs) ||
    value.timeoutMs < 100 ||
    value.timeoutMs > 30_000 ||
    !Number.isSafeInteger(value.maxOutputBytes) ||
    value.maxOutputBytes < 1 ||
    value.maxOutputBytes > 1024 * 1024
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', `${label} bounds are invalid`)
  }
  return {
    argv,
    outputRegex,
    outputStream: value.outputStream,
    timeoutMs: value.timeoutMs,
    maxOutputBytes: value.maxOutputBytes
  }
}

function validateCapabilities(value) {
  if (!Array.isArray(value) || value.length !== REQUIRED_CAPABILITIES.length) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI capabilities are incomplete')
  }
  const seen = new Set()
  const capabilities = value.map((capability) => {
    exactKeys(capability, CAPABILITY_KEYS)
    if (
      !REQUIRED_CAPABILITY_SET.has(capability.capabilityId) ||
      seen.has(capability.capabilityId) ||
      !SHA256_PATTERN.test(capability.evidenceDigest)
    ) {
      fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI capability evidence is invalid')
    }
    seen.add(capability.capabilityId)
    return {
      capabilityId: capability.capabilityId,
      evidenceDigest: capability.evidenceDigest
    }
  })
  if (REQUIRED_CAPABILITIES.some((capabilityId) => !seen.has(capabilityId))) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI capabilities are incomplete')
  }
  return capabilities.sort((left, right) =>
    compareCodePoints(left.capabilityId, right.capabilityId)
  )
}

function validateCliEntry(value, expectedCliId) {
  exactKeys(value, CLI_KEYS)
  if (value.cliId !== expectedCliId || !CLI_ID_SET.has(value.cliId)) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI identity is invalid')
  }
  if (typeof value.exactVersion !== 'string' || !SEMVER_PATTERN.test(value.exactVersion)) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI version is not exact semantic version')
  }
  const distribution = validateDistribution(value.distribution, value.exactVersion)
  if (
    !Array.isArray(value.supportedPlatforms) ||
    value.supportedPlatforms.length === 0 ||
    value.supportedPlatforms.some((platform) => !SUPPORTED_PLATFORM_IDS.has(platform)) ||
    new Set(value.supportedPlatforms).size !== value.supportedPlatforms.length
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI supported platforms are invalid')
  }
  exactKeys(value.probes, PROBES_KEYS)
  const testedAt = boundedString(value.testedAt, 'CLI testedAt')
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(testedAt) ||
    !Number.isFinite(Date.parse(testedAt))
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI testedAt is invalid')
  }
  if (!SHA256_PATTERN.test(value.evidenceDigest)) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI evidence digest is invalid')
  }
  const adapterVersion = boundedString(value.adapterVersion, 'CLI adapter version')
  const sessionCodecVersion = boundedString(value.sessionCodecVersion, 'CLI session codec version')
  if (
    !VERSIONED_ID_PATTERN.test(adapterVersion) ||
    !VERSIONED_ID_PATTERN.test(sessionCodecVersion)
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI adapter or session codec version is invalid')
  }
  return {
    cliId: value.cliId,
    exactVersion: value.exactVersion,
    distribution,
    supportedPlatforms: [...value.supportedPlatforms].sort(compareCodePoints),
    probes: {
      version: validateProbe(value.probes.version, 'version probe'),
      health: validateProbe(value.probes.health, 'health probe')
    },
    capabilities: validateCapabilities(value.capabilities),
    adapterVersion,
    sessionCodecVersion,
    testedAt,
    evidenceDigest: value.evidenceDigest
  }
}

function validateCliEntryV2(value, expectedCliId) {
  exactKeys(value, CLI_KEYS_V2)
  if (
    value.cliId !== expectedCliId ||
    !CLI_ID_SET.has(value.cliId) ||
    value.compatibilityMode !== 'capability_probe'
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI capability policy identity is invalid')
  }
  if (
    !Array.isArray(value.supportedPlatforms) ||
    value.supportedPlatforms.length === 0 ||
    value.supportedPlatforms.some((platform) => !SUPPORTED_PLATFORM_IDS.has(platform)) ||
    new Set(value.supportedPlatforms).size !== value.supportedPlatforms.length
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI supported platforms are invalid')
  }
  exactKeys(value.probes, PROBES_KEYS)
  const versionProbe = validateProbe(value.probes.version, 'version probe')
  let versionRegex
  try {
    versionRegex = new RegExp(versionProbe.outputRegex)
  } catch {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Version capture regex is invalid')
  }
  const sample = VERSION_PROBE_SAMPLES[expectedCliId]
  const sampleMatch = versionRegex.exec(sample)
  if (
    !versionProbe.outputRegex.includes('(?<version>') ||
    sampleMatch?.groups === undefined ||
    !SEMVER_PATTERN.test(sampleMatch.groups.version ?? '')
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Version probe must capture one semantic version')
  }
  const testedAt = boundedString(value.testedAt, 'CLI testedAt')
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(testedAt) ||
    !Number.isFinite(Date.parse(testedAt)) ||
    !SHA256_PATTERN.test(value.evidenceDigest)
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI capability evidence metadata is invalid')
  }
  const adapterVersion = boundedString(value.adapterVersion, 'CLI adapter version')
  const sessionCodecVersion = boundedString(value.sessionCodecVersion, 'CLI session codec version')
  if (
    !VERSIONED_ID_PATTERN.test(adapterVersion) ||
    !VERSIONED_ID_PATTERN.test(sessionCodecVersion)
  ) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'CLI adapter or session codec version is invalid')
  }
  return {
    cliId: value.cliId,
    compatibilityMode: value.compatibilityMode,
    distributionPolicy: validateDistributionPolicy(value.distributionPolicy),
    supportedPlatforms: [...value.supportedPlatforms].sort(compareCodePoints),
    probes: {
      version: versionProbe,
      health: validateProbe(value.probes.health, 'health probe')
    },
    capabilities: validateCapabilities(value.capabilities),
    adapterVersion,
    sessionCodecVersion,
    testedAt,
    evidenceDigest: value.evidenceDigest
  }
}

export function validateAgentCliCompatibilityLock(value) {
  exactKeys(value, LOCK_KEYS)
  if (![1, 2, 3].includes(value.schemaVersion) || !/^\d{4}-\d{2}-\d{2}$/.test(value.lockRevision)) {
    fail('CLI_COMPATIBILITY_LOCK_INVALID', 'Compatibility lock version is invalid')
  }
  const expectedCliIds = value.schemaVersion === 3 ? CLI_IDS : LEGACY_CLI_IDS
  exactKeys(value.clis, expectedCliIds)
  const clis = Object.fromEntries(
    expectedCliIds.map((cliId) => [
      cliId,
      value.schemaVersion === 1
        ? validateCliEntry(value.clis[cliId], cliId)
        : validateCliEntryV2(value.clis[cliId], cliId)
    ])
  )
  return immutableClone({
    schemaVersion: value.schemaVersion,
    lockRevision: value.lockRevision,
    clis
  })
}

function compatibilityResult(entry, overrides) {
  return immutableClone({
    schemaVersion: 1,
    cliId: entry.cliId,
    exactVersion: overrides.exactVersion ?? entry.exactVersion ?? null,
    status: overrides.status,
    capabilityStatus: overrides.capabilityStatus,
    reason: overrides.reason,
    executablePath: overrides.executablePath ?? null,
    distribution: overrides.distribution ?? null,
    version: overrides.version ?? null,
    health: overrides.health ?? null
  })
}

function entryDistribution(entry) {
  return entry.compatibilityMode === 'capability_probe'
    ? entry.distributionPolicy
    : entry.distribution
}

function sameDistribution(expected, actual, exactVersion = null) {
  if (!isPlainObject(actual)) return false
  try {
    exactKeys(actual, DISTRIBUTION_KEYS, 'CLI_COMPATIBILITY_PROBE_INVALID')
  } catch {
    return false
  }
  if (Object.hasOwn(expected, 'artifactDigest')) {
    return DISTRIBUTION_KEYS.every((key) => actual[key] === expected[key])
  }
  const provenanceMatch = /@((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(
    actual.provenance
  )
  return (
    actual.packageName === expected.packageName &&
    actual.publisher === expected.publisher &&
    actual.registry === expected.registry &&
    typeof actual.provenance === 'string' &&
    actual.provenance.startsWith(`${expected.provenancePrefix}@`) &&
    provenanceMatch !== null &&
    (exactVersion === null || provenanceMatch[1] === exactVersion) &&
    SHA256_PATTERN.test(actual.artifactDigest)
  )
}

function validateExecutableLocation(value) {
  if (value === null) return null
  try {
    exactKeys(value, LOCATE_RESULT_KEYS, 'CLI_COMPATIBILITY_PROBE_INVALID')
  } catch {
    return null
  }
  if (
    typeof value.executablePath !== 'string' ||
    value.executablePath.length === 0 ||
    value.executablePath.length > 4096 ||
    value.executablePath.includes('\0') ||
    (!path.posix.isAbsolute(value.executablePath) &&
      !path.win32.isAbsolute(value.executablePath)) ||
    !isPlainObject(value.distribution)
  ) {
    return null
  }
  return value
}

function validateRunResult(value, maxOutputBytes) {
  try {
    exactKeys(value, RUN_RESULT_KEYS, 'CLI_COMPATIBILITY_PROBE_INVALID')
  } catch {
    return null
  }
  if (
    (!Number.isSafeInteger(value.exitCode) && value.exitCode !== null) ||
    (typeof value.signal !== 'string' && value.signal !== null) ||
    typeof value.stdout !== 'string' ||
    typeof value.stderr !== 'string' ||
    Buffer.byteLength(value.stdout) > maxOutputBytes ||
    Buffer.byteLength(value.stderr) > maxOutputBytes
  ) {
    return null
  }
  return immutableClone({
    exitCode: value.exitCode,
    signal: value.signal,
    stdout: value.stdout,
    stderr: value.stderr
  })
}

function selectedOutput(result, outputStream) {
  if (outputStream === 'stdout') return result.stdout
  if (outputStream === 'stderr') return result.stderr
  return `${result.stdout}${result.stderr}`
}

async function executeProbe(driver, executablePath, probe) {
  let raw
  try {
    raw = await driver.run({
      executablePath,
      argv: [...probe.argv],
      env: {},
      shell: false,
      timeoutMs: probe.timeoutMs,
      maxOutputBytes: probe.maxOutputBytes
    })
  } catch {
    return { result: null, executionFailed: true, outputMatch: null, outputMatched: false }
  }
  const result = validateRunResult(raw, probe.maxOutputBytes)
  if (result === null) {
    return { result: null, executionFailed: true, outputMatch: null, outputMatched: false }
  }
  const executionFailed = result.exitCode !== 0 || result.signal !== null
  const outputMatch = executionFailed
    ? null
    : new RegExp(probe.outputRegex).exec(selectedOutput(result, probe.outputStream))
  return { result, executionFailed, outputMatch, outputMatched: outputMatch !== null }
}

export async function probeAgentCliCompatibility(lockInput, options) {
  const lock = validateAgentCliCompatibilityLock(lockInput)
  exactKeys(options, OPTION_KEYS, 'CLI_COMPATIBILITY_INPUT_INVALID')
  if (
    !Object.hasOwn(lock.clis, options.cliId) ||
    !SUPPORTED_PLATFORM_IDS.has(options.platform) ||
    !isPlainObject(options.driver) ||
    typeof options.driver.locate !== 'function' ||
    typeof options.driver.run !== 'function'
  ) {
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Compatibility probe input is invalid')
  }
  const entry = lock.clis[options.cliId]
  const distributionPolicy = entryDistribution(entry)
  if (!entry.supportedPlatforms.includes(options.platform)) {
    return compatibilityResult(entry, {
      status: 'unsupported',
      capabilityStatus: 'unsupported',
      reason: 'platform_unsupported'
    })
  }

  let locatedRaw
  try {
    locatedRaw = await options.driver.locate({
      cliId: entry.cliId,
      expectedDistribution: distributionPolicy
    })
  } catch {
    return compatibilityResult(entry, {
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'executable_probe_failed'
    })
  }
  if (locatedRaw === null) {
    return compatibilityResult(entry, {
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'executable_missing'
    })
  }
  const located = validateExecutableLocation(locatedRaw)
  if (located === null) {
    return compatibilityResult(entry, {
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'distribution_identity_unavailable'
    })
  }
  if (!sameDistribution(distributionPolicy, located.distribution)) {
    return compatibilityResult(entry, {
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'distribution_identity_mismatch',
      executablePath: located.executablePath,
      distribution: located.distribution
    })
  }

  const version = await executeProbe(options.driver, located.executablePath, entry.probes.version)
  if (version.executionFailed) {
    return compatibilityResult(entry, {
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'version_probe_failed',
      executablePath: located.executablePath,
      distribution: located.distribution,
      version: version.result
    })
  }
  if (!version.outputMatched) {
    return compatibilityResult(entry, {
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'version_output_mismatch',
      executablePath: located.executablePath,
      distribution: located.distribution,
      version: version.result
    })
  }
  const exactVersion =
    entry.compatibilityMode === 'capability_probe'
      ? (version.outputMatch?.groups?.version ?? null)
      : entry.exactVersion
  if (
    !SEMVER_PATTERN.test(exactVersion ?? '') ||
    !sameDistribution(distributionPolicy, located.distribution, exactVersion)
  ) {
    return compatibilityResult(entry, {
      exactVersion,
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'distribution_version_mismatch',
      executablePath: located.executablePath,
      distribution: located.distribution,
      version: version.result
    })
  }

  const health = await executeProbe(options.driver, located.executablePath, entry.probes.health)
  if (health.executionFailed) {
    return compatibilityResult(entry, {
      exactVersion,
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'health_probe_failed',
      executablePath: located.executablePath,
      distribution: located.distribution,
      version: version.result,
      health: health.result
    })
  }
  if (!health.outputMatched) {
    return compatibilityResult(entry, {
      exactVersion,
      status: 'external_prerequisite',
      capabilityStatus: 'unknown',
      reason: 'health_output_mismatch',
      executablePath: located.executablePath,
      distribution: located.distribution,
      version: version.result,
      health: health.result
    })
  }
  return compatibilityResult(entry, {
    exactVersion,
    status: 'verified',
    capabilityStatus: 'verified',
    reason: null,
    executablePath: located.executablePath,
    distribution: located.distribution,
    version: version.result,
    health: health.result
  })
}

function currentPlatformId() {
  return `${process.platform}-${process.arch}`
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function homebrewCaskIdentityForExecutable(executablePath, expectedDistribution) {
  const capabilityPolicy = Object.hasOwn(expectedDistribution, 'provenancePrefix')
  const provenanceMatch = capabilityPolicy
    ? null
    : /^homebrew-cask:claude-code@((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(
        expectedDistribution.provenance
      )
  if (
    expectedDistribution.packageName !== 'homebrew-cask/claude-code' ||
    expectedDistribution.publisher !== 'Anthropic' ||
    expectedDistribution.registry !== 'https://downloads.claude.ai' ||
    (capabilityPolicy
      ? expectedDistribution.provenancePrefix !== 'homebrew-cask:claude-code'
      : provenanceMatch === null) ||
    process.platform !== 'darwin' ||
    process.arch !== 'arm64'
  )
    return null

  const versionDirectory = path.dirname(executablePath)
  const caskDirectory = path.dirname(versionDirectory)
  const caskroomDirectory = path.dirname(caskDirectory)
  const exactVersion = capabilityPolicy ? path.basename(versionDirectory) : provenanceMatch[1]
  if (
    path.basename(executablePath) !== 'claude' ||
    !SEMVER_PATTERN.test(exactVersion) ||
    path.basename(versionDirectory) !== exactVersion ||
    path.basename(caskDirectory) !== 'claude-code' ||
    path.basename(caskroomDirectory) !== 'Caskroom'
  )
    return null

  try {
    const executableStats = fs.lstatSync(executablePath)
    if (
      !executableStats.isFile() ||
      executableStats.isSymbolicLink() ||
      fs.realpathSync(executablePath) !== path.resolve(executablePath)
    )
      return null

    const metadataVersionDirectory = path.join(caskDirectory, '.metadata', exactVersion)
    const metadataVersionStats = fs.lstatSync(metadataVersionDirectory)
    if (
      !metadataVersionStats.isDirectory() ||
      metadataVersionStats.isSymbolicLink() ||
      fs.realpathSync(metadataVersionDirectory) !== path.resolve(metadataVersionDirectory)
    )
      return null
    const metadataRevisions = fs
      .readdirSync(metadataVersionDirectory, {
        withFileTypes: true
      })
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
    if (metadataRevisions.length !== 1) return null

    const metadataPath = path.join(
      metadataVersionDirectory,
      metadataRevisions[0].name,
      'Casks',
      'claude-code.json'
    )
    const metadataStats = fs.lstatSync(metadataPath)
    if (
      !metadataStats.isFile() ||
      metadataStats.isSymbolicLink() ||
      fs.realpathSync(metadataPath) !== path.resolve(metadataPath)
    )
      return null
    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'))
    const binaryArtifacts = Array.isArray(metadata?.artifacts)
      ? metadata.artifacts.filter(
          (artifact) => isPlainObject(artifact) && Array.isArray(artifact.binary)
        )
      : []
    if (
      !isPlainObject(metadata) ||
      metadata.full_token !== 'claude-code' ||
      metadata.tap !== 'homebrew/cask' ||
      metadata.version !== exactVersion ||
      metadata.url !==
        `https://downloads.claude.ai/claude-code-releases/${exactVersion}/darwin-arm64/claude` ||
      !isPlainObject(metadata.url_specs) ||
      metadata.url_specs.verified !== 'downloads.claude.ai/claude-code-releases/' ||
      !SHA256_PATTERN.test(metadata.sha256) ||
      (!capabilityPolicy && metadata.sha256 !== expectedDistribution.artifactDigest) ||
      binaryArtifacts.length !== 1 ||
      Object.keys(binaryArtifacts[0]).sort(compareCodePoints).join('\0') !==
        ['binary', 'target'].sort(compareCodePoints).join('\0') ||
      binaryArtifacts[0].binary.length !== 1 ||
      binaryArtifacts[0].binary[0] !== 'claude' ||
      binaryArtifacts[0].target !== '$HOMEBREW_PREFIX/bin/claude'
    )
      return null
    const artifactDigest = sha256File(executablePath)
    if (
      artifactDigest !== metadata.sha256 ||
      (!capabilityPolicy && artifactDigest !== expectedDistribution.artifactDigest)
    )
      return null
    return {
      packageName: expectedDistribution.packageName,
      publisher: expectedDistribution.publisher,
      registry: expectedDistribution.registry,
      provenance: capabilityPolicy
        ? `${expectedDistribution.provenancePrefix}@${exactVersion}`
        : expectedDistribution.provenance,
      artifactDigest
    }
  } catch {
    return null
  }
}

function exactStringArray(value, expected) {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    value.every((entry, index) => entry === expected[index])
  )
}

function exactRepository(value) {
  return (
    isPlainObject(value) &&
    Object.keys(value).sort(compareCodePoints).join('\0') ===
      ['directory', 'type', 'url'].sort(compareCodePoints).join('\0') &&
    value.type === 'git' &&
    value.url === 'git+https://github.com/openai/codex.git' &&
    value.directory === 'codex-cli'
  )
}

function regularUnlinkedDirectory(directoryPath) {
  const stats = fs.lstatSync(directoryPath)
  return (
    stats.isDirectory() &&
    !stats.isSymbolicLink() &&
    fs.realpathSync(directoryPath) === path.resolve(directoryPath)
  )
}

function regularUnlinkedFile(filePath) {
  const stats = fs.lstatSync(filePath)
  return (
    stats.isFile() &&
    !stats.isSymbolicLink() &&
    fs.realpathSync(filePath) === path.resolve(filePath)
  )
}

function bundledCodexIdentityForExecutable(executablePath, expectedDistribution) {
  const capabilityPolicy = Object.hasOwn(expectedDistribution, 'provenancePrefix')
  const provenanceMatch = capabilityPolicy
    ? null
    : /^npm:@openai\/codex@((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(
        expectedDistribution.provenance
      )
  if (
    expectedDistribution.packageName !== '@openai/codex' ||
    expectedDistribution.publisher !== 'OpenAI' ||
    expectedDistribution.registry !== 'https://registry.npmjs.org' ||
    (capabilityPolicy
      ? expectedDistribution.provenancePrefix !== 'npm:@openai/codex'
      : provenanceMatch === null) ||
    process.platform !== 'darwin' ||
    process.arch !== 'arm64'
  ) {
    return { applicable: false, identity: null }
  }

  const binDirectory = path.dirname(executablePath)
  const targetDirectory = path.dirname(binDirectory)
  const vendorDirectory = path.dirname(targetDirectory)
  const platformRoot = path.dirname(vendorDirectory)
  const scopeRoot = path.dirname(platformRoot)
  const nodeModulesRoot = path.dirname(scopeRoot)
  const packageDirectory = path.basename(platformRoot)
  const layout = Object.values(BUNDLED_CODEX_LAYOUTS).find(
    (candidate) => candidate.packageDirectory === packageDirectory
  )
  const layoutCandidate =
    layout !== undefined &&
    path.basename(executablePath) === 'codex' &&
    path.basename(binDirectory) === 'bin' &&
    path.basename(vendorDirectory) === 'vendor' &&
    path.basename(scopeRoot) === '@openai' &&
    path.basename(nodeModulesRoot) === 'node_modules'
  if (!layoutCandidate) return { applicable: false, identity: null }

  const coreRoot = path.join(scopeRoot, 'codex')
  const platformPackagePath = path.join(platformRoot, 'package.json')
  const corePackagePath = path.join(coreRoot, 'package.json')
  try {
    if (
      path.basename(targetDirectory) !== layout.vendorTriple ||
      !regularUnlinkedDirectory(scopeRoot) ||
      !regularUnlinkedDirectory(platformRoot) ||
      !regularUnlinkedDirectory(coreRoot) ||
      !regularUnlinkedFile(platformPackagePath) ||
      !regularUnlinkedFile(corePackagePath) ||
      !regularUnlinkedFile(executablePath)
    ) {
      return { applicable: true, identity: null }
    }

    const platformPackage = JSON.parse(fs.readFileSync(platformPackagePath, 'utf8'))
    const corePackage = JSON.parse(fs.readFileSync(corePackagePath, 'utf8'))
    const exactVersion = capabilityPolicy ? corePackage?.version : provenanceMatch[1]
    if (
      !SEMVER_PATTERN.test(exactVersion ?? '') ||
      !isPlainObject(platformPackage) ||
      platformPackage.name !== '@openai/codex' ||
      platformPackage.version !== `${exactVersion}-darwin-${layout.cpu}` ||
      platformPackage.license !== 'Apache-2.0' ||
      !exactStringArray(platformPackage.os, ['darwin']) ||
      !exactStringArray(platformPackage.cpu, [layout.cpu]) ||
      !exactRepository(platformPackage.repository) ||
      !isPlainObject(corePackage) ||
      corePackage.name !== '@openai/codex' ||
      corePackage.version !== exactVersion ||
      corePackage.license !== 'Apache-2.0' ||
      !isPlainObject(corePackage.bin) ||
      Object.keys(corePackage.bin).sort(compareCodePoints).join('\0') !== 'codex' ||
      corePackage.bin.codex !== 'bin/codex.js' ||
      !exactRepository(corePackage.repository) ||
      !isPlainObject(corePackage.optionalDependencies) ||
      corePackage.optionalDependencies[`@openai/${layout.packageDirectory}`] !==
        `npm:@openai/codex@${exactVersion}-darwin-${layout.cpu}`
    ) {
      return { applicable: true, identity: null }
    }

    const artifactDigest = sha256File(executablePath)
    if (!capabilityPolicy && artifactDigest !== expectedDistribution.artifactDigest) {
      return { applicable: true, identity: null }
    }
    return {
      applicable: true,
      identity: {
        packageName: expectedDistribution.packageName,
        publisher: expectedDistribution.publisher,
        registry: expectedDistribution.registry,
        provenance: capabilityPolicy
          ? `${expectedDistribution.provenancePrefix}@${exactVersion}`
          : expectedDistribution.provenance,
        artifactDigest
      }
    }
  } catch {
    return { applicable: true, identity: null }
  }
}

function packageIdentityForExecutable(executablePath, expectedDistribution) {
  let current = path.dirname(executablePath)
  for (let depth = 0; depth < 10; depth += 1) {
    const packagePath = path.join(current, 'package.json')
    if (fs.existsSync(packagePath)) {
      try {
        const metadata = JSON.parse(fs.readFileSync(packagePath, 'utf8'))
        if (
          metadata.name === expectedDistribution.packageName &&
          typeof metadata.version === 'string'
        ) {
          const author =
            typeof metadata.author === 'string' ? metadata.author : metadata.author?.name
          return {
            packageName: metadata.name,
            publisher: author ?? '',
            registry: 'https://registry.npmjs.org',
            provenance: `npm:${metadata.name}@${metadata.version}`,
            artifactDigest: sha256File(executablePath)
          }
        }
      } catch {
        return null
      }
    }
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return null
}

function distributionIdentityForExecutable(executablePath, expectedDistribution) {
  if (expectedDistribution.packageName === 'homebrew-cask/claude-code') {
    return homebrewCaskIdentityForExecutable(executablePath, expectedDistribution)
  }
  const bundledCodex = bundledCodexIdentityForExecutable(executablePath, expectedDistribution)
  if (bundledCodex.applicable) return bundledCodex.identity
  return packageIdentityForExecutable(executablePath, expectedDistribution)
}

function runFixedProbe(invocation) {
  const result = spawnSync(invocation.executablePath, invocation.argv, {
    encoding: 'utf8',
    env: invocation.env,
    maxBuffer: invocation.maxOutputBytes,
    shell: false,
    timeout: invocation.timeoutMs,
    windowsHide: true
  })
  return {
    exitCode: Number.isSafeInteger(result.status) ? result.status : null,
    signal: result.signal ?? null,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : ''
  }
}

function createFixedCandidateProbeDriver(candidates) {
  return Object.freeze({
    async locate({ cliId, expectedDistribution }) {
      const candidate = candidates[cliId]
      if (typeof candidate !== 'string' || !path.isAbsolute(candidate)) return null
      let executablePath
      try {
        executablePath = fs.realpathSync(candidate)
        const stats = fs.statSync(executablePath)
        if (!stats.isFile()) return null
      } catch {
        return null
      }
      const distribution = distributionIdentityForExecutable(executablePath, expectedDistribution)
      if (distribution === null) return { executablePath, distribution: null }
      return { executablePath, distribution }
    },
    async run(invocation) {
      return runFixedProbe(invocation)
    }
  })
}

function compareSemanticVersions(left, right) {
  const leftParts = left.split('.').map(Number)
  const rightParts = right.split('.').map(Number)
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] - rightParts[index]
  }
  return 0
}

export function discoverClaudeCaskCandidate(caskroomRoot) {
  if (typeof caskroomRoot !== 'string' || !path.isAbsolute(caskroomRoot)) {
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Claude Caskroom root is invalid')
  }
  const caskDirectory = path.join(caskroomRoot, 'claude-code')
  try {
    const caskStats = fs.lstatSync(caskDirectory)
    if (!caskStats.isDirectory() || caskStats.isSymbolicLink()) return null
    const candidates = fs
      .readdirSync(caskDirectory, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && !entry.isSymbolicLink() && SEMVER_PATTERN.test(entry.name)
      )
      .map((entry) => ({
        executablePath: path.join(caskDirectory, entry.name, 'claude'),
        version: entry.name
      }))
      .filter(({ executablePath }) => {
        try {
          const stats = fs.lstatSync(executablePath)
          return stats.isFile() && !stats.isSymbolicLink()
        } catch {
          return false
        }
      })
      .sort((left, right) => compareSemanticVersions(right.version, left.version))
    return candidates[0]?.executablePath ?? null
  } catch {
    return null
  }
}

function publicAuthorityResult(cliId, status, reason) {
  return Object.freeze({ cliId, status, reason })
}

function unverifiedAuthorityResult(cliId, reason) {
  return publicAuthorityResult(cliId, 'external_prerequisite', reason)
}

function validateProductionComposition(input) {
  exactKeys(input, PRODUCTION_COMPOSITION_KEYS, 'CLI_COMPATIBILITY_INPUT_INVALID')
  exactKeys(input.target, PRODUCTION_TARGET_KEYS, 'CLI_COMPATIBILITY_INPUT_INVALID')
  if (
    typeof input.runtimeRoot !== 'string' ||
    !path.isAbsolute(input.runtimeRoot) ||
    !isPlainObject(input.runtimeManifest) ||
    !Array.isArray(input.runtimeManifest.files) ||
    !['darwin'].includes(input.target.platform) ||
    !['arm64', 'x64'].includes(input.target.arch) ||
    input.runtimeManifest.platform !== input.target.platform ||
    input.runtimeManifest.arch !== input.target.arch
  ) {
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Production CLI composition is invalid')
  }
  const lock = validateAgentCliCompatibilityLock(input.compatibilityLock)
  const capabilityPolicy = lock.schemaVersion >= 2
  const targetLayout = BUNDLED_CODEX_LAYOUTS[`${input.target.platform}-${input.target.arch}`]
  const bundledCodexRelativePath = capabilityPolicy
    ? `server/node_modules/@openai/${targetLayout.packageDirectory}/vendor/${targetLayout.vendorTriple}/bin/codex`
    : LEGACY_BUNDLED_CODEX_RELATIVE_PATH
  const codexRecords = input.runtimeManifest.files.filter(
    (record) => isPlainObject(record) && record.path === bundledCodexRelativePath
  )
  const codexRecord = codexRecords.length === 1 ? codexRecords[0] : null
  const codexCandidateVerified =
    codexRecord !== null &&
    codexRecord.executable === true &&
    (capabilityPolicy || codexRecord.sha256 === lock.clis.codex.distribution.artifactDigest)
  return {
    lock,
    platform: `${input.target.platform}-${input.target.arch}`,
    candidates: Object.freeze({
      claude: capabilityPolicy
        ? discoverClaudeCaskCandidate(CLAUDE_CASKROOM_ROOT)
        : path.join(CLAUDE_CASKROOM_ROOT, 'claude-code', lock.clis.claude.exactVersion, 'claude'),
      codex: codexCandidateVerified
        ? path.join(input.runtimeRoot, ...bundledCodexRelativePath.split('/'))
        : null
    }),
    codexCandidateVerified,
    generation: null,
    binding: null,
    provision: null,
    result: null
  }
}

export function createProductionManagedCliAuthorityComposition(input) {
  const state = { mode: 'legacy', ...validateProductionComposition(input) }
  const composition = Object.freeze({ schemaVersion: 1, status: 'configured' })
  PRODUCTION_COMPOSITIONS.set(composition, state)
  return composition
}

export function createAppPrivateManagedCliAuthorityComposition(input) {
  exactKeys(input, APP_PRIVATE_COMPOSITION_KEYS, 'CLI_COMPATIBILITY_INPUT_INVALID')
  if (typeof input.provision !== 'function' || typeof input.release !== 'function') {
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'App-private CLI authority provider is invalid')
  }
  const state = {
    mode: 'app_private',
    provider: Object.freeze({ provision: input.provision, release: input.release }),
    generation: null,
    binding: null,
    provision: null,
    result: null
  }
  const composition = Object.freeze({ schemaVersion: 1, status: 'configured' })
  PRODUCTION_COMPOSITIONS.set(composition, state)
  return composition
}

async function provisionProductionState(state, input) {
  const driver = createFixedCandidateProbeDriver(state.candidates)
  const results = {}
  for (const cliId of LEGACY_CLI_IDS) {
    if (cliId === 'codex' && !state.codexCandidateVerified) {
      results[cliId] = unverifiedAuthorityResult(cliId, 'runtime_candidate_unverified')
      continue
    }
    const compatibility = await probeAgentCliCompatibility(state.lock, {
      cliId,
      platform: state.platform,
      driver
    })
    if (compatibility.status !== 'verified') {
      results[cliId] = publicAuthorityResult(cliId, compatibility.status, compatibility.reason)
      continue
    }
    let receipt
    try {
      const { issueVerifiedManagedExecutableAuthority } = await import(
        './ManagedAgentEnvironment.js'
      )
      receipt = issueVerifiedManagedExecutableAuthority(
        {
          cliId,
          compatibilityLock: state.lock,
          compatibilityResult: compatibility
        },
        {
          runtimeManifestDigest: input.runtimeManifestDigest,
          sourceLockDigest: input.sourceLockDigest,
          generation: input.generation,
          expiresAt: Date.now() + AUTHORITY_LIFETIME_MS
        }
      )
    } catch {
      results[cliId] = unverifiedAuthorityResult(cliId, 'authority_verification_failed')
      continue
    }
    try {
      await input.install(receipt)
      results[cliId] = publicAuthorityResult(cliId, 'verified', null)
    } catch {
      results[cliId] = unverifiedAuthorityResult(cliId, 'authority_install_failed')
    }
  }
  return Object.freeze({
    claude: results.claude,
    codex: results.codex
  })
}

export function provisionProductionManagedCliAuthorities(composition, input) {
  const state = PRODUCTION_COMPOSITIONS.get(composition)
  exactKeys(input, PRODUCTION_PROVISION_KEYS, 'CLI_COMPATIBILITY_INPUT_INVALID')
  if (
    state === undefined ||
    !SHA256_PATTERN.test(input.runtimeManifestDigest) ||
    !SHA256_PATTERN.test(input.sourceLockDigest) ||
    !Number.isSafeInteger(input.generation) ||
    input.generation < 1 ||
    typeof input.install !== 'function'
  ) {
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Production CLI provision binding is invalid')
  }
  const binding = `${input.runtimeManifestDigest}:${input.sourceLockDigest}:${input.generation}`
  if (state.generation === input.generation) {
    if (state.binding !== binding || state.provision === null) {
      fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Production CLI generation binding drifted')
    }
    return state.provision
  }
  if (state.generation !== null && input.generation < state.generation) {
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Production CLI generation replayed')
  }
  state.generation = input.generation
  state.binding = binding
  state.result = null
  const provision =
    state.mode === 'app_private'
      ? Promise.resolve().then(() => state.provider.provision(input))
      : provisionProductionState(state, input)
  state.provision = provision.then((result) => {
    state.result = result
    return result
  })
  return state.provision
}

export async function releaseProductionManagedCliAuthorities(composition) {
  const state = PRODUCTION_COMPOSITIONS.get(composition)
  if (state === undefined) return false
  if (state.mode === 'app_private') await state.provider.release()
  state.binding = null
  state.generation = null
  state.provision = null
  state.result = null
  return true
}

export function createLocalAgentCliProbeDriver(environment = process.env) {
  return Object.freeze({
    async locate({ cliId, expectedDistribution }) {
      const candidate = environment[CLI_PATH_ENV[cliId]]
      if (
        typeof candidate !== 'string' ||
        (!path.posix.isAbsolute(candidate) && !path.win32.isAbsolute(candidate))
      )
        return null
      let executablePath
      try {
        executablePath = fs.realpathSync(candidate)
        const stats = fs.statSync(executablePath)
        if (!stats.isFile()) return null
      } catch {
        return null
      }
      const distribution = distributionIdentityForExecutable(executablePath, expectedDistribution)
      if (distribution === null) return { executablePath, distribution: null }
      return { executablePath, distribution }
    },
    async run(invocation) {
      return runFixedProbe(invocation)
    }
  })
}

function parseCliArguments(argv) {
  let report = false
  let required = []
  for (const argument of argv) {
    if (argument === '--report') {
      if (report) fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Duplicate report argument')
      report = true
      continue
    }
    if (argument.startsWith('--require=')) {
      if (required.length > 0) fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Duplicate require argument')
      required = argument.slice('--require='.length).split(',')
      if (
        required.length === 0 ||
        required.some((cliId) => !CLI_ID_SET.has(cliId)) ||
        new Set(required).size !== required.length
      ) {
        fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Required CLI list is invalid')
      }
      continue
    }
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Unknown compatibility argument')
  }
  if (!report && required.length === 0) {
    fail('CLI_COMPATIBILITY_INPUT_INVALID', 'Report or require mode is required')
  }
  return { report, required }
}

async function runCli() {
  const argumentsResult = parseCliArguments(process.argv.slice(2))
  const lockPath = path.resolve('config/paperclip-agent-cli.lock.json')
  const lock = validateAgentCliCompatibilityLock(JSON.parse(fs.readFileSync(lockPath, 'utf8')))
  const driver = createLocalAgentCliProbeDriver()
  const results = {}
  for (const cliId of Object.keys(lock.clis)) {
    results[cliId] = await probeAgentCliCompatibility(lock, {
      cliId,
      platform: currentPlatformId(),
      driver
    })
  }
  const report = immutableClone({
    schemaVersion: 1,
    lockRevision: lock.lockRevision,
    platform: currentPlatformId(),
    results
  })
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  if (argumentsResult.required.some((cliId) => results[cliId].status !== 'verified')) {
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({
        schemaVersion: 1,
        status: 'external_prerequisite',
        reason: typeof error?.code === 'string' ? error.code : 'CLI_COMPATIBILITY_PROBE_FAILED'
      })}\n`
    )
    process.exitCode = 1
  })
}
