import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DEFAULT_REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../..')
const CACHE_MANIFEST_NAME = '.githave-paperclip-cache-manifest.json'
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const INPUT_KEYS = [
  'arch',
  'cacheDirectory',
  'ccSwitchCoreRoot',
  'mode',
  'outputDirectory',
  'platform',
  'repositoryRoot',
  'runtimeManifestPath',
  'version'
]
const TARGETS = new Set(['darwin:arm64', 'darwin:x64', 'linux:arm64', 'linux:x64', 'win32:x64'])

export class PackageArtifactError extends Error {
  constructor(code, message, diagnostic = null) {
    super(message)
    this.name = 'PackageArtifactError'
    this.code = code
    this.diagnostic = diagnostic
  }
}

function fail(code, message, diagnostic = null) {
  throw new PackageArtifactError(code, message, diagnostic)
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

function exactKeys(value, expected) {
  if (!isPlainObject(value)) fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Inputs are invalid')
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Inputs are not closed')
  }
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function digestFile(fileName) {
  return sha256(fs.readFileSync(fileName))
}

function cacheFail(message) {
  fail('PACKAGE_ARTIFACT_CACHE_INVALID', message)
}

function validateCachePath(relativePath) {
  if (
    typeof relativePath !== 'string' ||
    relativePath.length === 0 ||
    relativePath.includes('\\') ||
    path.posix.isAbsolute(relativePath) ||
    path.posix.normalize(relativePath) !== relativePath ||
    relativePath.split('/').some((segment) => segment === '' || segment === '.' || segment === '..') ||
    relativePath === CACHE_MANIFEST_NAME
  ) {
    cacheFail('Offline cache path is invalid')
  }
}

function enumerateCacheFiles(cacheDirectory, relativeDirectory = '') {
  const absoluteDirectory = path.join(cacheDirectory, relativeDirectory)
  const entries = fs.readdirSync(absoluteDirectory, { withFileTypes: true })
  const files = []
  for (const entry of entries.sort((left, right) => compareCodePoints(left.name, right.name))) {
    const relativePath = relativeDirectory
      ? `${relativeDirectory}/${entry.name}`
      : entry.name
    const absolutePath = path.join(cacheDirectory, relativePath)
    const stat = fs.lstatSync(absolutePath)
    if (stat.isSymbolicLink()) cacheFail('Offline cache contains a symbolic link')
    if (stat.isDirectory()) {
      files.push(...enumerateCacheFiles(cacheDirectory, relativePath))
      continue
    }
    if (!stat.isFile() || stat.nlink !== 1) {
      cacheFail('Offline cache contains an invalid file identity')
    }
    if (relativePath !== CACHE_MANIFEST_NAME) files.push(relativePath)
  }
  return files
}

function verifyOfflineCache(cacheDirectory, target) {
  const manifestPath = path.join(cacheDirectory, CACHE_MANIFEST_NAME)
  let manifestStat
  try {
    manifestStat = fs.lstatSync(manifestPath)
  } catch {
    cacheFail('Offline cache manifest is absent')
  }
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.nlink !== 1) {
    cacheFail('Offline cache manifest identity is invalid')
  }
  const manifest = readJson(manifestPath, 'PACKAGE_ARTIFACT_CACHE_INVALID')
  if (!isPlainObject(manifest)) cacheFail('Offline cache manifest is invalid')
  const manifestKeys = Object.keys(manifest).sort(compareCodePoints)
  const expectedManifestKeys = ['files', 'manifestDigest', 'schemaVersion', 'target']
  if (
    manifestKeys.length !== expectedManifestKeys.length ||
    manifestKeys.some((key, index) => key !== expectedManifestKeys[index]) ||
    manifest.schemaVersion !== 1 ||
    manifest.target !== target ||
    !Array.isArray(manifest.files) ||
    manifest.files.length === 0 ||
    !SHA256_PATTERN.test(manifest.manifestDigest)
  ) {
    cacheFail('Offline cache manifest schema is invalid')
  }
  const expectedPaths = []
  for (const entry of manifest.files) {
    if (!isPlainObject(entry)) cacheFail('Offline cache file entry is invalid')
    const entryKeys = Object.keys(entry).sort(compareCodePoints)
    if (
      entryKeys.length !== 3 ||
      entryKeys[0] !== 'path' ||
      entryKeys[1] !== 'sha256' ||
      entryKeys[2] !== 'size' ||
      !SHA256_PATTERN.test(entry.sha256) ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0
    ) {
      cacheFail('Offline cache file entry schema is invalid')
    }
    validateCachePath(entry.path)
    expectedPaths.push(entry.path)
  }
  const sortedPaths = [...expectedPaths].sort(compareCodePoints)
  if (
    expectedPaths.some((entry, index) => entry !== sortedPaths[index]) ||
    new Set(expectedPaths).size !== expectedPaths.length
  ) {
    cacheFail('Offline cache file list is not canonical')
  }
  const unsignedManifest = {
    files: manifest.files,
    schemaVersion: manifest.schemaVersion,
    target: manifest.target
  }
  if (sha256(canonicalJson(unsignedManifest)) !== manifest.manifestDigest) {
    cacheFail('Offline cache manifest digest drifted')
  }
  const actualPaths = enumerateCacheFiles(cacheDirectory).sort(compareCodePoints)
  if (
    actualPaths.length !== expectedPaths.length ||
    actualPaths.some((entry, index) => entry !== expectedPaths[index])
  ) {
    cacheFail('Offline cache file coverage is not exact')
  }
  for (const entry of manifest.files) {
    const absolutePath = path.join(cacheDirectory, ...entry.path.split('/'))
    const stat = fs.lstatSync(absolutePath)
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.size !== entry.size ||
      digestFile(absolutePath) !== entry.sha256
    ) {
      cacheFail('Offline cache file identity drifted')
    }
  }
  return manifest.manifestDigest
}

