import crypto from 'node:crypto'
import path from 'node:path'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const SHA512_INTEGRITY_PATTERN = /^sha512-[A-Za-z0-9+/]{86}==$/
const EXACT_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/
const TOOLCHAIN_VERSION_PATTERN = /^\d+(?:\.\d+){2,3}$/
const GIT_COMMIT_PATTERN = /^[a-f0-9]{40}$/
const OPENPGP_FINGERPRINT_PATTERN = /^[A-F0-9]{40}$/
const NPM_KEY_ID_PATTERN = /^SHA256:[A-Za-z0-9+/]{43}=?$/
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})+(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const PLACEHOLDER_PATTERN = /^(?:exact|latest|unknown|tbd|todo|placeholder|none|null)$/i
const MUTABLE_URL_SEGMENT_PATTERN = /^(?:latest|main|master|head|stable|current|download)$/i
const WINDOWS_HELPER_SOURCE_PATH = 'native/paperclip-job-object-helper/main.cc'

export const RUNTIME_TARGETS = Object.freeze([
  Object.freeze({ platform: 'darwin', arch: 'x64' }),
  Object.freeze({ platform: 'darwin', arch: 'arm64' }),
  Object.freeze({ platform: 'win32', arch: 'x64' }),
  Object.freeze({ platform: 'linux', arch: 'x64' }),
  Object.freeze({ platform: 'linux', arch: 'arm64' })
])

const ROOT_KEYS = Object.freeze([
  'schemaVersion',
  'sourceLockDigest',
  'platforms',
  'coreExecutablePlugins'
])
const PLATFORM_KEYS = Object.freeze(['platform', 'arch', 'node', 'pnpm', 'postgres', 'processTree'])
const NODE_KEYS = Object.freeze(['version', 'artifact', 'url', 'sha256', 'signature', 'publisher'])
const PNPM_KEYS = Object.freeze([
  'version',
  'artifact',
  'url',
  'sha256',
  'integrity',
  'publisher',
  'registrySignature'
])
const POSTGRES_KEYS = Object.freeze([
  'packageName',
  'packageVersion',
  'url',
  'sha256',
  'publisher',
  'registrySignature'
])
const NODE_SIGNATURE_KEYS = Object.freeze([
  'kind',
  'checksumsUrl',
  'checksumsSha256',
  'url',
  'sha256',
  'signerFingerprint',
  'keyring'
])
const NODE_KEYRING_KEYS = Object.freeze(['repository', 'commit', 'path', 'sha256'])
const NPM_REGISTRY_SIGNATURE_KEYS = Object.freeze([
  'kind',
  'metadataUrl',
  'metadataSha256',
  'signature',
  'keyId',
  'publicKey',
  'publicKeySha256'
])
const UNIX_PROCESS_TREE_KEYS = Object.freeze(['implementation', 'supervisor'])
const WINDOWS_PROCESS_TREE_KEYS = Object.freeze(['implementation', 'helper'])
const WINDOWS_HELPER_BASE_KEYS = Object.freeze([
  'state',
  'source',
  'protocolVersion',
  'buildToolchain',
  'candidatePolicy'
])
const WINDOWS_HELPER_SOURCE_KEYS = Object.freeze(['path', 'sha256', 'provenance'])
const WINDOWS_BUILD_TOOLCHAIN_KEYS = Object.freeze([
  'target',
  'runnerImage',
  'compiler',
  'windowsSdk'
])
const WINDOWS_RUNNER_IMAGE_KEYS = Object.freeze([
  'repository',
  'tag',
  'commit',
  'imageVersion',
  'manifestPath',
  'manifestSha256'
])
const WINDOWS_COMPILER_KEYS = Object.freeze(['family', 'componentId', 'version'])
const WINDOWS_SDK_KEYS = Object.freeze(['componentId', 'version', 'packageVersion'])
const WINDOWS_CANDIDATE_POLICY_KEYS = Object.freeze([
  'authenticodeRequired',
  'timestampRequired',
  'immutablePublishRequired'
])
const WINDOWS_FINAL_ARTIFACT_KEYS = Object.freeze([
  'url',
  'sha256',
  'abi',
  'peMachine',
  'publisher',
  'publisherThumbprint',
  'signatureStatus',
  'timestamp',
  'immutableIdentity',
  'license',
  'candidateVerificationSha256'
])
const WINDOWS_LICENSE_KEYS = Object.freeze(['spdx', 'noticeSha256'])

class RuntimeInputLockError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RuntimeInputLockError'
    this.code = code
  }
}

