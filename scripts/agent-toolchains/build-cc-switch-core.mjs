import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const GIT_OBJECT_PATTERN = /^[a-f0-9]{40}$/u
const IDENTIFIER_PATTERN = /^[a-z][a-z0-9-]{0,63}$/u
const currentFile = fileURLToPath(import.meta.url)
const defaultRepositoryRoot = path.resolve(path.dirname(currentFile), '../..')
const PLATFORM_TARGETS = Object.freeze({
  'darwin-arm64': Object.freeze({
    cargoTarget: 'aarch64-apple-darwin',
    executable: 'githave-cc-switch-core',
    format: 'macho',
    architecture: 'arm64'
  }),
  'darwin-x64': Object.freeze({
    cargoTarget: 'x86_64-apple-darwin',
    executable: 'githave-cc-switch-core',
    format: 'macho',
    architecture: 'x64'
  }),
  'win32-arm64': Object.freeze({
    cargoTarget: 'aarch64-pc-windows-msvc',
    executable: 'githave-cc-switch-core.exe',
    format: 'pe',
    architecture: 'arm64'
  }),
  'win32-x64': Object.freeze({
    cargoTarget: 'x86_64-pc-windows-msvc',
    executable: 'githave-cc-switch-core.exe',
    format: 'pe',
    architecture: 'x64'
  })
})

export class CcSwitchCoreBuildError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CcSwitchCoreBuildError'
    this.code = code
  }
}

function fail(code, message) {
  throw new CcSwitchCoreBuildError(code, message)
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
  if (!isPlainObject(value)) fail('CC_SWITCH_CORE_LOCK_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', `${label} has unknown or missing fields`)
  }
}

function exactBundleKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('CC_SWITCH_CORE_BUNDLE_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', `${label} has unknown or missing fields`)
  }
}

function validateRelativePath(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    path.posix.normalize(value) !== value ||
    value === '..' ||
    value.startsWith('../')
  ) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', `${label} must be a normalized relative path`)
  }
}

function validateSha256(value, label) {
  if (typeof value !== 'string' || !SHA256_PATTERN.test(value)) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', `${label} must be a SHA-256 digest`)
  }
}

function validateImmutableArchiveOrigin(value, commit) {
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Archive origin must be an immutable HTTPS URL')
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.hash !== '' ||
    !parsed.pathname.endsWith(`/${commit}`) ||
    /(?:^|[/.@_-])(?:latest|main|master|head)(?:$|[/.@_-])/iu.test(parsed.pathname)
  ) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Archive origin must end in the fixed commit')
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

function digestBuffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function digestFile(filePath) {
  const stat = fs.lstatSync(filePath)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    fail('CC_SWITCH_CORE_SOURCE_INVALID', 'Build input is not a safe regular file')
  }
  return { sha256: digestBuffer(fs.readFileSync(filePath)), byteLength: stat.size }
}

function readSafeJson(filePath, code = 'CC_SWITCH_CORE_BUNDLE_INVALID') {
  let identity
  try {
    identity = digestFile(filePath)
    return { identity, value: JSON.parse(fs.readFileSync(filePath, 'utf8')) }
  } catch (error) {
    if (error instanceof CcSwitchCoreBuildError) throw error
    fail(code, 'CC Switch Core JSON evidence is unavailable')
  }
}

function frozenClone(value) {
  const clone = structuredClone(value)
  const freeze = (entry) => {
    if (entry === null || typeof entry !== 'object' || Object.isFrozen(entry)) return entry
    for (const child of Object.values(entry)) freeze(child)
    return Object.freeze(entry)
  }
  return freeze(clone)
}

export function resolveCcSwitchCorePlatformId({
  platform = process.platform,
  arch = process.arch
} = {}) {
  const platformId = `${platform}-${arch}`
  if (!Object.hasOwn(PLATFORM_TARGETS, platformId)) {
    fail(
      'CC_SWITCH_CORE_PLATFORM_UNSUPPORTED',
      'CC Switch Core supports only macOS and Windows on arm64 or x64'
    )
  }
  return platformId
}