function readJson(fileName, code) {
  try {
    return JSON.parse(fs.readFileSync(fileName, 'utf8'))
  } catch {
    fail(code, 'Locked metadata cannot be decoded')
  }
}

function verifyIdentity(repositoryRoot, identity) {
  if (
    !isPlainObject(identity) ||
    typeof identity.path !== 'string' ||
    !SHA256_PATTERN.test(identity.sha256)
  ) {
    fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID', 'Locked identity is invalid')
  }
  const absoluteName = path.join(repositoryRoot, identity.path)
  if (digestFile(absoluteName) !== identity.sha256) {
    fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID', 'Locked identity bytes drifted')
  }
}

function verifyToolchain(repositoryRoot, target) {
  const lockName = path.join(repositoryRoot, 'config/electron-builder-toolchain.lock.json')
  const lockBytes = fs.readFileSync(lockName)
  const lock = JSON.parse(lockBytes)
  if (
    lock.lockSchemaVersion !== 1 ||
    !isPlainObject(lock.invocationPolicy) ||
    Object.values(lock.invocationPolicy).some((value) => value === true) ||
    lock.invocationPolicy.nodeExecutable !== 'process.execPath' ||
    lock.invocationPolicy.builderModule !== 'node_modules/electron-builder/cli.js'
  ) {
    fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID', 'Builder invocation policy is invalid')
  }
  verifyIdentity(repositoryRoot, lock.packageLock)
  verifyIdentity(repositoryRoot, lock.builderConfig)
  verifyIdentity(repositoryRoot, lock.localMacAdhocSign)
  const packageLock = readJson(
    path.join(repositoryRoot, lock.packageLock.path),
    'PACKAGE_ARTIFACT_TOOLCHAIN_INVALID'
  )
  for (const entry of lock.packages) {
    const locked = packageLock.packages[`node_modules/${entry.name}`]
    if (
      locked?.version !== entry.version ||
      locked?.resolved !== entry.resolved ||
      locked?.integrity !== entry.integrity
    ) {
      fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID', 'Package lock entry drifted')
    }
    if (
      entry.entryPath !== null &&
      digestFile(path.join(repositoryRoot, entry.entryPath)) !== entry.entrySha256
    ) {
      fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID', 'Package entry bytes drifted')
    }
  }
  const helper = lock.platformHelpers.find((entry) => entry.target === target)
  if (helper === undefined) fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID', 'Target helper is absent')
  const helperName = path.join(repositoryRoot, helper.path)
  const helperStat = fs.statSync(helperName)
  if (
    !helperStat.isFile() ||
    helperStat.size !== helper.size ||
    digestFile(helperName) !== helper.sha256
  ) {
    fail('PACKAGE_ARTIFACT_TOOLCHAIN_INVALID', 'Target helper bytes drifted')
  }
  return {
    localMacAdhocSign: path.join(repositoryRoot, lock.localMacAdhocSign.path),
    builderConfig: path.join(repositoryRoot, lock.builderConfig.path),
    builderModule: path.join(repositoryRoot, lock.invocationPolicy.builderModule),
    digest: sha256(lockBytes)
  }
}