function fail(code, message) {
  throw new RuntimeInputLockError(code, message)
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

function assertExactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} has unknown or missing fields`)
  }
}

function assertSha256(value, label) {
  if (typeof value !== 'string' || !SHA256_PATTERN.test(value) || /^0+$/.test(value)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an exact SHA-256`)
  }
}

function assertExactVersion(value, label, pattern = EXACT_VERSION_PATTERN) {
  if (
    typeof value !== 'string' ||
    !pattern.test(value) ||
    PLACEHOLDER_PATTERN.test(value) ||
    /[<>=^~*xX\s]/.test(value)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an exact version`)
  }
}

function assertPublisher(value, label) {
  if (
    typeof value !== 'string' ||
    value !== value.trim() ||
    value.length < 8 ||
    value.length > 256 ||
    PLACEHOLDER_PATTERN.test(value)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be a verified publisher identity`)
  }
}

function assertClosedString(value, label, minimumLength = 1) {
  if (
    typeof value !== 'string' ||
    value !== value.trim() ||
    value.length < minimumLength ||
    value.length > 8192 ||
    PLACEHOLDER_PATTERN.test(value)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an exact non-placeholder string`)
  }
}

function assertRepositoryRelativePath(value, label) {
  assertClosedString(value, label)
  if (
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    path.posix.normalize(value) !== value ||
    value === '.' ||
    value.startsWith('../')
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be a normalized repository-relative path`)
  }
}

function assertPinnedRepository(value, label, expected) {
  if (value !== expected) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must equal ${expected}`)
  }
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an HTTPS Git repository`)
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    !parsed.pathname.endsWith('.git')
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an HTTPS Git repository`)
  }
}

function parseImmutableUrl(value, label, version) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an immutable HTTPS URL`)
  }
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an immutable HTTPS URL`)
  }
  const segments = parsed.pathname.split('/').filter(Boolean)
  const basename = segments.at(-1) ?? ''
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.hostname.length === 0 ||
    segments.length < 2 ||
    segments.some((segment) => MUTABLE_URL_SEGMENT_PATTERN.test(segment)) ||
    !basename.includes('.') ||
    !parsed.pathname.includes(version)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must be an immutable HTTPS URL`)
  }
  return parsed
}