export function validateCcSwitchCoreLock(raw) {
  exactKeys(
    raw,
    ['schemaVersion', 'coreVersion', 'upstream', 'toolchain', 'wrapper', 'build', 'output'],
    'lock'
  )
  if (raw.schemaVersion !== 2 || raw.coreVersion !== '1.0.0') {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Unsupported CC Switch Core lock schema')
  }
  exactKeys(
    raw.upstream,
    [
      'repository',
      'archiveOrigin',
      'archiveByteLength',
      'archiveSha256',
      'tag',
      'tagObject',
      'commit',
      'tree',
      'license',
      'buildInputs'
    ],
    'upstream'
  )
  if (
    raw.upstream.repository !== 'https://github.com/farion1231/cc-switch.git' ||
    raw.upstream.tag !== 'v3.20.0' ||
    !GIT_OBJECT_PATTERN.test(raw.upstream.tagObject) ||
    !GIT_OBJECT_PATTERN.test(raw.upstream.commit) ||
    !GIT_OBJECT_PATTERN.test(raw.upstream.tree) ||
    !Number.isSafeInteger(raw.upstream.archiveByteLength) ||
    raw.upstream.archiveByteLength < 1
  ) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Upstream identity is not fixed')
  }
  validateImmutableArchiveOrigin(raw.upstream.archiveOrigin, raw.upstream.commit)
  validateSha256(raw.upstream.archiveSha256, 'Archive digest')
  exactKeys(raw.upstream.license, ['spdx', 'path', 'sha256'], 'license')
  if (raw.upstream.license.spdx !== 'MIT')
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'License must remain MIT')
  validateRelativePath(raw.upstream.license.path, 'License path')
  validateSha256(raw.upstream.license.sha256, 'License digest')
  if (!Array.isArray(raw.upstream.buildInputs) || raw.upstream.buildInputs.length !== 4) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Exactly four upstream build inputs are required')
  }
  const inputPaths = new Set()
  for (const input of raw.upstream.buildInputs) {
    exactKeys(input, ['path', 'sha256'], 'build input')
    validateRelativePath(input.path, 'Build input path')
    validateSha256(input.sha256, 'Build input digest')
    if (inputPaths.has(input.path))
      fail('CC_SWITCH_CORE_LOCK_INVALID', 'Build input paths must be unique')
    inputPaths.add(input.path)
  }
  if (
    ![
      raw.upstream.license.path,
      'src-tauri/Cargo.lock',
      'src-tauri/Cargo.toml',
      'rust-toolchain.toml',
      'pnpm-lock.yaml'
    ].every((entry) => entry === raw.upstream.license.path || inputPaths.has(entry))
  ) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Required build input is missing')
  }
  exactKeys(raw.toolchain, ['rustVersion', 'targets'], 'toolchain')
  if (raw.toolchain.rustVersion !== '1.95.0') {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Rust toolchain must remain exactly pinned')
  }
  exactKeys(raw.toolchain.targets, Object.keys(PLATFORM_TARGETS), 'toolchain targets')
  for (const [platformId, expected] of Object.entries(PLATFORM_TARGETS)) {
    const target = raw.toolchain.targets[platformId]
    exactKeys(target, ['cargoTarget', 'executable'], `toolchain target ${platformId}`)
    if (target.cargoTarget !== expected.cargoTarget || target.executable !== expected.executable) {
      fail('CC_SWITCH_CORE_LOCK_INVALID', `Toolchain target ${platformId} drifted`)
    }
  }
  exactKeys(
    raw.wrapper,
    ['path', 'sha256', 'byteLength', 'binaryName', 'commandSchemaVersion'],
    'wrapper'
  )
  validateRelativePath(raw.wrapper.path, 'Wrapper path')
  validateSha256(raw.wrapper.sha256, 'Wrapper digest')
  if (
    !Number.isSafeInteger(raw.wrapper.byteLength) ||
    raw.wrapper.byteLength < 1 ||
    !IDENTIFIER_PATTERN.test(raw.wrapper.binaryName) ||
    raw.wrapper.commandSchemaVersion !== 1
  ) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Wrapper identity is invalid')
  }
  exactKeys(raw.build, ['manifestPath', 'lockPath', 'profile', 'cargoArgs'], 'build')
  validateRelativePath(raw.build.manifestPath, 'Cargo manifest path')
  validateRelativePath(raw.build.lockPath, 'Cargo lock path')
  const expectedArgs = ['build', '--release', '--locked', '--offline']
  if (
    raw.build.profile !== 'release' ||
    canonicalJson(raw.build.cargoArgs) !== canonicalJson(expectedArgs)
  ) {
    fail('CC_SWITCH_CORE_LOCK_INVALID', 'Cargo build command drifted')
  }
  exactKeys(raw.output, ['manifest', 'sbom', 'license', 'notices'], 'output')
  for (const [name, value] of Object.entries(raw.output)) {
    if (typeof value !== 'string' || value.length === 0 || path.posix.basename(value) !== value) {
      fail('CC_SWITCH_CORE_LOCK_INVALID', `Output ${name} is invalid`)
    }
  }
  return frozenClone(raw)
}