function validateInputs(inputs) {
  exactKeys(inputs, INPUT_KEYS)
  if (
    typeof inputs.repositoryRoot !== 'string' ||
    !path.isAbsolute(inputs.repositoryRoot) ||
    typeof inputs.outputDirectory !== 'string' ||
    !path.isAbsolute(inputs.outputDirectory) ||
    typeof inputs.cacheDirectory !== 'string' ||
    !path.isAbsolute(inputs.cacheDirectory) ||
    typeof inputs.ccSwitchCoreRoot !== 'string' ||
    !path.isAbsolute(inputs.ccSwitchCoreRoot) ||
    typeof inputs.runtimeManifestPath !== 'string' ||
    !path.isAbsolute(inputs.runtimeManifestPath) ||
    !['development', 'local', 'release'].includes(inputs.mode) ||
    typeof inputs.version !== 'string' ||
    !SEMVER_PATTERN.test(inputs.version) ||
    !TARGETS.has(`${inputs.platform}:${inputs.arch}`)
  ) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Packaging inputs are invalid')
  }
  if (inputs.mode === 'local' && (inputs.platform !== 'darwin' || inputs.arch !== 'arm64')) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Local packaging is restricted to darwin-arm64')
  }
  for (const directoryName of [
    inputs.repositoryRoot,
    inputs.outputDirectory,
    inputs.cacheDirectory,
    inputs.ccSwitchCoreRoot
  ]) {
    const stat = fs.lstatSync(directoryName)
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Packaging directory is invalid')
    }
  }
  const manifestStat = fs.lstatSync(inputs.runtimeManifestPath)
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink()) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Runtime manifest is invalid')
  }
}

function selectArtifact(target) {
  if (target.platform === 'darwin') {
    return target.artifacts.find((artifact) => artifact.artifactRole === 'distribution')
  }
  return target.artifacts[0]
}

