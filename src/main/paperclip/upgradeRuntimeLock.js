const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const GIT_IDENTITY_PATTERN = /^[a-f0-9]{40}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const FIRST_RELEASE_REASON = 'first_paperclip_release_no_prior_artifact'
const TARGETS = new Set(['darwin:x64', 'darwin:arm64', 'win32:x64', 'linux:x64', 'linux:arm64'])

export class UpgradeRuntimeLockError extends Error {
  constructor(message) {
    super(message)
    this.name = 'UpgradeRuntimeLockError'
    this.code = 'INVALID_UPGRADE_RUNTIME_LOCK'
  }
}

function fail(message) {
  throw new UpgradeRuntimeLockError(message)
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

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail(`${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(`${label} has unknown or missing fields`)
  }
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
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

function validateTarget(target) {
  exactKeys(target, ['arch', 'platform'], 'upgrade target')
  if (
    typeof target.arch !== 'string' ||
    typeof target.platform !== 'string' ||
    !TARGETS.has(`${target.platform}:${target.arch}`)
  ) {
    fail('Upgrade target is unsupported')
  }
}

function validatePositiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) fail(`${label} must be a positive integer`)
}

function validateRepositoryRelativePath(value, evidenceClass) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\\') ||
    value.startsWith('/') ||
    value.split('/').some((segment) => segment.length === 0 || segment === '.' || segment === '..')
  ) {
    fail('Acquisition path must be a canonical repository-relative path')
  }
  const requiredPrefix = evidenceClass === 'development_fixture' ? 'tests/fixtures/' : 'vendor/'
  if (!value.startsWith(requiredPrefix)) {
    fail(`Acquisition path must remain inside ${requiredPrefix}`)
  }
}

function validateRuntimeDescriptor(descriptor, evidenceClass, label) {
  exactKeys(
    descriptor,
    [
      'acquisition',
      'arch',
      'artifactDigest',
      'evidenceClass',
      'patchEpoch',
      'platform',
      'protocolVersion',
      'runtimeInputLockDigest',
      'runtimeManifestDigest',
      'schemaVersion',
      'sourceCommit',
      'sourceTree',
      'version'
    ],
    label
  )
  exactKeys(
    descriptor.acquisition,
    ['kind', 'repositoryRelativePath', 'sha256'],
    `${label} acquisition`
  )
  validateTarget({ arch: descriptor.arch, platform: descriptor.platform })
  validatePositiveInteger(descriptor.patchEpoch, `${label} patchEpoch`)
  validatePositiveInteger(descriptor.protocolVersion, `${label} protocolVersion`)
  validatePositiveInteger(descriptor.schemaVersion, `${label} schemaVersion`)
  if (descriptor.evidenceClass !== evidenceClass) {
    fail(`${label} evidence class is invalid`)
  }
  if (!SEMVER_PATTERN.test(descriptor.version)) fail(`${label} version is not exact semver`)
  if (!GIT_IDENTITY_PATTERN.test(descriptor.sourceCommit)) {
    fail(`${label} source commit is not immutable`)
  }
  if (!GIT_IDENTITY_PATTERN.test(descriptor.sourceTree)) {
    fail(`${label} source tree is not immutable`)
  }
  for (const [field, value] of [
    ['artifactDigest', descriptor.artifactDigest],
    ['runtimeInputLockDigest', descriptor.runtimeInputLockDigest],
    ['runtimeManifestDigest', descriptor.runtimeManifestDigest]
  ]) {
    if (!SHA256_PATTERN.test(value)) fail(`${label} ${field} is invalid`)
  }
  if (
    descriptor.acquisition.kind !== 'repo_content_addressed' ||
    !SHA256_PATTERN.test(descriptor.acquisition.sha256) ||
    descriptor.acquisition.sha256 !== descriptor.artifactDigest
  ) {
    fail(`${label} acquisition is not content-addressed to the artifact`)
  }
  validateRepositoryRelativePath(descriptor.acquisition.repositoryRelativePath, evidenceClass)
}

function validatePairTarget(pair) {
  for (const descriptor of [pair.oldRuntime, pair.newRuntime]) {
    if (descriptor.platform !== pair.target.platform || descriptor.arch !== pair.target.arch) {
      fail('Runtime descriptor target does not match pair target')
    }
  }
  if (canonicalJson(pair.oldRuntime) === canonicalJson(pair.newRuntime)) {
    fail('Old and new runtime descriptors must be different')
  }
}

function frozenClone(value) {
  return deepFreeze(structuredClone(value))
}

export function validateUpgradeRuntimeEntry(entry) {
  if (!isPlainObject(entry)) fail('Upgrade runtime entry must be an object')
  if (entry.status === 'unsupported') {
    exactKeys(
      entry,
      ['pairManifestVersion', 'reason', 'status', 'target'],
      'unsupported upgrade entry'
    )
    if (entry.pairManifestVersion !== 1 || entry.reason !== FIRST_RELEASE_REASON) {
      fail('Unsupported upgrade entry reason or version is invalid')
    }
    validateTarget(entry.target)
    return frozenClone(entry)
  }

  exactKeys(
    entry,
    ['newRuntime', 'oldRuntime', 'pairManifestVersion', 'status', 'target'],
    'release pair'
  )
  if (entry.pairManifestVersion !== 1 || entry.status !== 'release_pair') {
    fail('Release pair version or status is invalid')
  }
  validateTarget(entry.target)
  validateRuntimeDescriptor(entry.oldRuntime, 'release_artifact', 'old runtime')
  validateRuntimeDescriptor(entry.newRuntime, 'release_artifact', 'new runtime')
  validatePairTarget(entry)
  return frozenClone(entry)
}

export function validateDevelopmentFixturePair(fixture) {
  exactKeys(
    fixture,
    ['evidenceClass', 'fixtureId', 'fixtureSchemaVersion', 'newRuntime', 'oldRuntime', 'target'],
    'development fixture pair'
  )
  if (
    fixture.evidenceClass !== 'development_fixture' ||
    fixture.fixtureSchemaVersion !== 1 ||
    typeof fixture.fixtureId !== 'string' ||
    !/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/u.test(fixture.fixtureId)
  ) {
    fail('Development fixture identity is invalid')
  }
  validateTarget(fixture.target)
  validateRuntimeDescriptor(fixture.oldRuntime, 'development_fixture', 'old fixture runtime')
  validateRuntimeDescriptor(fixture.newRuntime, 'development_fixture', 'new fixture runtime')
  validatePairTarget(fixture)
  return frozenClone(fixture)
}

export function createUpgradeRuntimeAcquisitionPlan(entry) {
  const validated = validateUpgradeRuntimeEntry(entry)
  if (validated.status === 'unsupported') {
    return deepFreeze({
      reason: validated.reason,
      status: validated.status,
      target: structuredClone(validated.target)
    })
  }
  function acquisition(descriptor) {
    return Object.freeze({
      artifactDigest: descriptor.artifactDigest,
      kind: descriptor.acquisition.kind,
      repositoryRelativePath: descriptor.acquisition.repositoryRelativePath
    })
  }
  return deepFreeze({
    evidenceClass: 'release_pair',
    newRuntime: acquisition(validated.newRuntime),
    oldRuntime: acquisition(validated.oldRuntime),
    target: structuredClone(validated.target)
  })
}