export function loadCcSwitchCoreLock({ repositoryRoot = defaultRepositoryRoot, lockPath } = {}) {
  const resolved = lockPath ?? path.join(repositoryRoot, 'config/cc-switch-core.lock.json')
  return validateCcSwitchCoreLock(JSON.parse(fs.readFileSync(resolved, 'utf8')))
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true
  })
  if (result.error !== undefined || result.status !== 0) {
    const diagnostic = [result.error?.message, result.stderr, result.stdout]
      .filter((entry) => typeof entry === 'string' && entry.trim().length > 0)
      .join('\n')
      .slice(-4096)
      .trim()
    fail(
      options.code ?? 'CC_SWITCH_CORE_BUILD_FAILED',
      `${options.label ?? 'Command'} failed${diagnostic.length > 0 ? `: ${diagnostic}` : ''}`
    )
  }
  return result.stdout.trim()
}

function assertSafeAbsoluteDirectory(value, label) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value === path.parse(value).root) {
    fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', `${label} must be a non-root absolute path`)
  }
  return path.resolve(value)
}

export function verifyCcSwitchSource({
  sourceRoot,
  repositoryRoot = defaultRepositoryRoot,
  lock
} = {}) {
  const validatedLock = lock ?? loadCcSwitchCoreLock({ repositoryRoot })
  const root = assertSafeAbsoluteDirectory(sourceRoot, 'Source root')
  const stat = fs.lstatSync(root)
  if (!stat.isDirectory() || stat.isSymbolicLink())
    fail('CC_SWITCH_CORE_SOURCE_INVALID', 'Source root must be a real directory')
  const commit = run('git', ['-C', root, 'rev-parse', 'HEAD'], {
    code: 'CC_SWITCH_CORE_SOURCE_INVALID',
    label: 'Git commit verification'
  })
  const tree = run('git', ['-C', root, 'rev-parse', 'HEAD^{tree}'], {
    code: 'CC_SWITCH_CORE_SOURCE_INVALID',
    label: 'Git tree verification'
  })
  if (commit !== validatedLock.upstream.commit || tree !== validatedLock.upstream.tree) {
    fail('CC_SWITCH_CORE_SOURCE_INVALID', 'CC Switch source identity drifted')
  }
  const observed = []
  for (const input of [validatedLock.upstream.license, ...validatedLock.upstream.buildInputs]) {
    const identity = digestFile(path.join(root, input.path))
    if (identity.sha256 !== input.sha256)
      fail('CC_SWITCH_CORE_SOURCE_INVALID', `CC Switch source input drifted: ${input.path}`)
    observed.push({ path: input.path, ...identity })
  }
  const wrapperIdentity = digestFile(path.join(repositoryRoot, validatedLock.wrapper.path))
  if (
    wrapperIdentity.sha256 !== validatedLock.wrapper.sha256 ||
    wrapperIdentity.byteLength !== validatedLock.wrapper.byteLength
  ) {
    fail('CC_SWITCH_CORE_SOURCE_INVALID', 'GitHave Core wrapper drifted')
  }
  return frozenClone({ commit, tree, inputs: observed, wrapper: wrapperIdentity })
}

