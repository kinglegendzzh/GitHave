import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEPENDENCY_KEYS = [
  'assembleRuntime',
  'consumeInstallToken',
  'createAdapter',
  'packageArtifact',
  'releaseGate',
  'stageInstall',
  'verifyLocks',
  'verifyPackagedHostResources',
  'verifyUpgrade'
]

export class ReleasePlatformError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ReleasePlatformError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ReleasePlatformError(code, message)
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

function validateDependencies(dependencies) {
  exactKeys(
    dependencies,
    DEPENDENCY_KEYS,
    'RELEASE_PLATFORM_DEPENDENCY_INVALID',
    'Release platform dependencies'
  )
  for (const key of DEPENDENCY_KEYS) {
    if (typeof dependencies[key] !== 'function' || dependencies[key].length !== 1) {
      fail('RELEASE_PLATFORM_DEPENDENCY_INVALID', `Release dependency ${key} is invalid`)
    }
  }
}

const TARGETS = new Set(['darwin:arm64', 'darwin:x64', 'linux:arm64', 'linux:x64', 'win32:x64'])

const OPTION_KEYS = Object.freeze(['arch', 'descriptorOut', 'mode', 'offline', 'platform'])

function validateOptions(options) {
  exactKeys(options, OPTION_KEYS, 'RELEASE_PLATFORM_MODE_INVALID', 'Release platform options')
  if (
    !['development', 'release'].includes(options.mode) ||
    options.offline !== true ||
    !TARGETS.has(`${options.platform}:${options.arch}`) ||
    typeof options.descriptorOut !== 'string' ||
    options.descriptorOut.length === 0 ||
    options.descriptorOut.includes('\\') ||
    path.posix.isAbsolute(options.descriptorOut) ||
    path.posix.normalize(options.descriptorOut) !== options.descriptorOut ||
    options.descriptorOut
      .split('/')
      .some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    fail('RELEASE_PLATFORM_MODE_INVALID', 'Release platform options are invalid')
  }
  return options
}

function requireRealDirectory(directory, code, label) {
  let stat
  try {
    stat = fs.lstatSync(directory)
  } catch {
    fail(code, `${label} is absent`)
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) fail(code, `${label} is invalid`)
}

export function createReleasePlatformPlan(options, { repositoryRoot } = {}) {
  validateOptions(options)
  if (typeof repositoryRoot !== 'string' || !path.isAbsolute(repositoryRoot)) {
    fail('RELEASE_PLATFORM_LAYOUT_INVALID', 'Repository root is invalid')
  }
  requireRealDirectory(repositoryRoot, 'RELEASE_PLATFORM_LAYOUT_INVALID', 'Repository root')
  const descriptorPath = path.resolve(repositoryRoot, ...options.descriptorOut.split('/'))
  if (!descriptorPath.startsWith(`${path.resolve(repositoryRoot)}${path.sep}`)) {
    fail('RELEASE_PLATFORM_LAYOUT_INVALID', 'Descriptor output escaped the repository')
  }
  requireRealDirectory(
    path.dirname(descriptorPath),
    'RELEASE_PLATFORM_LAYOUT_INVALID',
    'Descriptor parent'
  )
  if (fs.existsSync(descriptorPath)) {
    fail('RELEASE_PLATFORM_DESCRIPTOR_EXISTS', 'Descriptor output already exists')
  }
  const target = `${options.platform}-${options.arch}`
  return Object.freeze({
    cacheDirectory: path.join(repositoryRoot, '.cache', 'electron-builder', target),
    descriptorPath,
    outputDirectory: path.join(repositoryRoot, '.paperclip-dist', target, 'package'),
    repositoryRoot,
    runtimeRoot: path.join(repositoryRoot, '.paperclip-dist', target, 'runtime'),
    target
  })
}

function requireStatus(receipt, status, code) {
  if (!isPlainObject(receipt) || receipt.status !== status) {
    fail(code, 'Release platform stage did not reach its required status')
  }
  return receipt
}

