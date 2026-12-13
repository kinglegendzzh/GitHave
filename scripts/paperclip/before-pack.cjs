'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const TARGETS = new Set([
  'darwin-x64',
  'darwin-arm64',
  'win32-x64',
  'linux-x64',
  'linux-arm64'
])
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const THUMBPRINT_PATTERN = /^[A-F0-9]{40}$/
const MACH_CPU = Object.freeze({ x64: 0x01000007, arm64: 0x0100000c })
const ELF_MACHINE = Object.freeze({ x64: 62, arm64: 183 })
const ELECTRON_BUILDER_ARCH = Object.freeze({ 1: 'x64', 3: 'arm64' })

class PaperclipBeforePackError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipBeforePackError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipBeforePackError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function readJson(file, code) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    fail(code, 'Paperclip runtime manifest is unavailable')
  }
}

function assertRuntimeDirectory(runtimeRoot) {
  let stats
  try {
    stats = fs.lstatSync(runtimeRoot)
  } catch {
    fail('PAPERCLIP_RUNTIME_MISSING', 'Selected Paperclip runtime is missing')
  }
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    fail('PAPERCLIP_RUNTIME_MISSING', 'Selected Paperclip runtime is not an immediate directory')
  }
}

function readManifest(runtimeRoot, platform, arch) {
  const manifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
  let manifestBytes
  let stats
  try {
    stats = fs.lstatSync(manifestPath)
    manifestBytes = fs.readFileSync(manifestPath)
  } catch {
    fail('PAPERCLIP_RUNTIME_MANIFEST_INVALID', 'Paperclip runtime manifest is unavailable')
  }
  if (!stats.isFile() || stats.isSymbolicLink()) {
    fail('PAPERCLIP_RUNTIME_MANIFEST_INVALID', 'Paperclip runtime manifest is not immutable')
  }
  const manifest = readJson(manifestPath, 'PAPERCLIP_RUNTIME_MANIFEST_INVALID')
  if (
    !isPlainObject(manifest) ||
    manifest.schemaVersion !== 1 ||
    manifest.protocolVersion !== 1 ||
    manifest.platform !== platform ||
    manifest.arch !== arch ||
    !isPlainObject(manifest.processTree) ||
    !Array.isArray(manifest.files)
  ) {
    fail('PAPERCLIP_RUNTIME_MANIFEST_INVALID', 'Paperclip runtime target binding drifted')
  }
  const paths = manifest.files.map((entry) => entry?.path)
  if (
    paths.some((entry) => typeof entry !== 'string') ||
    new Set(paths).size !== paths.length
  ) {
    fail('PAPERCLIP_RUNTIME_MANIFEST_INVALID', 'Paperclip runtime file identities overlap')
  }
  return { manifest, manifestBytes }
}

function readManifestFile(runtimeRoot, manifest, relativePath, expectedKind) {
  const entry = manifest.files.find((candidate) => candidate.path === relativePath)
  if (
    !isPlainObject(entry) ||
    entry.kind !== expectedKind ||
    entry.executable !== true ||
    !SHA256_PATTERN.test(entry.sha256) ||
    !Number.isSafeInteger(entry.size) ||
    entry.size <= 0
  ) {
    fail('PAPERCLIP_RUNTIME_MANIFEST_INVALID', 'Required runtime executable is not manifested')
  }
  const absolute = path.resolve(runtimeRoot, ...relativePath.split('/'))
  if (!absolute.startsWith(`${path.resolve(runtimeRoot)}${path.sep}`)) {
    fail('PAPERCLIP_RUNTIME_MANIFEST_INVALID', 'Runtime executable escaped its root')
  }
  let stats
  let bytes
  try {
    stats = fs.lstatSync(absolute)
    bytes = fs.readFileSync(absolute)
  } catch {
    fail('PAPERCLIP_RUNTIME_FILE_DIGEST_MISMATCH', 'Runtime executable is unavailable')
  }
  if (
    !stats.isFile() ||
    stats.isSymbolicLink() ||
    bytes.length !== entry.size ||
    sha256(bytes) !== entry.sha256
  ) {
    fail('PAPERCLIP_RUNTIME_FILE_DIGEST_MISMATCH', 'Runtime executable bytes drifted')
  }
  return { absolute, bytes, entry }
}