export function verifyCcSwitchCoreBundle({
  bundleRoot,
  repositoryRoot = defaultRepositoryRoot,
  lockPath,
  platformId = resolveCcSwitchCorePlatformId()
} = {}) {
  const lock = loadCcSwitchCoreLock({ repositoryRoot, lockPath })
  const target = lock.toolchain.targets[platformId]
  if (target === undefined)
    fail('CC_SWITCH_CORE_PLATFORM_UNSUPPORTED', 'CC Switch Core target is not locked')
  const root = assertSafeAbsoluteDirectory(bundleRoot, 'Bundle root')
  const rootIdentity = fs.lstatSync(root)
  if (!rootIdentity.isDirectory() || rootIdentity.isSymbolicLink()) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core bundle root is unsafe')
  }
  const expectedPaths = [
    target.executable,
    lock.output.license,
    lock.output.manifest,
    lock.output.notices,
    lock.output.sbom
  ].sort(compareCodePoints)
  const actualPaths = fs.readdirSync(root).sort(compareCodePoints)
  if (canonicalJson(actualPaths) !== canonicalJson(expectedPaths)) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core bundle file closure drifted')
  }
  const manifestEvidence = readSafeJson(path.join(root, lock.output.manifest))
  const manifest = manifestEvidence.value
  exactBundleKeys(
    manifest,
    [
      'schemaVersion',
      'coreVersion',
      'commandSchemaVersion',
      'platform',
      'upstream',
      'sourceLockDigest',
      'sourceEvidence',
      'files'
    ],
    'Core bundle manifest'
  )
  exactBundleKeys(manifest.upstream, ['tag', 'commit', 'tree'], 'Core bundle upstream')
  exactBundleKeys(
    manifest.sourceEvidence,
    ['commit', 'tree', 'inputs', 'wrapper'],
    'Core source evidence'
  )
  exactBundleKeys(
    manifest.sourceEvidence.wrapper,
    ['sha256', 'byteLength'],
    'Core wrapper evidence'
  )
  const lockDigest = digestBuffer(Buffer.from(canonicalJson(lock), 'utf8'))
  if (
    manifest.schemaVersion !== 1 ||
    manifest.coreVersion !== lock.coreVersion ||
    manifest.commandSchemaVersion !== lock.wrapper.commandSchemaVersion ||
    manifest.platform !== platformId ||
    manifest.upstream.tag !== lock.upstream.tag ||
    manifest.upstream.commit !== lock.upstream.commit ||
    manifest.upstream.tree !== lock.upstream.tree ||
    manifest.sourceLockDigest !== lockDigest ||
    manifest.sourceEvidence.commit !== lock.upstream.commit ||
    manifest.sourceEvidence.tree !== lock.upstream.tree ||
    manifest.sourceEvidence.wrapper.sha256 !== lock.wrapper.sha256 ||
    manifest.sourceEvidence.wrapper.byteLength !== lock.wrapper.byteLength ||
    !Array.isArray(manifest.files) ||
    !Array.isArray(manifest.sourceEvidence.inputs)
  ) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core bundle authority drifted')
  }
  const expectedInputs = [lock.upstream.license, ...lock.upstream.buildInputs]
    .map((entry) => ({ path: entry.path, sha256: entry.sha256 }))
    .sort((left, right) => compareCodePoints(left.path, right.path))
  const actualInputs = manifest.sourceEvidence.inputs
    .map((entry) => {
      exactBundleKeys(entry, ['path', 'sha256', 'byteLength'], 'Core source input evidence')
      return { path: entry.path, sha256: entry.sha256 }
    })
    .sort((left, right) => compareCodePoints(left.path, right.path))
  if (canonicalJson(actualInputs) !== canonicalJson(expectedInputs)) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core source evidence drifted')
  }
  const manifestedPaths = new Set()
  for (const entry of manifest.files) {
    exactBundleKeys(entry, ['path', 'mode', 'sha256', 'byteLength'], 'Core bundle file')
    if (
      manifestedPaths.has(entry.path) ||
      !expectedPaths.includes(entry.path) ||
      entry.path === lock.output.manifest ||
      !['executable', 'data'].includes(entry.mode)
    ) {
      fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core manifest file closure drifted')
    }
    const identity = digestFile(path.join(root, entry.path))
    if (identity.sha256 !== entry.sha256 || identity.byteLength !== entry.byteLength) {
      fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core bundle bytes drifted')
    }
    manifestedPaths.add(entry.path)
  }
  const expectedManifestFiles = expectedPaths.filter((entry) => entry !== lock.output.manifest)
  if (
    canonicalJson([...manifestedPaths].sort(compareCodePoints)) !==
    canonicalJson(expectedManifestFiles.sort(compareCodePoints))
  ) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core manifest is incomplete')
  }
  const executablePath = path.join(root, target.executable)
  const executableStat = fs.lstatSync(executablePath)
  const executableBytes = fs.readFileSync(executablePath)
  const expectedTarget = PLATFORM_TARGETS[platformId]
  if (expectedTarget.format === 'macho') {
    const expectedCpu = expectedTarget.architecture === 'arm64' ? 0x0100000c : 0x01000007
    if (
      (executableStat.mode & 0o111) === 0 ||
      executableBytes.length < 8 ||
      executableBytes.readUInt32LE(0) !== 0xfeedfacf ||
      executableBytes.readUInt32LE(4) !== expectedCpu
    ) {
      fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core executable architecture drifted')
    }
  } else {
    const peOffset = executableBytes.length >= 64 ? executableBytes.readUInt32LE(0x3c) : -1
    const expectedMachine = expectedTarget.architecture === 'arm64' ? 0xaa64 : 0x8664
    if (
      executableBytes.length < 64 ||
      executableBytes.subarray(0, 2).toString('ascii') !== 'MZ' ||
      peOffset < 0 ||
      peOffset + 6 > executableBytes.length ||
      executableBytes.subarray(peOffset, peOffset + 4).toString('ascii') !== 'PE\u0000\u0000' ||
      executableBytes.readUInt16LE(peOffset + 4) !== expectedMachine
    ) {
      fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core executable architecture drifted')
    }
  }
  const sbom = readSafeJson(path.join(root, lock.output.sbom)).value
  exactBundleKeys(
    sbom,
    ['schemaVersion', 'format', 'upstreamCommit', 'rustVersion', 'target', 'components'],
    'Core SBOM'
  )
  if (
    sbom.schemaVersion !== 1 ||
    sbom.format !== 'githave-cargo-components' ||
    sbom.upstreamCommit !== lock.upstream.commit ||
    sbom.rustVersion !== lock.toolchain.rustVersion ||
    sbom.target !== target.cargoTarget ||
    !Array.isArray(sbom.components) ||
    sbom.components.length === 0
  ) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core SBOM drifted')
  }
  const componentIds = new Set()
  for (const component of sbom.components) {
    exactBundleKeys(component, ['name', 'version', 'source', 'license'], 'Core SBOM component')
    const id = `${component.name}@${component.version}`
    if (
      componentIds.has(id) ||
      typeof component.name !== 'string' ||
      typeof component.version !== 'string' ||
      typeof component.source !== 'string' ||
      typeof component.license !== 'string'
    ) {
      fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core SBOM component drifted')
    }
    componentIds.add(id)
  }
  const licenseIdentity = digestFile(path.join(root, lock.output.license))
  if (licenseIdentity.sha256 !== lock.upstream.license.sha256) {
    fail('CC_SWITCH_CORE_BUNDLE_INVALID', 'CC Switch Core license drifted')
  }
  const bundleDigest = digestBuffer(
    Buffer.from(
      canonicalJson({
        manifest: manifestEvidence.identity.sha256,
        files: manifest.files
      }),
      'utf8'
    )
  )
  return frozenClone({
    schemaVersion: 1,
    platform: platformId,
    bundleDigest,
    manifestDigest: manifestEvidence.identity.sha256,
    executablePath,
    coreVersion: manifest.coreVersion,
    upstreamCommit: manifest.upstream.commit,
    componentCount: sbom.components.length
  })
}