function validateDescriptor(descriptor, mode) {
  if (
    !isPlainObject(descriptor) ||
    typeof descriptor.arch !== 'string' ||
    typeof descriptor.platform !== 'string' ||
    typeof descriptor.artifactDigest !== 'string' ||
    typeof descriptor.artifactPath !== 'string' ||
    typeof descriptor.descriptorDigest !== 'string' ||
    typeof descriptor.descriptorPath !== 'string' ||
    typeof descriptor.runtimeManifestDigest !== 'string' ||
    !isPlainObject(descriptor.fileIdentity) ||
    !isPlainObject(descriptor.support)
  ) {
    fail('RELEASE_PLATFORM_DESCRIPTOR_REJECTED', 'Artifact descriptor is invalid')
  }
  if (
    mode === 'release' &&
    (descriptor.evidenceClass !== 'actual_packaging' || descriptor.support.state !== 'Supported')
  ) {
    fail(
      'RELEASE_PLATFORM_DESCRIPTOR_REJECTED',
      'Release requires supported actual packaging evidence'
    )
  }
  return descriptor
}

function requireBinding(receipt, descriptor, code) {
  if (
    !isPlainObject(receipt) ||
    receipt.descriptorDigest !== descriptor.descriptorDigest ||
    canonicalJson(receipt.fileIdentity) !== canonicalJson(descriptor.fileIdentity)
  ) {
    fail(code, 'Release platform evidence binding drifted')
  }
  return receipt
}

function requireCollectedEvidence(receipt, descriptor, expectedStatus, code) {
  if (
    !isPlainObject(receipt) ||
    !Number.isSafeInteger(receipt.collected) ||
    receipt.collected < 1 ||
    receipt.skipped !== 0 ||
    receipt.status !== expectedStatus
  ) {
    fail(code, 'Release platform evidence is incomplete')
  }
  return requireBinding(receipt, descriptor, code)
}

function requireAdapter(adapter) {
  exactKeys(
    adapter,
    ['confirmHandoff', 'launch', 'verifyPublisher'],
    'RELEASE_PLATFORM_ADAPTER_REJECTED',
    'Installer adapter'
  )
  for (const action of ['confirmHandoff', 'launch', 'verifyPublisher']) {
    if (typeof adapter[action] !== 'function' || adapter[action].length !== 1) {
      fail('RELEASE_PLATFORM_ADAPTER_REJECTED', 'Installer adapter contract is invalid')
    }
  }
  return adapter
}

function requireAdapterResult(result, mode) {
  const supported = isPlainObject(result) && result.status === 'Supported' && result.reason === null
  const developmentUnsupported =
    mode === 'development' &&
    isPlainObject(result) &&
    result.status === 'Unsupported' &&
    typeof result.reason === 'string' &&
    result.reason.length > 0
  if (!supported && !developmentUnsupported) {
    fail('RELEASE_PLATFORM_ADAPTER_REJECTED', 'Installer adapter did not verify handoff')
  }
  return result.status
}