function machArchitectures(bytes) {
  if (bytes.length < 8) return null
  if (bytes.readUInt32LE(0) === 0xfeedfacf) {
    const cpu = bytes.readUInt32LE(4)
    return Object.entries(MACH_CPU)
      .filter(([, value]) => value === cpu)
      .map(([arch]) => arch)
  }
  const magic = bytes.readUInt32BE(0)
  if (magic !== 0xcafebabe && magic !== 0xcafebabf) return null
  const count = bytes.readUInt32BE(4)
  const entryBytes = magic === 0xcafebabf ? 32 : 20
  if (count <= 0 || count > 16 || bytes.length < 8 + count * entryBytes) return null
  const architectures = []
  for (let index = 0; index < count; index += 1) {
    const cpu = bytes.readUInt32BE(8 + index * entryBytes)
    const arch = Object.entries(MACH_CPU).find(([, value]) => value === cpu)?.[0]
    if (!arch) return null
    architectures.push(arch)
  }
  return [...new Set(architectures)]
}

function peArchitecture(bytes) {
  if (bytes.length < 70 || bytes.toString('ascii', 0, 2) !== 'MZ') return null
  const offset = bytes.readUInt32LE(0x3c)
  if (offset < 64 || offset + 6 > bytes.length || bytes.toString('binary', offset, offset + 4) !== 'PE\0\0') {
    return null
  }
  return bytes.readUInt16LE(offset + 4) === 0x8664 ? 'x64' : null
}

function elfArchitecture(bytes) {
  if (
    bytes.length < 20 ||
    bytes[0] !== 0x7f ||
    bytes.toString('ascii', 1, 4) !== 'ELF' ||
    bytes[4] !== 2 ||
    bytes[5] !== 1
  ) {
    return null
  }
  const machine = bytes.readUInt16LE(18)
  return Object.entries(ELF_MACHINE).find(([, value]) => value === machine)?.[0] ?? null
}

function inspectExecutable(bytes, platform, targetArch, allowFat) {
  if (platform === 'darwin') {
    const architectures = machArchitectures(bytes)
    if (
      !architectures ||
      !architectures.includes(targetArch) ||
      (!allowFat && (architectures.length !== 1 || architectures[0] !== targetArch))
    ) {
      fail('PAPERCLIP_RUNTIME_ARCH_MISMATCH', 'Mach-O runtime architecture drifted')
    }
    return Object.freeze({ format: 'mach-o', arch: targetArch })
  }
  if (platform === 'win32') {
    if (peArchitecture(bytes) !== targetArch) {
      fail('PAPERCLIP_RUNTIME_ARCH_MISMATCH', 'PE runtime architecture drifted')
    }
    return Object.freeze({ format: 'pe', arch: targetArch })
  }
  if (elfArchitecture(bytes) !== targetArch) {
    fail('PAPERCLIP_RUNTIME_ARCH_MISMATCH', 'ELF runtime architecture drifted')
  }
  return Object.freeze({ format: 'elf', arch: targetArch })
}

function flattenedResourceText(value) {
  if (typeof value === 'string') return value
  if (!isPlainObject(value)) return ''
  return Object.values(value)
    .filter((child) => typeof child === 'string' || Array.isArray(child))
    .flatMap((child) => (Array.isArray(child) ? child : [child]))
    .filter((child) => typeof child === 'string')
    .join('\n')
}

function assertNoDuplicateResources(builderConfig) {
  if (
    !isPlainObject(builderConfig) ||
    !Array.isArray(builderConfig.extraResources) ||
    !Array.isArray(builderConfig.asarUnpack)
  ) {
    fail('PAPERCLIP_BUILDER_CONFIG_INVALID', 'Builder resource configuration is not explicit')
  }
  const resourceText = builderConfig.extraResources.map(flattenedResourceText).join('\n')
  const unpackText = builderConfig.asarUnpack.map(flattenedResourceText).join('\n')
  if (
    /(?:^|[\\/\n])\.paperclip-dist(?:[\\/\n]|$)/i.test(resourceText) ||
    /(?:^|[\\/\n])\.paperclip-dist(?:[\\/\n]|$)/i.test(unpackText) ||
    /(?:^|[\\/\n])paperclip-runtime(?:[\\/\n]|$)/i.test(resourceText) ||
    /(?:^|[\\/\n])paperclip-runtime(?:[\\/\n]|$)/i.test(unpackText)
  ) {
    fail('PAPERCLIP_RUNTIME_RESOURCE_DUPLICATE', 'Paperclip runtime resource is duplicated')
  }
}