function parseArguments(argv) {
  const allowed = new Set([
    'source',
    'output',
    'work',
    'target-cache',
    'cargo',
    'cargo-home',
    'rustup-home',
    'platform',
    'verify-only'
  ])
  const values = new Map()
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (!token.startsWith('--'))
      fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', 'Arguments must use named flags')
    const name = token.slice(2)
    if (!allowed.has(name) || values.has(name))
      fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', 'Unknown or duplicate build argument')
    if (name === 'verify-only') {
      values.set(name, true)
      continue
    }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--'))
      fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', `Missing value for --${name}`)
    values.set(name, value)
    index += 1
  }
  return values
}

function ensureFreshDirectory(directory, label) {
  if (fs.existsSync(directory))
    fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', `${label} must not already exist`)
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
}

function ensurePrivateCacheDirectory(directory, label) {
  if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  const identity = fs.lstatSync(directory)
  if (!identity.isDirectory() || identity.isSymbolicLink()) {
    fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', `${label} must be a real directory`)
  }
}

function copySource(sourceRoot, destination) {
  fs.cpSync(sourceRoot, destination, {
    recursive: true,
    dereference: false,
    filter: (entry) => path.basename(entry) !== '.git' && path.basename(entry) !== 'target'
  })
}

function writeJson(filePath, value) {
  const bytes = Buffer.from(`${canonicalJson(value)}\n`, 'utf8')
  fs.writeFileSync(filePath, bytes, { mode: 0o600, flag: 'wx' })
  return { byteLength: bytes.length, sha256: digestBuffer(bytes) }
}