export function inspectMacPackageInputs({ repositoryRoot, arch }) {
  if (!path.isAbsolute(repositoryRoot) || !TARGETS.has(`darwin:${arch}`)) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Invalid macOS package target')
  }
  const target = `darwin-${arch}`
  const matrix = readJson(
    path.join(repositoryRoot, 'config/paperclip-installer-targets.v1.json'),
    'PACKAGE_ARTIFACT_INPUT_INVALID'
  )
  const matches = matrix.targets.filter(
    (entry) => entry.platform === 'darwin' && entry.arch === arch
  )
  const [entry] = matches
  if (
    matches.length !== 1 ||
    entry.adapterId !== 'darwin-signed-zip-v1' ||
    entry.publisherPolicy?.policyId !== 'darwin-developer-id-notarized-v1' ||
    entry.publisherPolicy.signatureKind !== 'developer_id' ||
    !Array.isArray(entry.publisherPolicy.requirements) ||
    ![
      'developer_id_application',
      'developer_id_installer',
      'hardened_runtime',
      'notarized',
      'stapled'
    ].every((requirement) => entry.publisherPolicy.requirements.includes(requirement)) ||
    entry.runtimeManifestBinding?.required !== true ||
    entry.runtimeManifestBinding.artifactField !== 'runtimeManifestDigest' ||
    !Array.isArray(entry.artifacts) ||
    entry.artifacts.length !== 2
  ) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Invalid macOS distribution policy')
  }
  const { version } = readJson(
    path.join(repositoryRoot, 'package-lock.json'),
    'PACKAGE_ARTIFACT_TOOLCHAIN_INVALID'
  )
  if (typeof version !== 'string' || !SEMVER_PATTERN.test(version)) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Invalid macOS package version')
  }
  const names = {}
  for (const [role, type] of [
    ['distribution', 'dmg'],
    ['update', 'zip']
  ]) {
    const item = entry.artifacts.find((candidate) => candidate.artifactRole === role)
    if (
      item?.artifactType !== type ||
      item.appManifestIdentity !== 'same_target_app_manifest' ||
      item.nameTemplate !== `GitHave-Paperclip-\${version}-${target}.${type}`
    ) {
      fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Invalid macOS package name binding')
    }
    names[type] = item.nameTemplate.replace('${version}', version)
  }
  let toolchainVerified = false
  try {
    verifyToolchain(repositoryRoot, target)
    toolchainVerified = true
  } catch {
    // Keep reporting the other independent prerequisites if any toolchain input drifted.
  }
  return { names, target, toolchainVerified, version }
}