function assertNoDuplicateManagedAgentResources(builderConfig) {
  if (!isPlainObject(builderConfig) || !Array.isArray(builderConfig.extraResources)) {
    fail('AGENT_TOOLCHAIN_BUILDER_CONFIG_INVALID', 'Managed agent resource configuration is not explicit')
  }
  const resourceText = builderConfig.extraResources.map(flattenedResourceText).join('\n')
  if (
    /(?:^|[\\/\n])cc-switch-core(?:[\\/\n]|$)/i.test(resourceText) ||
    /(?:^|[\\/\n])agent-toolchains(?:[\\/\n]|$)/i.test(resourceText)
  ) {
    fail('AGENT_TOOLCHAIN_RESOURCE_DUPLICATE', 'Managed agent resource is duplicated')
  }
}

function assertImmediateDirectory(directory, code, label) {
  let stat
  try {
    stat = fs.lstatSync(directory)
  } catch {
    fail(code, `${label} is absent`)
  }
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || !stat.isDirectory() || stat.isSymbolicLink()) {
    fail(code, `${label} is invalid`)
  }
}

async function applyManagedAgentResourceSelection({
  repositoryRoot,
  bundleRoot,
  platform,
  arch,
  builderConfig,
  stagingRoot
} = {}) {
  const platformId = `${platform}-${arch}`
  if (!['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64'].includes(platformId)) {
    return Object.freeze({ schemaVersion: 1, state: 'unsupported_target', target: platformId })
  }
  assertImmediateDirectory(repositoryRoot, 'AGENT_TOOLCHAIN_RESOURCE_INVALID', 'Repository root')
  assertImmediateDirectory(bundleRoot, 'AGENT_TOOLCHAIN_RESOURCE_INVALID', 'CC Switch Core bundle root')
  assertNoDuplicateManagedAgentResources(builderConfig)

  let verification
  let registry
  try {
    const buildModule = await import(
      pathToFileURL(path.join(repositoryRoot, 'scripts/agent-toolchains/build-cc-switch-core.mjs')).href
    )
    const registryModule = await import(
      pathToFileURL(path.join(repositoryRoot, 'src/main/agentToolchains/LockedToolRegistry.js')).href
    )
    verification = buildModule.verifyCcSwitchCoreBundle({ bundleRoot, repositoryRoot, platformId })
    registry = registryModule.loadLockedToolRegistry({ repositoryRoot })
  } catch (error) {
    fail(
      'AGENT_TOOLCHAIN_RESOURCE_INVALID',
      typeof error?.code === 'string'
        ? `Managed agent resource verification failed: ${error.code}`
        : 'Managed agent resource verification failed'
    )
  }
  const selection = registry.select('cc-switch', platformId)
  if (
    selection.platform.availability !== 'existing_authority' ||
    selection.platform.authority.kind !== 'cc_switch_core'
  ) {
    fail('AGENT_TOOLCHAIN_RESOURCE_INVALID', 'CC Switch Core registry authority drifted')
  }

  const lockSources = Object.freeze([
    Object.freeze({
      from: path.join(repositoryRoot, 'config/agent-toolchains.lock.json'),
      to: 'agent-toolchains/agent-toolchains.lock.json'
    }),
    Object.freeze({
      from: path.join(repositoryRoot, 'config/cc-switch-core.lock.json'),
      to: 'agent-toolchains/cc-switch-core.lock.json'
    })
  ])
  const noticeSource = path.join(repositoryRoot, 'third_party', 'agent-toolchains')
  assertImmediateDirectory(
    noticeSource,
    'AGENT_TOOLCHAIN_RESOURCE_INVALID',
    'Agent toolchain notice root'
  )
  let coreSource = bundleRoot
  let packagedLocks = lockSources
  let packagedNoticeSource = noticeSource
  if (stagingRoot !== undefined) {
    assertImmediateDirectory(stagingRoot, 'AGENT_TOOLCHAIN_STAGING_INVALID', 'Managed agent staging root')
    coreSource = path.join(stagingRoot, 'cc-switch-core-source')
    const locksRoot = path.join(stagingRoot, 'agent-toolchains-source')
    packagedNoticeSource = path.join(stagingRoot, 'agent-toolchain-notices-source')
    if (
      fs.existsSync(coreSource) ||
      fs.existsSync(locksRoot) ||
      fs.existsSync(packagedNoticeSource)
    ) {
      fail('AGENT_TOOLCHAIN_STAGING_INVALID', 'Managed agent staging root was reused')
    }
    fs.cpSync(bundleRoot, coreSource, {
      errorOnExist: true,
      force: false,
      preserveTimestamps: true,
      recursive: true
    })
    fs.mkdirSync(locksRoot, { mode: 0o700 })
    fs.cpSync(noticeSource, packagedNoticeSource, {
      errorOnExist: true,
      force: false,
      preserveTimestamps: true,
      recursive: true
    })
    packagedLocks = lockSources.map((entry) => {
      const destination = path.join(locksRoot, path.basename(entry.from))
      fs.copyFileSync(entry.from, destination, fs.constants.COPYFILE_EXCL)
      return Object.freeze({ from: destination, to: entry.to })
    })
  }

  builderConfig.extraResources.push({ from: coreSource, to: 'cc-switch-core', filter: ['**/*'] })
  for (const entry of packagedLocks) builderConfig.extraResources.push(entry)
  builderConfig.extraResources.push({
    from: packagedNoticeSource,
    to: 'agent-toolchains/notices',
    filter: ['**/*']
  })
  return Object.freeze({
    bundleDigest: verification.bundleDigest,
    coreVersion: verification.coreVersion,
    registryDigest: registry.registryDigest,
    schemaVersion: 1,
    source: coreSource,
    state: 'verified',
    target: platformId
  })
}