export function buildCcSwitchCore({
  sourceRoot,
  outputRoot,
  workRoot,
  targetCacheRoot,
  cargoPath,
  cargoHome,
  rustupHome,
  platformId = resolveCcSwitchCorePlatformId(),
  repositoryRoot = defaultRepositoryRoot
} = {}) {
  const lock = loadCcSwitchCoreLock({ repositoryRoot })
  const target = lock.toolchain.targets[platformId]
  if (target === undefined)
    fail('CC_SWITCH_CORE_PLATFORM_UNSUPPORTED', 'CC Switch Core target is not locked')
  const sourceEvidence = verifyCcSwitchSource({ sourceRoot, repositoryRoot, lock })
  const output = assertSafeAbsoluteDirectory(outputRoot, 'Output root')
  const work = assertSafeAbsoluteDirectory(workRoot, 'Work root')
  const targetCache = assertSafeAbsoluteDirectory(targetCacheRoot, 'Target cache root')
  const cargo = assertSafeAbsoluteDirectory(cargoPath, 'Cargo executable')
  const privateCargoHome = assertSafeAbsoluteDirectory(cargoHome, 'Cargo home')
  const privateRustupHome = assertSafeAbsoluteDirectory(rustupHome, 'Rustup home')
  const cargoStat = fs.lstatSync(cargo)
  if (
    !cargoStat.isFile() ||
    cargoStat.isSymbolicLink() ||
    (process.platform !== 'win32' && (cargoStat.mode & 0o111) === 0)
  ) {
    fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', 'Cargo executable identity is unsafe')
  }
  ensureFreshDirectory(work, 'Work root')
  ensureFreshDirectory(output, 'Output root')
  ensurePrivateCacheDirectory(targetCache, 'Target cache root')
  const stagedSource = path.join(work, 'source')
  copySource(path.resolve(sourceRoot), stagedSource)
  const binarySource = path.join(stagedSource, 'src-tauri/src/bin', `${lock.wrapper.binaryName}.rs`)
  fs.mkdirSync(path.dirname(binarySource), { recursive: true, mode: 0o700 })
  fs.copyFileSync(
    path.join(repositoryRoot, lock.wrapper.path),
    binarySource,
    fs.constants.COPYFILE_EXCL
  )
  const toolchainBin = path.dirname(cargo)
  const rustc = path.join(toolchainBin, process.platform === 'win32' ? 'rustc.exe' : 'rustc')
  const rustdoc = path.join(toolchainBin, process.platform === 'win32' ? 'rustdoc.exe' : 'rustdoc')
  for (const executable of [rustc, rustdoc]) {
    const identity = fs.lstatSync(executable)
    if (
      !identity.isFile() ||
      identity.isSymbolicLink() ||
      (process.platform !== 'win32' && (identity.mode & 0o111) === 0)
    ) {
      fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', 'Rust toolchain executable identity is unsafe')
    }
  }
  const temporaryRoot = path.join(work, 'tmp')
  const env = {
    PATH:
      process.platform === 'win32'
        ? [
            toolchainBin,
            process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32') : null
          ]
            .filter(Boolean)
            .join(path.delimiter)
        : `${toolchainBin}:/usr/bin:/bin`,
    HOME: work,
    CARGO_HOME: privateCargoHome,
    RUSTUP_HOME: privateRustupHome,
    CARGO_NET_OFFLINE: 'true',
    CARGO_TARGET_DIR: targetCache,
    RUST_BACKTRACE: '0',
    RUSTC: rustc,
    RUSTDOC: rustdoc,
    RUSTUP_TOOLCHAIN: `${lock.toolchain.rustVersion}-${target.cargoTarget}`,
    SOURCE_DATE_EPOCH: '0',
    TMPDIR: temporaryRoot,
    TMP: temporaryRoot,
    TEMP: temporaryRoot,
    ...(process.platform === 'win32'
      ? {
          USERPROFILE: work,
          APPDATA: path.join(work, 'AppData', 'Roaming'),
          LOCALAPPDATA: path.join(work, 'AppData', 'Local'),
          SystemRoot: process.env.SystemRoot ?? ''
        }
      : {})
  }
  fs.mkdirSync(env.TMPDIR, { recursive: true, mode: 0o700 })
  const manifestPath = path.join(stagedSource, lock.build.manifestPath)
  const cargoVersion = run(cargo, ['--version'], {
    env,
    cwd: stagedSource,
    label: 'Cargo version verification'
  })
  if (!cargoVersion.startsWith(`cargo ${lock.toolchain.rustVersion} `)) {
    fail(
      'CC_SWITCH_CORE_BUILD_INPUT_INVALID',
      'Cargo executable does not match the fixed toolchain'
    )
  }
  run(
    cargo,
    [
      ...lock.build.cargoArgs,
      '--target',
      target.cargoTarget,
      '--bin',
      lock.wrapper.binaryName,
      '--manifest-path',
      manifestPath
    ],
    { env, cwd: stagedSource, label: 'Offline Cargo build' }
  )
  const metadataRaw = run(
    cargo,
    [
      'metadata',
      '--format-version',
      '1',
      '--locked',
      '--offline',
      '--filter-platform',
      target.cargoTarget,
      '--manifest-path',
      manifestPath
    ],
    { env, cwd: stagedSource, label: 'Offline Cargo metadata' }
  )
  const metadata = JSON.parse(metadataRaw)
  const components = metadata.packages
    .map((entry) => ({
      name: entry.name,
      version: entry.version,
      source: entry.source ?? 'workspace',
      license: entry.license ?? 'NOASSERTION'
    }))
    .sort((left, right) =>
      compareCodePoints(`${left.name}@${left.version}`, `${right.name}@${right.version}`)
    )
  const executableSource = path.join(
    env.CARGO_TARGET_DIR,
    target.cargoTarget,
    'release',
    target.executable
  )
  const executableDestination = path.join(output, target.executable)
  fs.copyFileSync(executableSource, executableDestination, fs.constants.COPYFILE_EXCL)
  if (process.platform !== 'win32') fs.chmodSync(executableDestination, 0o755)
  const executableIdentity = digestFile(executableDestination)
  fs.copyFileSync(
    path.join(sourceRoot, lock.upstream.license.path),
    path.join(output, lock.output.license),
    fs.constants.COPYFILE_EXCL
  )
  const notices = Buffer.from(
    [
      'CC Switch Core',
      `Upstream: ${lock.upstream.repository}`,
      `Version: ${lock.upstream.tag}`,
      `Commit: ${lock.upstream.commit}`,
      `License: ${lock.upstream.license.spdx}`,
      'Usage: GitHave embeds only the fixed core library sidecar; the upstream Tauri window, tray and updater are not started.',
      `License file: ${lock.output.license}`,
      `Component inventory: ${lock.output.sbom}`,
      ''
    ].join('\n'),
    'utf8'
  )
  fs.writeFileSync(path.join(output, lock.output.notices), notices, { mode: 0o600, flag: 'wx' })
  const sbom = {
    schemaVersion: 1,
    format: 'githave-cargo-components',
    upstreamCommit: lock.upstream.commit,
    rustVersion: lock.toolchain.rustVersion,
    target: target.cargoTarget,
    components
  }
  const sbomIdentity = writeJson(path.join(output, lock.output.sbom), sbom)
  const lockDigest = digestBuffer(Buffer.from(canonicalJson(lock), 'utf8'))
  const manifest = {
    schemaVersion: 1,
    coreVersion: lock.coreVersion,
    commandSchemaVersion: lock.wrapper.commandSchemaVersion,
    platform: platformId,
    upstream: { tag: lock.upstream.tag, commit: lock.upstream.commit, tree: lock.upstream.tree },
    sourceLockDigest: lockDigest,
    sourceEvidence,
    files: [
      { path: target.executable, mode: 'executable', ...executableIdentity },
      { path: lock.output.sbom, mode: 'data', ...sbomIdentity },
      {
        path: lock.output.license,
        mode: 'data',
        ...digestFile(path.join(output, lock.output.license))
      },
      {
        path: lock.output.notices,
        mode: 'data',
        ...digestFile(path.join(output, lock.output.notices))
      }
    ]
  }
  writeJson(path.join(output, lock.output.manifest), manifest)
  return frozenClone({ outputRoot: output, manifest })
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === currentFile) {
  try {
    const args = parseArguments(process.argv.slice(2))
    const sourceRoot = args.get('source')
    if (typeof sourceRoot !== 'string')
      fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', '--source is required')
    if (args.get('verify-only') === true) {
      process.stdout.write(`${JSON.stringify(verifyCcSwitchSource({ sourceRoot }), null, 2)}\n`)
    } else {
      const required = ['output', 'work', 'target-cache', 'cargo', 'cargo-home', 'rustup-home']
      for (const name of required)
        if (typeof args.get(name) !== 'string')
          fail('CC_SWITCH_CORE_BUILD_INPUT_INVALID', `--${name} is required`)
      const result = buildCcSwitchCore({
        sourceRoot,
        outputRoot: args.get('output'),
        workRoot: args.get('work'),
        targetCacheRoot: args.get('target-cache'),
        cargoPath: args.get('cargo'),
        cargoHome: args.get('cargo-home'),
        rustupHome: args.get('rustup-home'),
        platformId: args.get('platform') ?? resolveCcSwitchCorePlatformId()
      })
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    }
  } catch (error) {
    const code =
      error instanceof CcSwitchCoreBuildError ? error.code : 'CC_SWITCH_CORE_BUILD_FAILED'
    const message = error instanceof Error ? error.message : 'Unknown failure'
    process.stderr.write(`${code}: ${message}\n`)
    process.exitCode = 1
  }
}