function validateNode(node, targetLabel) {
  assertExactKeys(node, NODE_KEYS, `${targetLabel}.node`)
  assertExactVersion(node.version, `${targetLabel}.node.version`)
  const artifactUrl = parseImmutableUrl(node.url, `${targetLabel}.node.url`, node.version)
  if (node.artifact !== path.posix.basename(artifactUrl.pathname)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.node.artifact is not exact`)
  }
  assertSha256(node.sha256, `${targetLabel}.node.sha256`)
  validateNodeSignature(node.signature, `${targetLabel}.node.signature`, node.version)
  assertPublisher(node.publisher, `${targetLabel}.node.publisher`)
}

function validateNodeSignature(signature, label, nodeVersion) {
  assertExactKeys(signature, NODE_SIGNATURE_KEYS, label)
  if (signature.kind !== 'openpgp-detached') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.kind must be openpgp-detached`)
  }
  const checksumsUrl = parseImmutableUrl(
    signature.checksumsUrl,
    `${label}.checksumsUrl`,
    nodeVersion
  )
  const signatureUrl = parseImmutableUrl(signature.url, `${label}.url`, nodeVersion)
  if (signatureUrl.pathname !== `${checksumsUrl.pathname}.sig`) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.url must sign the exact checksum bytes`)
  }
  assertSha256(signature.checksumsSha256, `${label}.checksumsSha256`)
  assertSha256(signature.sha256, `${label}.sha256`)
  if (!OPENPGP_FINGERPRINT_PATTERN.test(signature.signerFingerprint)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.signerFingerprint must be exact`)
  }
  assertExactKeys(signature.keyring, NODE_KEYRING_KEYS, `${label}.keyring`)
  assertPinnedRepository(
    signature.keyring.repository,
    `${label}.keyring.repository`,
    'https://github.com/nodejs/release-keys.git'
  )
  if (!GIT_COMMIT_PATTERN.test(signature.keyring.commit)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.keyring.commit must be an exact commit`)
  }
  assertRepositoryRelativePath(signature.keyring.path, `${label}.keyring.path`)
  assertSha256(signature.keyring.sha256, `${label}.keyring.sha256`)
}

function validateRegistrySignature(signature, label, packageVersion) {
  assertExactKeys(signature, NPM_REGISTRY_SIGNATURE_KEYS, label)
  if (signature.kind !== 'npm-registry-ecdsa') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.kind must be npm-registry-ecdsa`)
  }
  parseImmutableUrl(signature.metadataUrl, `${label}.metadataUrl`, packageVersion)
  assertSha256(signature.metadataSha256, `${label}.metadataSha256`)
  if (
    typeof signature.signature !== 'string' ||
    signature.signature.length < 40 ||
    !BASE64_PATTERN.test(signature.signature)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.signature must be exact base64`)
  }
  if (typeof signature.keyId !== 'string' || !NPM_KEY_ID_PATTERN.test(signature.keyId)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.keyId must be an exact registry key ID`)
  }
  if (
    typeof signature.publicKey !== 'string' ||
    !/^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/.test(
      signature.publicKey
    )
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.publicKey must be exact PEM bytes`)
  }
  assertSha256(signature.publicKeySha256, `${label}.publicKeySha256`)
  const actualPublicKeySha256 = crypto
    .createHash('sha256')
    .update(signature.publicKey)
    .digest('hex')
  if (actualPublicKeySha256 !== signature.publicKeySha256) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.publicKeySha256 does not bind publicKey`)
  }
}