function verifyWindowsHelper({ runtimeRoot, manifest, verifyWindowsSignature }) {
  if (
    manifest.processTree.implementation !== 'windows-job-object-helper' ||
    !isPlainObject(manifest.processTree.helper) ||
    manifest.processTree.helper.state !== 'finalized' ||
    !isPlainObject(manifest.processTree.helper.artifact)
  ) {
    fail('PAPERCLIP_WINDOWS_HELPER_MISSING', 'Windows Job helper is not finalized')
  }
  const expected = manifest.processTree.helper.artifact
  let helper
  try {
    helper = readManifestFile(
      runtimeRoot,
      manifest,
      'bin/paperclip-job-object-helper.exe',
      'windows-job-helper'
    )
  } catch (error) {
    if (error instanceof PaperclipBeforePackError) {
      fail('PAPERCLIP_WINDOWS_HELPER_MISSING', 'Windows Job helper bytes are unavailable')
    }
    throw error
  }
  if (
    helper.entry.sha256 !== expected.sha256 ||
    expected.abi !== 'x64-pc-windows-msvc' ||
    expected.peMachine !== 'AMD64' ||
    expected.signatureStatus !== 'valid' ||
    typeof expected.publisher !== 'string' ||
    expected.publisher.length === 0 ||
    !THUMBPRINT_PATTERN.test(expected.publisherThumbprint)
  ) {
    fail('PAPERCLIP_WINDOWS_HELPER_MISSING', 'Windows Job helper manifest identity drifted')
  }
  const binary = inspectExecutable(helper.bytes, 'win32', 'x64', false)
  if (typeof verifyWindowsSignature !== 'function') {
    fail('PAPERCLIP_WINDOWS_HELPER_SIGNATURE_INVALID', 'Windows signature verifier is unavailable')
  }
  let signature
  try {
    signature = verifyWindowsSignature({ file: helper.absolute, expected })
  } catch {
    signature = null
  }
  if (
    !isPlainObject(signature) ||
    signature.status !== 'valid' ||
    signature.publisher !== expected.publisher ||
    signature.publisherThumbprint !== expected.publisherThumbprint
  ) {
    fail('PAPERCLIP_WINDOWS_HELPER_SIGNATURE_INVALID', 'Windows Job helper signature drifted')
  }
  return Object.freeze({ ...binary, signature: 'valid' })
}

function selectPaperclipRuntime({
  repositoryRoot,
  platform,
  arch,
  builderConfig,
  verifyWindowsSignature
} = {}) {
  const target = `${platform}-${arch}`
  if (typeof repositoryRoot !== 'string' || !path.isAbsolute(repositoryRoot) || !TARGETS.has(target)) {
    fail('PAPERCLIP_RUNTIME_TARGET_INVALID', 'Paperclip packaging target is invalid')
  }
  assertNoDuplicateResources(builderConfig)
  const runtimeRoot = path.join(repositoryRoot, '.paperclip-dist', target, 'runtime')
  assertRuntimeDirectory(runtimeRoot)
  const { manifest, manifestBytes } = readManifest(runtimeRoot, platform, arch)
  const node = readManifestFile(runtimeRoot, manifest, 'bin/node', 'executable')
  const postgres = readManifestFile(runtimeRoot, manifest, 'bin/postgres', 'executable')
  const selection = {
    schemaVersion: 1,
    target,
    source: runtimeRoot,
    destination: 'paperclip-runtime',
    runtimeManifestDigest: sha256(manifestBytes),
    executables: Object.freeze({
      node: inspectExecutable(node.bytes, platform, arch, false),
      postgres: inspectExecutable(postgres.bytes, platform, arch, platform === 'darwin')
    })
  }
  if (platform === 'win32') {
    selection.helper = verifyWindowsHelper({ runtimeRoot, manifest, verifyWindowsSignature })
  }
  return Object.freeze(selection)
}