export function createPackageArtifactPlan(inputs) {
  validateInputs(inputs)
  const targetName = `${inputs.platform}-${inputs.arch}`
  const toolchain = verifyToolchain(inputs.repositoryRoot, targetName)
  const offlineCacheDigest = verifyOfflineCache(inputs.cacheDirectory, targetName)
  const matrix = readJson(
    path.join(inputs.repositoryRoot, 'config/paperclip-installer-targets.v1.json'),
    'PACKAGE_ARTIFACT_INPUT_INVALID'
  )
  const target = matrix.targets.find(
    (entry) => entry.platform === inputs.platform && entry.arch === inputs.arch
  )
  if (target === undefined) fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Packaging target is absent')
  const artifact = selectArtifact(target)
  const artifactName = artifact.nameTemplate.replace('${version}', inputs.version)
  const artifactPath = path.join(inputs.outputDirectory, artifactName)
  const platformFlag = {
    darwin: '--mac=dmg',
    linux: '--linux=AppImage',
    win32: '--win=nsis'
  }[inputs.platform]
  const artifactNameFlag = {
    darwin: '--config.dmg.artifactName',
    linux: '--config.appImage.artifactName',
    win32: '--config.nsis.artifactName'
  }[inputs.platform]
  return Object.freeze({
    adapterId: target.adapterId,
    arch: inputs.arch,
    artifactName,
    artifactPath,
    artifactType: artifact.artifactType,
    builderToolchainDigest: sha256(
      canonicalJson({ offlineCacheDigest, toolchainLockDigest: toolchain.digest })
    ),
    command: Object.freeze({
      argv: Object.freeze([
        toolchain.builderModule,
        `--config=${toolchain.builderConfig}`,
        platformFlag,
        `--${inputs.arch}`,
        '--publish',
        'never',
        `--config.directories.output=${inputs.outputDirectory}`,
        `${artifactNameFlag}=${artifactName}`,
        ...(inputs.mode === 'local'
          ? [
              '--config.mac.identity=-',
              `--config.mac.sign=${toolchain.localMacAdhocSign}`,
              '--config.mac.notarize=false',
              '--config.mac.hardenedRuntime=false'
            ]
          : [])
      ]),
      cwd: inputs.repositoryRoot,
      env: Object.freeze({
        ALL_PROXY: 'http://127.0.0.1:9',
        CI: 'true',
        CSC_IDENTITY_AUTO_DISCOVERY: 'false',
        ELECTRON_CACHE: inputs.cacheDirectory,
        ELECTRON_BUILDER_CACHE: inputs.cacheDirectory,
        GITHAVE_CC_SWITCH_CORE_ROOT: inputs.ccSwitchCoreRoot,
        GITHAVE_PAPERCLIP_PACKAGE_STAGING_ROOT: path.join(
          inputs.outputDirectory,
          '.paperclip-package-tmp'
        ),
        HTTPS_PROXY: 'http://127.0.0.1:9',
        HTTP_PROXY: 'http://127.0.0.1:9',
        NODE_OPTIONS: `--import=${path.join(
          inputs.repositoryRoot,
          'scripts/paperclip/deny-build-network.mjs'
        )}`,
        NO_PROXY: '',
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        TMPDIR: path.join(inputs.outputDirectory, '.paperclip-package-tmp'),
        npm_config_offline: 'true'
      }),
      executable: process.execPath,
      shell: false
    }),
    mode: inputs.mode,
    offlineCacheDigest,
    platform: inputs.platform,
    runtimeManifestDigest: digestFile(inputs.runtimeManifestPath),
    support: Object.freeze(
      inputs.mode === 'local'
        ? {
            reason: 'adhoc_local_distribution',
            state: 'LocalOnly'
          }
        : {
            reason: target.support.reason,
            state: inputs.platform === 'darwin' ? 'Unsupported' : target.support.state
          }
    )
  })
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

function defaultCommandRunner(plan) {
  return spawnSync(plan.command.executable, plan.command.argv, {
    cwd: plan.command.cwd,
    encoding: 'utf8',
    env: plan.command.env,
    maxBuffer: 64 * 1024 * 1024,
    shell: plan.command.shell
  })
}

function buildFailureDiagnostic(result, inputs) {
  let diagnostic = [result?.stdout, result?.stderr]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join('\n')
    .replaceAll('\r\n', '\n')
    .trim()
  for (const [value, replacement] of [
    [inputs.repositoryRoot, '<repository>'],
    [inputs.cacheDirectory, '<cache>'],
    [inputs.outputDirectory, '<output>'],
    [inputs.ccSwitchCoreRoot, '<cc-switch-core>']
  ]) {
    diagnostic = diagnostic.split(value).join(replacement)
  }
  if (diagnostic.length === 0) {
    diagnostic = `exit=${String(result?.status ?? 'unknown')};signal=${String(result?.signal ?? 'none')}`
  }
  return diagnostic.slice(-8192)
}

function resolveDescriptorPath(plan, requestedPath) {
  const descriptorPath = requestedPath ?? `${plan.artifactPath}.descriptor.json`
  if (
    typeof descriptorPath !== 'string' ||
    !path.isAbsolute(descriptorPath) ||
    path.resolve(descriptorPath) === path.resolve(plan.artifactPath)
  ) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Artifact descriptor path is invalid')
  }
  let parentStat
  try {
    parentStat = fs.lstatSync(path.dirname(descriptorPath))
  } catch {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Artifact descriptor parent is absent')
  }
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Artifact descriptor parent is invalid')
  }
  if (fs.existsSync(descriptorPath)) {
    fail('PACKAGE_ARTIFACT_OUTPUT_INVALID', 'Artifact descriptor already exists')
  }
  return descriptorPath
}