function validatePnpm(pnpm, targetLabel) {
  assertExactKeys(pnpm, PNPM_KEYS, `${targetLabel}.pnpm`)
  if (pnpm.version !== '9.15.4') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.pnpm.version must equal 9.15.4`)
  }
  assertExactVersion(pnpm.version, `${targetLabel}.pnpm.version`)
  const parsed = parseImmutableUrl(pnpm.url, `${targetLabel}.pnpm.url`, pnpm.version)
  if (
    typeof pnpm.artifact !== 'string' ||
    pnpm.artifact !== path.posix.basename(parsed.pathname) ||
    pnpm.artifact !== `pnpm-${pnpm.version}.tgz`
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.pnpm.artifact is not exact`)
  }
  assertSha256(pnpm.sha256, `${targetLabel}.pnpm.sha256`)
  if (typeof pnpm.integrity !== 'string' || !SHA512_INTEGRITY_PATTERN.test(pnpm.integrity)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.pnpm.integrity is not exact`)
  }
  assertPublisher(pnpm.publisher, `${targetLabel}.pnpm.publisher`)
  validateRegistrySignature(
    pnpm.registrySignature,
    `${targetLabel}.pnpm.registrySignature`,
    pnpm.version
  )
}

function validatePostgres(postgres, targetLabel) {
  assertExactKeys(postgres, POSTGRES_KEYS, `${targetLabel}.postgres`)
  const target = targetLabel.replace('runtime target ', '')
  const postgresPackageTarget = target === 'win32-x64' ? 'windows-x64' : target
  const allowedPackageNames =
    target === 'win32-x64'
      ? new Set(['@embedded-postgres/windows-x64', '@embedded-postgres/win-x64'])
      : new Set([`@embedded-postgres/${postgresPackageTarget}`])
  if (!allowedPackageNames.has(postgres.packageName)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.postgres.packageName is not exact`)
  }
  assertExactVersion(postgres.packageVersion, `${targetLabel}.postgres.packageVersion`)
  const artifactUrl = parseImmutableUrl(
    postgres.url,
    `${targetLabel}.postgres.url`,
    postgres.packageVersion
  )
  const lockedPackageTarget = postgres.packageName.slice('@embedded-postgres/'.length)
  const postgresArtifact = path.posix.basename(artifactUrl.pathname)
  if (
    !artifactUrl.pathname.includes(lockedPackageTarget) ||
    !postgresArtifact.includes(postgres.packageVersion) ||
    !/\.(?:tgz|tar\.gz|zip)$/.test(postgresArtifact)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.postgres.url artifact is not exact`)
  }
  assertSha256(postgres.sha256, `${targetLabel}.postgres.sha256`)
  assertPublisher(postgres.publisher, `${targetLabel}.postgres.publisher`)
  validateRegistrySignature(
    postgres.registrySignature,
    `${targetLabel}.postgres.registrySignature`,
    postgres.packageVersion
  )
}

function validateWindowsSource(source, label) {
  assertExactKeys(source, WINDOWS_HELPER_SOURCE_KEYS, label)
  if (source.path !== WINDOWS_HELPER_SOURCE_PATH) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.path must be the reviewed helper source`)
  }
  assertSha256(source.sha256, `${label}.sha256`)
  if (source.provenance !== 'repository-reviewed-source') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.provenance is not closed`)
  }
}

function validateWindowsBuildToolchain(buildToolchain, label) {
  assertExactKeys(buildToolchain, WINDOWS_BUILD_TOOLCHAIN_KEYS, label)
  if (buildToolchain.target !== 'x64-pc-windows-msvc') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.target must be x64-pc-windows-msvc`)
  }
  assertExactKeys(buildToolchain.runnerImage, WINDOWS_RUNNER_IMAGE_KEYS, `${label}.runnerImage`)
  assertPinnedRepository(
    buildToolchain.runnerImage.repository,
    `${label}.runnerImage.repository`,
    'https://github.com/actions/runner-images.git'
  )
  if (!/^win25\/\d{8}\.\d{3}$/.test(buildToolchain.runnerImage.tag)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.runnerImage.tag is not exact`)
  }
  if (!GIT_COMMIT_PATTERN.test(buildToolchain.runnerImage.commit)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.runnerImage.commit must be an exact commit`)
  }
  if (!/^\d{8}\.\d{3}\.\d+$/.test(buildToolchain.runnerImage.imageVersion)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.runnerImage.imageVersion is not exact`)
  }
  if (buildToolchain.runnerImage.manifestPath !== 'images/windows/Windows2025-Readme.md') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.runnerImage.manifestPath is not exact`)
  }
  assertSha256(buildToolchain.runnerImage.manifestSha256, `${label}.runnerImage.manifestSha256`)
  assertExactKeys(buildToolchain.compiler, WINDOWS_COMPILER_KEYS, `${label}.compiler`)
  if (buildToolchain.compiler.family !== 'msvc') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.compiler.family must be msvc`)
  }
  if (buildToolchain.compiler.componentId !== 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.compiler.componentId is not exact`)
  }
  assertExactVersion(
    buildToolchain.compiler.version,
    `${label}.compiler.version`,
    TOOLCHAIN_VERSION_PATTERN
  )

  assertExactKeys(buildToolchain.windowsSdk, WINDOWS_SDK_KEYS, `${label}.windowsSdk`)
  if (
    buildToolchain.windowsSdk.componentId !== 'Microsoft.VisualStudio.Component.Windows11SDK.26100'
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.windowsSdk.componentId is not exact`)
  }
  assertExactVersion(
    buildToolchain.windowsSdk.version,
    `${label}.windowsSdk.version`,
    TOOLCHAIN_VERSION_PATTERN
  )
  assertExactVersion(
    buildToolchain.windowsSdk.packageVersion,
    `${label}.windowsSdk.packageVersion`,
    TOOLCHAIN_VERSION_PATTERN
  )
}

function validateCandidatePolicy(policy, label) {
  assertExactKeys(policy, WINDOWS_CANDIDATE_POLICY_KEYS, label)
  for (const key of WINDOWS_CANDIDATE_POLICY_KEYS) {
    if (policy[key] !== true) {
      fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.${key} must remain enabled`)
    }
  }
}