async function runReleasePlatformStages(options, dependencies) {
  validateOptions(options)
  validateDependencies(dependencies)
  const { arch, descriptorOut, mode, offline, platform } = options
  const stageInput = Object.freeze({ arch, descriptorOut, mode, offline, platform })

  const lockReceipt = requireStatus(
    await dependencies.verifyLocks(stageInput),
    'Verified',
    'RELEASE_PLATFORM_LOCKS_REJECTED'
  )
  const assemblyReceipt = requireStatus(
    await dependencies.assembleRuntime({ ...stageInput, lockReceipt }),
    'Verified',
    'RELEASE_PLATFORM_ASSEMBLY_REJECTED'
  )
  const descriptor = validateDescriptor(
    await dependencies.packageArtifact({ ...stageInput, assemblyReceipt }),
    mode
  )
  if (assemblyReceipt.runtimeManifestDigest !== descriptor.runtimeManifestDigest) {
    fail('RELEASE_PLATFORM_DESCRIPTOR_REJECTED', 'Runtime manifest binding drifted')
  }

  const stageReceipt = requireBinding(
    await dependencies.stageInstall({ descriptor, mode }),
    descriptor,
    'RELEASE_PLATFORM_STAGE_REJECTED'
  )
  const artifact = await dependencies.consumeInstallToken({ descriptor, mode, stageReceipt })
  if (
    artifact === null ||
    typeof artifact !== 'object' ||
    !Object.isFrozen(artifact) ||
    Object.keys(artifact).length !== 0
  ) {
    fail('RELEASE_PLATFORM_GATE_REJECTED', 'Installer Gate artifact is not opaque')
  }

  const adapter = requireAdapter(
    await dependencies.createAdapter({
      adapterId: descriptor.adapterId,
      arch: descriptor.arch,
      descriptor,
      platform: descriptor.platform
    })
  )
  const adapterStatuses = [
    requireAdapterResult(await adapter.verifyPublisher(artifact), mode),
    requireAdapterResult(await adapter.launch(artifact), mode),
    requireAdapterResult(await adapter.confirmHandoff(artifact), mode)
  ]
  const adapterStatus = adapterStatuses.every((status) => status === 'Supported')
    ? 'Supported'
    : 'Unsupported'

  requireCollectedEvidence(
    await dependencies.verifyPackagedHostResources({
      descriptorDigest: descriptor.descriptorDigest,
      descriptorPath: descriptor.descriptorPath,
      fileIdentity: descriptor.fileIdentity,
      mode
    }),
    descriptor,
    'Verified',
    'RELEASE_PLATFORM_PACKAGED_E2E_REJECTED'
  )
  const upgradeReceipt = requireCollectedEvidence(
    await dependencies.verifyUpgrade({
      descriptorDigest: descriptor.descriptorDigest,
      descriptorPath: descriptor.descriptorPath,
      fileIdentity: descriptor.fileIdentity,
      mode
    }),
    descriptor,
    'Verified',
    'RELEASE_PLATFORM_UPGRADE_REJECTED'
  )
  const expectedUpgradeEvidence = mode === 'release' ? 'release_pair' : 'development_fixture'
  if (upgradeReceipt.evidenceClass !== expectedUpgradeEvidence) {
    fail('RELEASE_PLATFORM_UPGRADE_REJECTED', 'Upgrade evidence class is invalid')
  }

  requireCollectedEvidence(
    await dependencies.releaseGate({
      descriptorDigest: descriptor.descriptorDigest,
      descriptorPath: descriptor.descriptorPath,
      fileIdentity: descriptor.fileIdentity,
      mode
    }),
    descriptor,
    mode === 'release' ? 'Verified' : 'DevelopmentOnly',
    'RELEASE_PLATFORM_GATE_REJECTED'
  )

  return Object.freeze({
    adapterStatus,
    descriptorDigest: descriptor.descriptorDigest,
    descriptorPath: descriptor.descriptorPath,
    evidenceClass: mode === 'release' ? 'release' : 'development_only',
    releaseEligible: mode === 'release',
    status: mode === 'release' ? 'Verified' : 'DevelopmentOnly'
  })
}

export async function runReleasePlatform(options, dependencies) {
  try {
    return await runReleasePlatformStages(options, dependencies)
  } finally {
    if (typeof dependencies?.cleanup === 'function') {
      await dependencies.cleanup()
    }
  }
}

export function parseArguments(argv) {
  if (!Array.isArray(argv)) {
    fail('RELEASE_PLATFORM_MODE_INVALID', 'Release platform arguments are invalid')
  }
  const parsed = {}
  const flags = new Map([
    ['--arch', 'arch'],
    ['--descriptor-out', 'descriptorOut'],
    ['--mode', 'mode'],
    ['--platform', 'platform']
  ])
  for (const argument of argv) {
    if (argument === '--offline') {
      if (parsed.offline === true) {
        fail('RELEASE_PLATFORM_MODE_INVALID', 'Offline argument is duplicated')
      }
      parsed.offline = true
      continue
    }
    if (typeof argument !== 'string' || !argument.includes('=')) {
      fail('RELEASE_PLATFORM_MODE_INVALID', 'Release platform argument is invalid')
    }
    const separator = argument.indexOf('=')
    const flag = argument.slice(0, separator)
    const value = argument.slice(separator + 1)
    const key = flags.get(flag)
    if (key === undefined || value.length === 0 || Object.hasOwn(parsed, key)) {
      fail('RELEASE_PLATFORM_MODE_INVALID', 'Release platform argument is invalid')
    }
    parsed[key] = value
  }
  return validateOptions(parsed)
}

export async function runProductionReleasePlatform(options) {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const plan = createReleasePlatformPlan(options, { repositoryRoot })
  const productionModule = await import('./release-platform-production.mjs')
  const dependencies = productionModule.createProductionReleasePlatformDependencies({
    options,
    plan
  })
  return runReleasePlatform(options, dependencies)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArguments(process.argv.slice(2))
    const result = await runProductionReleasePlatform(options)
    process.stdout.write(`${JSON.stringify(result)}\n`)
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'RELEASE_PLATFORM_FAILED', status: 'Fail' })}\n`
    )
    process.exitCode = 1
  }
}