export function packageArtifact(
  inputs,
  { commandRunner = defaultCommandRunner, descriptorPath: requestedDescriptorPath } = {}
) {
  if (typeof commandRunner !== 'function') {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Command runner is invalid')
  }
  const plan = createPackageArtifactPlan(inputs)
  const descriptorPath = resolveDescriptorPath(plan, requestedDescriptorPath)
  if (fs.existsSync(plan.artifactPath)) {
    fail('PACKAGE_ARTIFACT_OUTPUT_INVALID', 'Exact artifact already exists')
  }
  const temporaryDirectory = plan.command.env.TMPDIR
  if (fs.existsSync(temporaryDirectory)) {
    fail('PACKAGE_ARTIFACT_OUTPUT_INVALID', 'Packaging temporary directory already exists')
  }
  fs.mkdirSync(temporaryDirectory, { mode: 0o700 })
  let result
  try {
    result = commandRunner(plan)
  } finally {
    fs.rmSync(temporaryDirectory, { force: true, recursive: true })
  }
  if (result?.status !== 0 || result.signal !== null) {
    fail(
      'PACKAGE_ARTIFACT_BUILD_FAILED',
      'Locked builder failed',
      buildFailureDiagnostic(result, inputs)
    )
  }
  const currentCacheDigest = verifyOfflineCache(
    inputs.cacheDirectory,
    `${inputs.platform}-${inputs.arch}`
  )
  if (currentCacheDigest !== plan.offlineCacheDigest) {
    cacheFail('Offline cache mutated during packaging')
  }
  let stat
  try {
    stat = fs.lstatSync(plan.artifactPath)
  } catch {
    fail('PACKAGE_ARTIFACT_OUTPUT_INVALID', 'Exact artifact is absent')
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    fail('PACKAGE_ARTIFACT_OUTPUT_INVALID', 'Exact artifact identity is invalid')
  }
  const unsignedDescriptor = {
    adapterId: plan.adapterId,
    arch: plan.arch,
    artifactDigest: digestFile(plan.artifactPath),
    artifactName: plan.artifactName,
    artifactPath: plan.artifactPath,
    artifactType: plan.artifactType,
    builderToolchainDigest: plan.builderToolchainDigest,
    descriptorPath,
    evidenceClass: 'actual_packaging',
    fileIdentity: identityFromStat(stat),
    platform: plan.platform,
    runtimeManifestDigest: plan.runtimeManifestDigest,
    support: plan.support
  }
  const descriptor = Object.freeze({
    ...unsignedDescriptor,
    descriptorDigest: sha256(canonicalJson(unsignedDescriptor))
  })
  fs.writeFileSync(descriptorPath, `${JSON.stringify(descriptor, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600
  })
  return descriptor
}

const CLI_FLAGS = new Map([
  ['--arch', 'arch'],
  ['--cache-directory', 'cacheDirectory'],
  ['--cc-switch-core-root', 'ccSwitchCoreRoot'],
  ['--mode', 'mode'],
  ['--output-directory', 'outputDirectory'],
  ['--platform', 'platform'],
  ['--runtime-manifest', 'runtimeManifestPath'],
  ['--version', 'version']
])

export function parseArguments(argv) {
  if (!Array.isArray(argv)) fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Arguments are invalid')
  const parsed = {}
  for (const argument of argv) {
    if (typeof argument !== 'string' || !argument.includes('=')) {
      fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Argument is invalid')
    }
    const separator = argument.indexOf('=')
    const flag = argument.slice(0, separator)
    const value = argument.slice(separator + 1)
    const key = CLI_FLAGS.get(flag)
    if (key === undefined || value.length === 0 || Object.hasOwn(parsed, key)) {
      fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Argument is unknown or duplicated')
    }
    parsed[key] = value
  }
  if (Object.keys(parsed).length !== CLI_FLAGS.size) {
    fail('PACKAGE_ARTIFACT_INPUT_INVALID', 'Required arguments are absent')
  }
  return parsed
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const parsed = parseArguments(process.argv.slice(2))
    const descriptor = packageArtifact({
      ...parsed,
      repositoryRoot: DEFAULT_REPOSITORY_ROOT
    })
    process.stdout.write(`${JSON.stringify(descriptor)}\n`)
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({
        code: error?.code ?? 'PACKAGE_ARTIFACT_FAILED',
        diagnostic: error?.diagnostic ?? null,
        status: 'Fail'
      })}\n`
    )
    process.exitCode = 1
  }
}