function applyPaperclipRuntimeSelection(input) {
  const verifiedSelection = selectPaperclipRuntime(input)
  let selection = verifiedSelection
  if (input.stagingRoot !== undefined) {
    let stagingStat
    try {
      stagingStat = fs.lstatSync(input.stagingRoot)
    } catch {
      fail('PAPERCLIP_RUNTIME_STAGING_INVALID', 'Paperclip runtime staging root is absent')
    }
    if (
      typeof input.stagingRoot !== 'string' ||
      !path.isAbsolute(input.stagingRoot) ||
      !stagingStat.isDirectory() ||
      stagingStat.isSymbolicLink()
    ) {
      fail('PAPERCLIP_RUNTIME_STAGING_INVALID', 'Paperclip runtime staging root is invalid')
    }
    const stagedRuntimeRoot = path.join(input.stagingRoot, 'paperclip-runtime-source')
    if (fs.existsSync(stagedRuntimeRoot)) {
      fail('PAPERCLIP_RUNTIME_STAGING_INVALID', 'Paperclip runtime staging root was reused')
    }
    fs.cpSync(verifiedSelection.source, stagedRuntimeRoot, {
      errorOnExist: true,
      force: false,
      preserveTimestamps: true,
      recursive: true
    })
    selection = Object.freeze({ ...verifiedSelection, source: stagedRuntimeRoot })
  }
  input.builderConfig.extraResources.push({
    from: selection.source,
    to: selection.destination,
    filter: ['**/*']
  })
  return selection
}

async function beforePack(context) {
  if (
    context === null ||
    typeof context !== 'object' ||
    Array.isArray(context) ||
    context.packager === null ||
    typeof context.packager !== 'object' ||
    Array.isArray(context.packager) ||
    !isPlainObject(context.packager.config)
  ) {
    fail('PAPERCLIP_BUILDER_CONFIG_INVALID', 'electron-builder context is invalid')
  }
  const repositoryRoot = context.appDir ?? context.packager?.info?.projectDir
  const platform = context.electronPlatformName
  const arch = typeof context.arch === 'string' ? context.arch : ELECTRON_BUILDER_ARCH[context.arch]
  const builderConfig = context.packager.config
  const stagingRoot =
    typeof process.env.GITHAVE_PAPERCLIP_PACKAGE_STAGING_ROOT === 'string' &&
    process.env.GITHAVE_PAPERCLIP_PACKAGE_STAGING_ROOT.length > 0
      ? process.env.GITHAVE_PAPERCLIP_PACKAGE_STAGING_ROOT
      : undefined
  const paperclip = applyPaperclipRuntimeSelection({
    repositoryRoot,
    platform,
    arch,
    builderConfig,
    stagingRoot,
    verifyWindowsSignature: context.verifyWindowsSignature
  })
  const bundleRoot =
    typeof process.env.GITHAVE_CC_SWITCH_CORE_ROOT === 'string' &&
    process.env.GITHAVE_CC_SWITCH_CORE_ROOT.length > 0
      ? process.env.GITHAVE_CC_SWITCH_CORE_ROOT
      : undefined
  if (
    ['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64'].includes(`${platform}-${arch}`) &&
    stagingRoot !== undefined &&
    bundleRoot === undefined
  ) {
    fail('AGENT_TOOLCHAIN_RESOURCE_INVALID', 'Official package flow requires the CC Switch Core bundle')
  }
  const agentToolchains =
    bundleRoot === undefined
      ? Object.freeze({ schemaVersion: 1, state: 'not_requested', target: `${platform}-${arch}` })
      : await applyManagedAgentResourceSelection({
          repositoryRoot,
          bundleRoot,
          platform,
          arch,
          builderConfig,
          stagingRoot
        })
  return Object.freeze({ ...paperclip, agentToolchains })
}

module.exports = beforePack
module.exports.PaperclipBeforePackError = PaperclipBeforePackError
module.exports.applyPaperclipRuntimeSelection = applyPaperclipRuntimeSelection
module.exports.applyManagedAgentResourceSelection = applyManagedAgentResourceSelection
module.exports.selectPaperclipRuntime = selectPaperclipRuntime