function validateFinalWindowsArtifact(artifact, label) {
  assertExactKeys(artifact, WINDOWS_FINAL_ARTIFACT_KEYS, label)
  const artifactUrl = parseImmutableUrl(artifact.url, `${label}.url`, artifact.sha256)
  assertSha256(artifact.sha256, `${label}.sha256`)
  if (!artifactUrl.pathname.includes(artifact.sha256)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.url must be digest-addressed`)
  }
  if (artifact.abi !== 'x64-pc-windows-msvc' || artifact.peMachine !== 'AMD64') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label} must bind the x64 Windows ABI`)
  }
  assertPublisher(artifact.publisher, `${label}.publisher`)
  if (
    typeof artifact.publisherThumbprint !== 'string' ||
    !/^(?:[A-F0-9]{40}|[a-f0-9]{64})$/.test(artifact.publisherThumbprint)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.publisherThumbprint is invalid`)
  }
  if (artifact.signatureStatus !== 'valid') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.signatureStatus must be valid`)
  }
  if (typeof artifact.timestamp !== 'string' || Number.isNaN(Date.parse(artifact.timestamp))) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.timestamp is invalid`)
  }
  if (
    typeof artifact.immutableIdentity !== 'string' ||
    artifact.immutableIdentity.length < 16 ||
    PLACEHOLDER_PATTERN.test(artifact.immutableIdentity)
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.immutableIdentity is invalid`)
  }
  assertExactKeys(artifact.license, WINDOWS_LICENSE_KEYS, `${label}.license`)
  if (artifact.license.spdx !== 'MIT') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${label}.license.spdx must be MIT`)
  }
  assertSha256(artifact.license.noticeSha256, `${label}.license.noticeSha256`)
  assertSha256(artifact.candidateVerificationSha256, `${label}.candidateVerificationSha256`)
}

function validateWindowsProcessTree(processTree, targetLabel) {
  assertExactKeys(processTree, WINDOWS_PROCESS_TREE_KEYS, `${targetLabel}.processTree`)
  if (processTree.implementation !== 'windows-job-object-helper') {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.processTree implementation is invalid`)
  }
  const helper = processTree.helper
  if (!isPlainObject(helper) || !['unfinalized', 'finalized'].includes(helper.state)) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.processTree.helper state is invalid`)
  }
  const expectedKeys =
    helper.state === 'finalized'
      ? [...WINDOWS_HELPER_BASE_KEYS, 'artifact']
      : WINDOWS_HELPER_BASE_KEYS
  assertExactKeys(helper, expectedKeys, `${targetLabel}.processTree.helper`)
  validateWindowsSource(helper.source, `${targetLabel}.processTree.helper.source`)
  if (helper.protocolVersion !== 1) {
    fail(
      'INVALID_RUNTIME_INPUT_LOCK',
      `${targetLabel}.processTree.helper.protocolVersion is invalid`
    )
  }
  validateWindowsBuildToolchain(
    helper.buildToolchain,
    `${targetLabel}.processTree.helper.buildToolchain`
  )
  validateCandidatePolicy(
    helper.candidatePolicy,
    `${targetLabel}.processTree.helper.candidatePolicy`
  )
  if (helper.state === 'finalized') {
    validateFinalWindowsArtifact(helper.artifact, `${targetLabel}.processTree.helper.artifact`)
  }
}

function validateUnixProcessTree(processTree, targetLabel) {
  assertExactKeys(processTree, UNIX_PROCESS_TREE_KEYS, `${targetLabel}.processTree`)
  if (
    processTree.implementation !== 'unix-process-group' ||
    processTree.supervisor !== 'private-node-supervisor-v1'
  ) {
    fail('INVALID_RUNTIME_INPUT_LOCK', `${targetLabel}.processTree is not the private supervisor`)
  }
}

function targetKey(target) {
  return `${target.platform}-${target.arch}`
}

function validateTargetSet(platforms) {
  if (!Array.isArray(platforms) || platforms.length !== RUNTIME_TARGETS.length) {
    fail('RUNTIME_TARGET_SET_MISMATCH', 'Runtime input lock target set is incomplete')
  }
  const actual = platforms.map((record) =>
    isPlainObject(record) && typeof record.platform === 'string' && typeof record.arch === 'string'
      ? targetKey(record)
      : 'invalid'
  )
  const expected = RUNTIME_TARGETS.map(targetKey)
  if (
    new Set(actual).size !== actual.length ||
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail('RUNTIME_TARGET_SET_MISMATCH', 'Runtime input lock target set or order drifted')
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
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return JSON.stringify(value)
  }
  fail('INVALID_RUNTIME_INPUT_LOCK', 'Runtime input lock is not canonical JSON')
}

export function validateRuntimeInputLock(lock) {
  assertExactKeys(lock, ROOT_KEYS, 'runtime input lock')
  if (lock.schemaVersion !== 1) {
    fail('INVALID_RUNTIME_INPUT_LOCK', 'Runtime input lock schemaVersion must equal 1')
  }
  assertSha256(lock.sourceLockDigest, 'runtime input lock sourceLockDigest')
  if (!Array.isArray(lock.coreExecutablePlugins) || lock.coreExecutablePlugins.length !== 0) {
    fail(
      'INVALID_RUNTIME_INPUT_LOCK',
      'Runtime input lock executable plugin closure must equal the source-lock allowlist'
    )
  }
  validateTargetSet(lock.platforms)

  for (const platformInput of lock.platforms) {
    assertExactKeys(platformInput, PLATFORM_KEYS, `runtime target ${targetKey(platformInput)}`)
    const label = `runtime target ${targetKey(platformInput)}`
    validateNode(platformInput.node, label)
    validatePnpm(platformInput.pnpm, label)
    validatePostgres(platformInput.postgres, label)
    if (platformInput.platform === 'win32') {
      validateWindowsProcessTree(platformInput.processTree, label)
    } else {
      validateUnixProcessTree(platformInput.processTree, label)
    }
  }

  return JSON.parse(canonicalJson(lock))
}

export function canonicalRuntimeInputLockDigest(lock) {
  validateRuntimeInputLock(lock)
  return crypto.createHash('sha256').update(canonicalJson(lock)).digest('hex')
}

export function selectRuntimeInput(lock, target) {
  if (!isPlainObject(target) || Object.keys(target).length !== 2) {
    fail('UNSUPPORTED_RUNTIME_TARGET', 'Runtime target selector is invalid')
  }
  const supported = RUNTIME_TARGETS.some(
    (candidate) => candidate.platform === target.platform && candidate.arch === target.arch
  )
  if (!supported) {
    fail('UNSUPPORTED_RUNTIME_TARGET', 'Runtime target is not supported by this lock')
  }
  const validated = validateRuntimeInputLock(lock)
  return validated.platforms.find(
    (candidate) => candidate.platform === target.platform && candidate.arch === target.arch
  )
}
