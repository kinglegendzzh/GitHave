#!/usr/bin/env node

import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

import {
  canonicalRuntimeInputLockDigest,
  selectRuntimeInput,
  validateRuntimeInputLock
} from '../../src/main/paperclip/runtimeInputLock.js'
import { canonicalExecutablePluginClosureDigest } from '../../src/main/paperclip/executablePluginClosureDigest.js'
import { canonicalSourceLockDigest, validateSourceLock } from './verify-source-lock.mjs'
import {
  buildOfflineReplayCopyOptions,
  resolveVerifiedPnpmStore
} from './acquire-upstream.mjs'
import { buildEmbedBundle, verifyEmbedBundleDirectory } from './build-embed.mjs'
import { fetchRuntimeInputs } from './fetch-runtime-inputs.mjs'
import {
  createProductionBuildPlan,
  createRuntimeSourceProfiles
} from './runtime-source-profiles.mjs'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/
const EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-29.json'
const EPOCH_THIRTY_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-30.json'
const OPERATION_TRANSPORT_PATCH_PATH =
  'vendor/paperclip/patches/1001-locked-operation-transport.patch'
const WORLD_LIFECYCLE_PATCH_PATH =
  'vendor/paperclip/patches/1002-world-lifecycle-adapter.patch'
const WORLD_ROUTER_ISOLATION_PATCH_PATH =
  'vendor/paperclip/patches/1003-world-router-isolation.patch'
const EMBEDDED_WORKSPACE_UI_PATCH_PATH =
  'vendor/paperclip/patches/1004-embedded-workspace-ui.patch'
const WORKSPACE_ROUTE_ISOLATION_PATCH_PATH =
  'vendor/paperclip/patches/1005-workspace-route-isolation.patch'
const LITERAL_OPERATION_CALLSITES_PATCH_PATH =
  'vendor/paperclip/patches/1006-literal-operation-callsites.patch'
const EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH_PATH =
  'vendor/paperclip/patches/1007-embedded-managed-cli-engine-policy.patch'
const VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH_PATH =
  'vendor/paperclip/patches/1008-verified-cli-executable-authority.patch'
const MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH_PATH =
  'vendor/paperclip/patches/1009-managed-workspace-session-continuity.patch'
const HELD_CLI_SPAWN_CUSTODY_PATCH_PATH =
  'vendor/paperclip/patches/1010-held-cli-spawn-custody.patch'
const HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH_PATH =
  'vendor/paperclip/patches/1011-held-cli-environment-probe-custody.patch'
const HELD_CLI_CUSTODY_BASENAME_PATCH_PATH =
  'vendor/paperclip/patches/1012-held-cli-custody-basename.patch'
const EPOCH_TWENTY_FIVE_RUNTIME_PATCH_PATHS = Object.freeze([
  OPERATION_TRANSPORT_PATCH_PATH,
  WORLD_LIFECYCLE_PATCH_PATH,
  WORLD_ROUTER_ISOLATION_PATCH_PATH,
  EMBEDDED_WORKSPACE_UI_PATCH_PATH,
  WORKSPACE_ROUTE_ISOLATION_PATCH_PATH,
  LITERAL_OPERATION_CALLSITES_PATCH_PATH,
  EMBEDDED_MANAGED_CLI_ENGINE_POLICY_PATCH_PATH,
  VERIFIED_CLI_EXECUTABLE_AUTHORITY_PATCH_PATH,
  MANAGED_WORKSPACE_SESSION_CONTINUITY_PATCH_PATH,
  HELD_CLI_SPAWN_CUSTODY_PATCH_PATH,
  HELD_CLI_ENVIRONMENT_PROBE_CUSTODY_PATCH_PATH,
  HELD_CLI_CUSTODY_BASENAME_PATCH_PATH,
  'vendor/paperclip/patches/1013-upstream-app-restore.patch',
  'vendor/paperclip/patches/1014-trusted-bootstrap-context.patch',
  'vendor/paperclip/patches/1015-embedded-api-adapter.patch',
  'vendor/paperclip/patches/1016-embedded-query-semantics.patch',
  'vendor/paperclip/patches/1017-embedded-capability-profile.patch',
  'vendor/paperclip/patches/1018-embedded-first-use.patch',
  'vendor/paperclip/patches/1019-embedded-core-i18n.patch',
  'vendor/paperclip/patches/1020-embedded-theme-bridge.patch',
  'vendor/paperclip/patches/1021-embedded-issues-core-closure.patch',
  'vendor/paperclip/patches/1022-embedded-issues-operation-authority.patch',
  'vendor/paperclip/patches/1023-embedded-core-views-closure.patch',
  'vendor/paperclip/patches/1024-core-remediation.patch',
  'vendor/paperclip/patches/1025-embedded-surface-remediation.patch',
  'vendor/paperclip/patches/1026-embedded-locale-fallback.patch',
  'vendor/paperclip/patches/1027-embedded-issue-dialog-close.patch',
  'vendor/paperclip/patches/1028-embedded-claude-strict-tool-surface.patch',
  'vendor/paperclip/patches/1029-embedded-core-ux-polish.patch',
  'vendor/paperclip/patches/1030-embedded-production-core.patch',
  'vendor/paperclip/patches/1031-embedded-core-visual-system.patch',
  'vendor/paperclip/patches/1032-embedded-dual-mode-shell.patch'
])
const EPOCH_TWENTY_SIX_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_FIVE_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1033-embedded-native-professional-mode.patch'
])
const EPOCH_TWENTY_SEVEN_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_SIX_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1034-professional-ui-locale-bootstrap.patch',
  'vendor/paperclip/patches/1035-embedded-simple-mode-hardening.patch',
  'vendor/paperclip/patches/1036-embedded-simple-mode-isolation.patch'
])
const EPOCH_TWENTY_EIGHT_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_SEVEN_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1037-embedded-simple-mode-visual-system-v4.patch'
])
const EPOCH_TWENTY_NINE_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_EIGHT_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1038-embedded-simple-mode-visual-system-v5.patch'
])
const EPOCH_THIRTY_RUNTIME_PATCH_PATHS = Object.freeze([
  ...EPOCH_TWENTY_NINE_RUNTIME_PATCH_PATHS,
  'vendor/paperclip/patches/1039-embedded-simple-dashboard-i18n-v6.patch'
])
const MUTABLE_ROOTS = new Set([
  'attachments',
  'cache',
  'data',
  'database',
  'db',
  'logs',
  'run',
  'temp',
  'tmp',
  'uploads',
  'userdata'
])
const RESERVED_EVIDENCE_FILES = new Set([
  'runtime-manifest.json',
  'sbom.spdx.json',
  'THIRD_PARTY_NOTICES.txt'
])
const REQUIRED_KINDS = Object.freeze([
  'server-entry',
  'ui-iife',
  'ui-web-index',
  'migration',
  'skill',
  'license',
  'supervisor'
])
const require = createRequire(import.meta.url)
const lzma = require('lzma-native')
const esbuild = require('esbuild')
const esbuildPackage = require('esbuild/package.json')
const LOCKED_ESBUILD_VERSION = '0.25.3'

export class RuntimeAssemblerError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RuntimeAssemblerError'
    this.code = code
  }
}

function fail(code, message) {
  throw new RuntimeAssemblerError(code, message)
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
  fail('RUNTIME_ASSEMBLER_INPUT_INVALID', 'Assembler input contains non-canonical data')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha256Json(value) {
  return sha256(canonicalJson(value))
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
}

function assertRelativePath(value, code, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    path.posix.normalize(value) !== value ||
    value === '.' ||
    value.startsWith('../')
  ) {
    fail(code, `${label} must be a normalized relative POSIX path`)
  }
  return value
}

function resolveInside(root, relativePath, code, label) {
  assertRelativePath(relativePath, code, label)
  const resolvedRoot = path.resolve(root)
  const resolved = path.resolve(resolvedRoot, ...relativePath.split('/'))
  if (!resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    fail(code, `${label} escaped its root`)
  }
  return resolved
}

function cloneWithoutExecutablePlugins(lock) {
  return { ...structuredClone(lock), coreExecutablePlugins: [] }
}

function hasEpochThirtyRuntimePatchTail(patches) {
  return (
    Array.isArray(patches) &&
    EPOCH_THIRTY_RUNTIME_PATCH_PATHS.every(
      (expected, index) =>
        patches.at(index - EPOCH_THIRTY_RUNTIME_PATCH_PATHS.length)?.file === expected
    )
  )
}

function validateBaseLocks({ repositoryRoot, sourceLock, runtimeInputLock, target }) {
  if (
    sourceLock.schemaVersion !== 30 ||
    sourceLock.lockEpoch !== 30 ||
    sourceLock.state !== 'complete' ||
    !hasEpochThirtyRuntimePatchTail(sourceLock.patches)
  ) {
    fail('RUNTIME_ASSEMBLER_INPUT_INVALID', 'Assembler requires the complete epoch-30 source lock')
  }
  validateSourceLock({
    lock: cloneWithoutExecutablePlugins(sourceLock),
    mode: 'release',
    repositoryRoot,
    sourceLockPath: EPOCH_THIRTY_SOURCE_LOCK_PATH,
    through: null
  })
  validateRuntimeInputLock(cloneWithoutExecutablePlugins(runtimeInputLock))
  return selectRuntimeInput(cloneWithoutExecutablePlugins(runtimeInputLock), target)
}

export { canonicalExecutablePluginClosureDigest }

function validatePluginModule(module, label) {
  exactKeys(
    module,
    ['moduleId', 'sha256', 'size', 'dependencies'],
    'EXECUTABLE_PLUGIN_CLOSURE_INVALID',
    label
  )
  assertRelativePath(module.moduleId, 'EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label}.moduleId`)
  if (
    !SHA256_PATTERN.test(module.sha256) ||
    !Number.isSafeInteger(module.size) ||
    module.size <= 0 ||
    !Array.isArray(module.dependencies) ||
    module.dependencies.some((dependency) => typeof dependency !== 'string')
  ) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label} is incomplete`)
  }
}

function validatePluginRecord(plugin, target, label) {
  exactKeys(
    plugin,
    [
      'id',
      'version',
      'executionSurface',
      'sourceLockEntry',
      'platform',
      'arch',
      'license',
      'provenance',
      'closure'
    ],
    'EXECUTABLE_PLUGIN_CLOSURE_INVALID',
    label
  )
  if (
    !ID_PATTERN.test(plugin.id) ||
    !VERSION_PATTERN.test(plugin.version) ||
    plugin.executionSurface !== 'server' ||
    plugin.platform !== target.platform ||
    plugin.arch !== target.arch ||
    plugin.sourceLockEntry !== `${plugin.id}@${plugin.version}` ||
    typeof plugin.license !== 'string' ||
    plugin.license.length === 0 ||
    typeof plugin.provenance !== 'string' ||
    plugin.provenance.length < 16
  ) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label} identity is incomplete`)
  }
  const closure = plugin.closure
  const isSingleFile = closure?.format === 'single-file-esm-v1'
  const isModuleGraph = closure?.format === 'module-graph-v1'
  exactKeys(
    closure,
    isSingleFile ? ['format', 'digest', 'modules'] : ['format', 'digest', 'loader', 'modules'],
    'EXECUTABLE_PLUGIN_CLOSURE_INVALID',
    `${label}.closure`
  )
  if (
    (!isSingleFile && !isModuleGraph) ||
    !SHA256_PATTERN.test(closure.digest) ||
    !Array.isArray(closure.modules) ||
    closure.modules.length === 0
  ) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label}.closure format is invalid`)
  }
  if (isModuleGraph) {
    exactKeys(
      closure.loader,
      ['version', 'sha256'],
      'EXECUTABLE_PLUGIN_CLOSURE_INVALID',
      `${label}.closure.loader`
    )
    if (
      closure.loader.version !== 'githave-content-addressed-esm-v1' ||
      !SHA256_PATTERN.test(closure.loader.sha256)
    ) {
      fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label}.closure loader is not locked`)
    }
  }
  const moduleIds = []
  for (const [index, module] of closure.modules.entries()) {
    validatePluginModule(module, `${label}.closure.modules[${index}]`)
    moduleIds.push(module.moduleId)
  }
  if (
    new Set(moduleIds).size !== moduleIds.length ||
    [...moduleIds].sort(compareCodePoints).some((moduleId, index) => moduleId !== moduleIds[index])
  ) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label}.closure module order is not canonical`)
  }
  const moduleIdSet = new Set(moduleIds)
  for (const module of closure.modules) {
    if (
      new Set(module.dependencies).size !== module.dependencies.length ||
      module.dependencies.some((dependency) => !moduleIdSet.has(dependency))
    ) {
      fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label}.closure dependency escaped the graph`)
    }
  }
  if (
    isSingleFile &&
    (closure.modules.length !== 1 || closure.modules[0].dependencies.length !== 0)
  ) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label}.closure is not a single-file graph`)
  }
  if (closure.digest !== canonicalExecutablePluginClosureDigest(closure)) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', `${label}.closure digest drifted`)
  }
}

function validateExecutablePlugins(sourcePlugins, runtimePlugins, target) {
  if (!Array.isArray(sourcePlugins) || !Array.isArray(runtimePlugins)) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', 'Executable plugin allowlists must be arrays')
  }
  if (canonicalJson(sourcePlugins) !== canonicalJson(runtimePlugins)) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', 'Source and runtime plugin closures differ')
  }
  const identities = []
  runtimePlugins.forEach((plugin, index) => {
    validatePluginRecord(plugin, target, `coreExecutablePlugins[${index}]`)
    identities.push(`${plugin.id}@${plugin.version}`)
  })
  if (new Set(identities).size !== identities.length) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', 'Executable plugin identity is duplicated')
  }
  return structuredClone(runtimePlugins)
}

function validateVerifiedCache(verifiedCache, target) {
  exactKeys(
    verifiedCache,
    ['status', 'target'],
    'RUNTIME_INPUT_CACHE_UNVERIFIED',
    'verified cache receipt'
  )
  if (
    verifiedCache.status !== 'verified' ||
    verifiedCache.target !== `${target.platform}-${target.arch}`
  ) {
    fail('RUNTIME_INPUT_CACHE_UNVERIFIED', 'Runtime input cache is not verified for this target')
  }
}

function validateDriver(driver) {
  const methods = ['patchSource', 'install', 'build', 'collect', 'inspectExecutable', 'cleanup']
  if (!isPlainObject(driver) || methods.some((method) => typeof driver[method] !== 'function')) {
    fail('RUNTIME_ASSEMBLER_DRIVER_INVALID', 'Assembler driver is incomplete')
  }
}

function validateStepResult(result, code, label) {
  if (!isPlainObject(result) || result.exitCode !== 0) {
    fail(code, `${label} failed`)
  }
}

function validateDescriptor(descriptor, workspaceRoot, plugins) {
  const allowed = ['destination', 'sourcePath', 'kind', 'pluginId', 'moduleId']
  const required = descriptor?.kind === 'plugin-module' ? allowed : allowed.slice(0, 3)
  exactKeys(descriptor, required, 'RUNTIME_CLOSURE_RECEIPT_INVALID', 'runtime file descriptor')
  const destination = assertRelativePath(
    descriptor.destination,
    'RUNTIME_CLOSURE_RECEIPT_INVALID',
    'runtime destination'
  )
  if (RESERVED_EVIDENCE_FILES.has(destination)) {
    fail('RUNTIME_CLOSURE_RECEIPT_INVALID', 'Build receipt cannot supply assembler evidence files')
  }
  const firstSegment = destination.split('/')[0].toLowerCase()
  if (MUTABLE_ROOTS.has(firstSegment)) {
    fail('RUNTIME_MUTABLE_CONTENT_FORBIDDEN', 'Mutable content cannot enter the immutable runtime')
  }
  if (typeof descriptor.sourcePath !== 'string') {
    fail('RUNTIME_CLOSURE_RECEIPT_INVALID', 'Runtime source path is missing')
  }
  const resolvedWorkspace = path.resolve(workspaceRoot)
  const resolvedSource = path.resolve(descriptor.sourcePath)
  if (!resolvedSource.startsWith(`${resolvedWorkspace}${path.sep}`)) {
    fail('RUNTIME_CLOSURE_RECEIPT_INVALID', 'Runtime source escaped the patched workspace')
  }
  let stats
  try {
    stats = fs.lstatSync(resolvedSource)
  } catch {
    fail('RUNTIME_REQUIRED_CLOSURE_MISSING', 'Runtime source file is missing')
  }
  if (!stats.isFile() || stats.isSymbolicLink()) {
    fail('RUNTIME_CLOSURE_RECEIPT_INVALID', 'Runtime source must be an immediate regular file')
  }
  if (descriptor.kind === 'plugin-module') {
    const plugin = plugins.find((candidate) => candidate.id === descriptor.pluginId)
    const module = plugin?.closure.modules.find(
      (candidate) => candidate.moduleId === descriptor.moduleId
    )
    const bytes = fs.readFileSync(resolvedSource)
    if (
      !plugin ||
      !module ||
      destination !== `plugins/${plugin.id}/${module.moduleId}` ||
      bytes.length !== module.size ||
      sha256(bytes) !== module.sha256
    ) {
      fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', 'Plugin module bytes escaped the locked graph')
    }
  }
  return { ...descriptor, destination, sourcePath: resolvedSource, stats }
}

function validateClosure(receipt, workspaceRoot, plugins, target) {
  if (!isPlainObject(receipt) || !Array.isArray(receipt.files)) {
    fail('RUNTIME_CLOSURE_RECEIPT_INVALID', 'Assembler requires a closed file-list receipt')
  }
  if (receipt.filesystemFallbackUsed === true) {
    fail('RUNTIME_FILESYSTEM_FALLBACK_FORBIDDEN', 'Filesystem fallback is forbidden')
  }
  const files = receipt.files.map((descriptor) =>
    validateDescriptor(descriptor, workspaceRoot, plugins)
  )
  const destinations = files.map((file) => file.destination)
  if (new Set(destinations).size !== destinations.length) {
    fail('RUNTIME_CLOSURE_RECEIPT_INVALID', 'Runtime file list contains duplicate destinations')
  }
  files.sort((left, right) => compareCodePoints(left.destination, right.destination))
  for (const kind of REQUIRED_KINDS) {
    if (!files.some((file) => file.kind === kind)) {
      fail('RUNTIME_REQUIRED_CLOSURE_MISSING', `Runtime closure is missing ${kind}`)
    }
  }
  for (const executable of ['bin/node', 'bin/postgres']) {
    if (!files.some((file) => file.kind === 'executable' && file.destination === executable)) {
      fail('RUNTIME_REQUIRED_CLOSURE_MISSING', `Runtime closure is missing ${executable}`)
    }
  }
  const lockedPluginModules = plugins.flatMap((plugin) =>
    plugin.closure.modules.map((module) => `plugins/${plugin.id}/${module.moduleId}`)
  )
  const actualPluginModules = files
    .filter((file) => file.kind === 'plugin-module')
    .map((file) => file.destination)
  if (canonicalJson(actualPluginModules) !== canonicalJson(lockedPluginModules)) {
    fail('EXECUTABLE_PLUGIN_CLOSURE_INVALID', 'Runtime plugin file closure is not exact')
  }
  if (target.platform === 'win32') {
    if (!files.some((file) => file.destination === 'bin/paperclip-job-object-helper.exe')) {
      fail('RUNTIME_REQUIRED_CLOSURE_MISSING', 'Windows helper is missing from runtime closure')
    }
  }
  return files
}

function validatePackageInventory(inventory) {
  if (!Array.isArray(inventory) || inventory.length === 0) {
    fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Runtime package license inventory is empty')
  }
  const normalized = inventory.map((record, index) => {
    exactKeys(
      record,
      ['name', 'version', 'license', 'packageJsonSha256', 'licenseFiles'],
      'RUNTIME_LICENSE_INVENTORY_INVALID',
      `packageInventory[${index}]`
    )
    if (
      typeof record.name !== 'string' ||
      record.name.length === 0 ||
      !VERSION_PATTERN.test(record.version) ||
      typeof record.license !== 'string' ||
      record.license.length === 0 ||
      !SHA256_PATTERN.test(record.packageJsonSha256) ||
      !Array.isArray(record.licenseFiles)
    ) {
      fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Runtime package identity or license is invalid')
    }
    const licenseFiles = record.licenseFiles.map((licenseFile, licenseIndex) => {
      exactKeys(
        licenseFile,
        ['path', 'sha256', 'size'],
        'RUNTIME_LICENSE_INVENTORY_INVALID',
        `packageInventory[${index}].licenseFiles[${licenseIndex}]`
      )
      const licensePath = assertRelativePath(
        licenseFile.path,
        'RUNTIME_LICENSE_INVENTORY_INVALID',
        'package license path'
      )
      if (
        !SHA256_PATTERN.test(licenseFile.sha256) ||
        !Number.isSafeInteger(licenseFile.size) ||
        licenseFile.size <= 0
      ) {
        fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Runtime package license file is invalid')
      }
      return { ...licenseFile, path: licensePath }
    })
    const paths = licenseFiles.map((file) => file.path)
    if (
      new Set(paths).size !== paths.length ||
      [...paths]
        .sort(compareCodePoints)
        .some((filePath, pathIndex) => filePath !== paths[pathIndex])
    ) {
      fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Package license files are not canonical')
    }
    return { ...record, licenseFiles }
  })
  const identities = normalized.map((record) => `${record.name}@${record.version}`)
  if (
    new Set(identities).size !== identities.length ||
    [...identities]
      .sort(compareCodePoints)
      .some((identity, index) => identity !== identities[index])
  ) {
    fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Runtime package inventory is not canonical')
  }
  return structuredClone(normalized)
}

function expectedExecutableFormat(platform) {
  if (platform === 'darwin') return 'mach-o'
  if (platform === 'linux') return 'elf'
  return 'pe'
}

async function inspectExecutables(files, driver, target) {
  const executableFiles = files.filter(
    (file) => file.kind === 'executable' || file.kind === 'postgres-native'
  )
  for (const file of executableFiles) {
    const inspection = await driver.inspectExecutable({
      destination: file.destination,
      sourcePath: file.sourcePath,
      expectedPlatform: target.platform,
      expectedArch: target.arch
    })
    const architectures = inspection?.architectures
    const darwinArchitecturesInvalid =
      target.platform === 'darwin' &&
      (!Array.isArray(architectures) ||
        architectures.length === 0 ||
        new Set(architectures).size !== architectures.length ||
        architectures.some((architecture) => !['arm64', 'x64'].includes(architecture)) ||
        !architectures.includes(target.arch) ||
        (file.kind !== 'postgres-native' &&
          file.destination !== 'bin/postgres' &&
          (architectures.length !== 1 || architectures[0] !== target.arch)))
    if (
      !isPlainObject(inspection) ||
      inspection.format !== expectedExecutableFormat(target.platform) ||
      inspection.platform !== target.platform ||
      inspection.arch !== target.arch ||
      !Array.isArray(inspection.dynamicDependencies) ||
      darwinArchitecturesInvalid
    ) {
      fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Runtime executable identity drifted')
    }
  }
}

function copyRuntimeFiles(files, assemblyRoot) {
  const manifestFiles = []
  for (const file of files) {
    const destination = resolveInside(
      assemblyRoot,
      file.destination,
      'RUNTIME_CLOSURE_RECEIPT_INVALID',
      'runtime destination'
    )
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o755 })
    fs.copyFileSync(file.sourcePath, destination, fs.constants.COPYFILE_EXCL)
    const executable = (file.stats.mode & 0o111) !== 0
    fs.chmodSync(destination, executable ? 0o755 : 0o644)
    const bytes = fs.readFileSync(destination)
    manifestFiles.push({
      path: file.destination,
      sha256: sha256(bytes),
      size: bytes.length,
      executable,
      kind: file.kind
    })
  }
  return manifestFiles
}

function copyLockedAuthorityFiles({ assemblyRoot, manifestFiles, repositoryRoot, sourceLock }) {
  const authorityRecords = [
    ['operation-catalog', sourceLock.operationCatalog],
    ['operation-schema-registry', sourceLock.operationSchemaRegistry]
  ]
  for (const [kind, record] of authorityRecords) {
    if (
      !isPlainObject(record) ||
      typeof record.path !== 'string' ||
      !SHA256_PATTERN.test(record.canonicalSha256)
    ) {
      fail('RUNTIME_ASSEMBLER_INPUT_INVALID', 'Runtime authority binding is incomplete')
    }
    const sourcePath = resolveInside(
      repositoryRoot,
      record.path,
      'RUNTIME_ASSEMBLER_INPUT_INVALID',
      'runtime authority source'
    )
    const destination = resolveInside(
      assemblyRoot,
      record.path,
      'RUNTIME_ASSEMBLER_INPUT_INVALID',
      'runtime authority destination'
    )
    let sourceStats
    let sourceBytes
    let parsed
    try {
      sourceStats = fs.lstatSync(sourcePath)
      sourceBytes = fs.readFileSync(sourcePath)
      parsed = JSON.parse(sourceBytes.toString('utf8'))
    } catch {
      fail('RUNTIME_ASSEMBLER_INPUT_INVALID', 'Runtime authority source is unavailable')
    }
    if (
      !sourceStats.isFile() ||
      sourceStats.isSymbolicLink() ||
      sha256(`${canonicalJson(parsed)}\n`) !== record.canonicalSha256 ||
      manifestFiles.some((file) => file.path === record.path)
    ) {
      fail('RUNTIME_ASSEMBLER_INPUT_INVALID', 'Runtime authority source binding drifted')
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o755 })
    fs.copyFileSync(sourcePath, destination, fs.constants.COPYFILE_EXCL)
    fs.chmodSync(destination, 0o644)
    const destinationBytes = fs.readFileSync(destination)
    if (!destinationBytes.equals(sourceBytes)) {
      fail('RUNTIME_ASSEMBLER_INPUT_INVALID', 'Runtime authority copy drifted')
    }
    manifestFiles.push({
      path: record.path,
      sha256: sha256(destinationBytes),
      size: destinationBytes.length,
      executable: false,
      kind
    })
  }
  manifestFiles.sort((left, right) => compareCodePoints(left.path, right.path))
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${canonicalJson(value)}\n`, { mode: 0o644, flag: 'wx' })
}

function buildNotices(plugins, packages) {
  const lines = ['Paperclip Core | MIT | locked source tree']
  for (const packageRecord of packages) {
    const licenseIdentity =
      packageRecord.licenseFiles.length === 0
        ? 'package-metadata'
        : packageRecord.licenseFiles
            .map((licenseFile) => `${licenseFile.path}#${licenseFile.sha256}`)
            .join(',')
    lines.push(
      `${packageRecord.name}@${packageRecord.version} | ${packageRecord.license} | ${licenseIdentity}`
    )
  }
  for (const plugin of plugins) {
    lines.push(`${plugin.id}@${plugin.version} | ${plugin.license} | ${plugin.provenance}`)
  }
  return `${lines.join('\n')}\n`
}

function makeAssemblyRoot(outputRoot) {
  const parent = path.dirname(path.resolve(outputRoot))
  fs.mkdirSync(parent, { recursive: true })
  return fs.mkdtempSync(path.join(parent, '.paperclip-runtime-assembly-'))
}

export async function assembleRuntime({
  repositoryRoot,
  sourceLock,
  runtimeInputLock,
  target,
  verifiedCache,
  outputRoot,
  driver
}) {
  if (
    typeof repositoryRoot !== 'string' ||
    typeof outputRoot !== 'string' ||
    !isPlainObject(sourceLock) ||
    !isPlainObject(runtimeInputLock) ||
    !isPlainObject(target)
  ) {
    fail('RUNTIME_ASSEMBLER_INPUT_INVALID', 'Assembler inputs are incomplete')
  }
  validateDriver(driver)
  const resolvedOutput = path.resolve(outputRoot)
  let operationError = null
  let report = null
  try {
    if (fs.existsSync(resolvedOutput)) {
      fail('RUNTIME_OUTPUT_EXISTS', 'Runtime output must not already exist')
    }
    const runtimeInput = validateBaseLocks({
      repositoryRoot,
      sourceLock,
      runtimeInputLock,
      target
    })
    const plugins = validateExecutablePlugins(
      sourceLock.coreExecutablePlugins,
      runtimeInputLock.coreExecutablePlugins,
      target
    )
    if (target.platform === 'win32' && runtimeInput.processTree.helper.state !== 'finalized') {
      fail('WINDOWS_HELPER_UNFINALIZED', 'Windows helper must be finalized before assembly')
    }
    validateVerifiedCache(verifiedCache, target)
    const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
    const runtimeInputLockDigest =
      plugins.length === 0
        ? canonicalRuntimeInputLockDigest(runtimeInputLock)
        : sha256Json(runtimeInputLock)
    const patchResult = await driver.patchSource({
      repositoryRoot,
      sourceLockDigest,
      source: structuredClone(sourceLock.source),
      patches: structuredClone(sourceLock.patches),
      target: structuredClone(target)
    })
    if (
      !isPlainObject(patchResult) ||
      typeof patchResult.workspaceRoot !== 'string' ||
      patchResult.sourceLockDigest !== sourceLockDigest
    ) {
      fail('RUNTIME_PATCH_RECEIPT_INVALID', 'Patched source receipt is invalid')
    }
    const workspaceRoot = path.resolve(patchResult.workspaceRoot)
    if (!fs.statSync(workspaceRoot).isDirectory()) {
      fail('RUNTIME_PATCH_RECEIPT_INVALID', 'Patched source workspace is unavailable')
    }
    validateStepResult(
      await driver.install({
        workspaceRoot,
        command: path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
        argv: [
          'install',
          '--frozen-lockfile',
          '--offline',
          '--side-effects-cache=false'
        ],
        network: 'disabled',
        pnpmVersion: '9.15.4'
      }),
      'RUNTIME_OFFLINE_INSTALL_FAILED',
      'Offline frozen install'
    )
    validateStepResult(
      await driver.build({
        workspaceRoot,
        command: path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
        argv: ['run', 'build'],
        network: 'disabled',
        pnpmVersion: '9.15.4'
      }),
      'RUNTIME_BUILD_FAILED',
      'Runtime build'
    )
    const closureReceipt = await driver.collect({
      workspaceRoot,
      target: structuredClone(target),
      coreExecutablePlugins: structuredClone(plugins),
      allowFilesystemDiscovery: false
    })
    const files = validateClosure(closureReceipt, workspaceRoot, plugins, target)
    const packages = validatePackageInventory(closureReceipt.packageInventory)
    await inspectExecutables(files, driver, target)

    const assemblyRoot = makeAssemblyRoot(resolvedOutput)
    try {
      const manifestFiles = copyRuntimeFiles(files, assemblyRoot)
      copyLockedAuthorityFiles({
        assemblyRoot,
        manifestFiles,
        repositoryRoot,
        sourceLock
      })
      const serverEntry = manifestFiles.filter((file) => file.kind === 'server-entry')
      const uiIife = manifestFiles.filter((file) => file.kind === 'ui-iife')
      if (serverEntry.length !== 1 || uiIife.length !== 1) {
        fail('RUNTIME_REQUIRED_CLOSURE_MISSING', 'Runtime entry identities are not unique')
      }
      const manifest = {
        schemaVersion: 1,
        protocolVersion: 1,
        platform: target.platform,
        arch: target.arch,
        source: structuredClone(sourceLock.source),
        sourceLockDigest,
        patches: sourceLock.patches.map((patchRecord) => ({
          file: patchRecord.file,
          sha256: patchRecord.sha256
        })),
        operationCatalog: structuredClone(sourceLock.operationCatalog),
        operationSchemaRegistry: structuredClone(sourceLock.operationSchemaRegistry),
        runtimeInputLockDigest,
        serverEntry: serverEntry[0].path,
        uiIife: uiIife[0].path,
        processTree: structuredClone(runtimeInput.processTree),
        coreExecutablePlugins: structuredClone(plugins),
        packages,
        files: manifestFiles
      }
      const sbom = {
        spdxVersion: 'SPDX-2.3',
        dataLicense: 'CC0-1.0',
        name: `githave-paperclip-runtime-${target.platform}-${target.arch}`,
        sourceLockDigest,
        runtimeInputLockDigest,
        coreExecutablePlugins: structuredClone(plugins),
        packages,
        files: manifestFiles.map((file) => ({
          path: file.path,
          sha256: file.sha256,
          size: file.size
        }))
      }
      writeJson(path.join(assemblyRoot, 'runtime-manifest.json'), manifest)
      writeJson(path.join(assemblyRoot, 'sbom.spdx.json'), sbom)
      fs.writeFileSync(
        path.join(assemblyRoot, 'THIRD_PARTY_NOTICES.txt'),
        buildNotices(plugins, packages),
        {
          mode: 0o644,
          flag: 'wx'
        }
      )
      fs.renameSync(assemblyRoot, resolvedOutput)
      report = {
        schemaVersion: 1,
        status: 'assembled_unverified',
        target: `${target.platform}-${target.arch}`,
        sourceLockDigest,
        runtimeInputLockDigest,
        manifestDigest: sha256Json(manifest),
        fileCount: manifestFiles.length
      }
    } catch (error) {
      fs.rmSync(assemblyRoot, { recursive: true, force: true })
      throw error
    }
  } catch (error) {
    operationError = error
  }
  let cleanupError = null
  try {
    await driver.cleanup()
  } catch (error) {
    cleanupError = error
  }
  if (operationError !== null) throw operationError
  if (cleanupError !== null) throw cleanupError
  return report
}

function parseProductionArguments(argv) {
  if (!Array.isArray(argv)) fail('RUNTIME_ASSEMBLER_CLI_INVALID', 'Assembler argv is invalid')
  const values = new Map()
  let offline = false
  let verifyOutput = false
  for (const argument of argv) {
    if (argument === '--offline' && !offline) offline = true
    else if (argument === '--verify-output' && !verifyOutput) verifyOutput = true
    else {
      const match = /^(--platform|--arch)=([^\0]+)$/.exec(argument)
      if (!match || values.has(match[1])) {
        fail('RUNTIME_ASSEMBLER_CLI_INVALID', 'Assembler argument is unknown or duplicated')
      }
      values.set(match[1], match[2])
    }
  }
  const platform = values.get('--platform')
  const arch = values.get('--arch')
  if (
    !offline ||
    !verifyOutput ||
    platform !== process.platform ||
    !['arm64', 'x64'].includes(arch)
  ) {
    fail(
      'RUNTIME_ASSEMBLER_CLI_INVALID',
      'Actual assembly requires --offline --verify-output for the current platform and a locked target architecture'
    )
  }
  if (platform === 'darwin' && arch === 'universal') {
    fail('DARWIN_UNIVERSAL_FORBIDDEN', 'darwin-universal is not a supported runtime target')
  }
  return { platform, arch }
}

function readTarString(buffer, offset, length) {
  const bytes = buffer.subarray(offset, offset + length)
  const zero = bytes.indexOf(0)
  return bytes.subarray(0, zero === -1 ? bytes.length : zero).toString('utf8')
}

function readTarOctal(buffer, offset, length) {
  const raw = readTarString(buffer, offset, length).trim()
  if (!/^[0-7]+$/.test(raw)) fail('RUNTIME_ARCHIVE_INVALID', 'Runtime tar size is invalid')
  const value = Number.parseInt(raw, 8)
  if (!Number.isSafeInteger(value) || value < 0) {
    fail('RUNTIME_ARCHIVE_INVALID', 'Runtime tar size is unsafe')
  }
  return value
}

function parsePaxPath(bytes) {
  let offset = 0
  let result = null
  while (offset < bytes.length) {
    const space = bytes.indexOf(0x20, offset)
    if (space === -1) fail('RUNTIME_ARCHIVE_INVALID', 'Runtime PAX record is invalid')
    const length = Number.parseInt(bytes.subarray(offset, space).toString('ascii'), 10)
    if (!Number.isSafeInteger(length) || length <= 0 || offset + length > bytes.length) {
      fail('RUNTIME_ARCHIVE_INVALID', 'Runtime PAX record length is invalid')
    }
    const record = bytes.subarray(space + 1, offset + length - 1).toString('utf8')
    if (record.startsWith('path=')) result = record.slice(5)
    offset += length
  }
  return result
}

function listTarEntries(tarBytes) {
  const entries = []
  let offset = 0
  let paxPath = null
  let longPath = null
  while (offset + 512 <= tarBytes.length) {
    const header = tarBytes.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const size = readTarOctal(header, 124, 12)
    const start = offset + 512
    const end = start + size
    if (end > tarBytes.length) fail('RUNTIME_ARCHIVE_INVALID', 'Runtime tar entry exceeds bounds')
    const type = String.fromCharCode(header[156] || 0)
    const name = readTarString(header, 0, 100)
    const prefix = readTarString(header, 345, 155)
    const headerPath = prefix.length === 0 ? name : `${prefix}/${name}`
    const contents = tarBytes.subarray(start, end)
    if (type === 'x') paxPath = parsePaxPath(contents)
    else if (type === 'L') longPath = readTarString(contents, 0, contents.length)
    else if (type === '0' || type === '\0') {
      const archivePath = paxPath ?? longPath ?? headerPath
      paxPath = null
      longPath = null
      const normalized = path.posix.normalize(archivePath)
      if (
        normalized !== archivePath ||
        normalized.startsWith('../') ||
        path.posix.isAbsolute(normalized) ||
        normalized.includes('\\')
      ) {
        fail('RUNTIME_ARCHIVE_INVALID', 'Runtime tar entry escaped its archive')
      }
      entries.push({
        path: normalized,
        bytes: Buffer.from(contents),
        mode: readTarOctal(header, 100, 8)
      })
    } else if (!['2', '5', 'g'].includes(type)) {
      fail('RUNTIME_ARCHIVE_INVALID', 'Runtime tar contains an unsupported entry type')
    }
    offset = start + Math.ceil(size / 512) * 512
  }
  return entries
}

function writeRegularFile(root, relativePath, bytes, mode = 0o644) {
  const target = resolveInside(
    root,
    relativePath,
    'RUNTIME_ARCHIVE_INVALID',
    'runtime staging path'
  )
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o755 })
  fs.writeFileSync(target, bytes, { flag: 'wx', mode })
  fs.chmodSync(target, mode)
  return target
}

async function extractNodeExecutable(archive, destination, input) {
  const tarBytes = await lzma.decompress(fs.readFileSync(archive))
  const suffix = `/${input.node.artifact.replace(/\.tar\.xz$/, '')}/bin/node`
  const entries = listTarEntries(Buffer.from(tarBytes))
  const candidates = entries.filter(
    (entry) => entry.path === suffix.slice(1) || entry.path.endsWith(suffix)
  )
  if (candidates.length !== 1)
    fail('RUNTIME_NODE_ARCHIVE_INVALID', 'Locked Node executable is not exact')
  return writeRegularFile(destination, 'node', candidates[0].bytes, 0o755)
}

function extractPostgresArchive(archive, destination) {
  const tarBytes = zlib.gunzipSync(fs.readFileSync(archive))
  const entries = listTarEntries(tarBytes)
  for (const entry of entries) {
    if (!entry.path.startsWith('package/native/') && entry.path !== 'package/LICENSE.md') continue
    const relative =
      entry.path === 'package/LICENSE.md' ? 'LICENSE.md' : entry.path.slice('package/'.length)
    writeRegularFile(destination, relative, entry.bytes, entry.mode & 0o111 ? 0o755 : 0o644)
  }
  const aliasesPath = path.join(destination, 'native/pg-symlinks.json')
  const aliases = JSON.parse(fs.readFileSync(aliasesPath, 'utf8'))
  for (const alias of aliases) {
    if (!exactKeysForProduction(alias, ['source', 'target'])) {
      fail('RUNTIME_POSTGRES_ARCHIVE_INVALID', 'PostgreSQL alias inventory is invalid')
    }
    const source = resolveInside(
      destination,
      alias.source,
      'RUNTIME_ARCHIVE_INVALID',
      'PostgreSQL alias source'
    )
    const target = resolveInside(
      destination,
      alias.target,
      'RUNTIME_ARCHIVE_INVALID',
      'PostgreSQL alias target'
    )
    if (fs.existsSync(target)) continue
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
    fs.chmodSync(target, fs.statSync(source).mode & 0o111 ? 0o755 : 0o644)
  }
}

function exactKeysForProduction(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

function runClosed(request, code, label) {
  const child = spawnSync(request.command, request.args, {
    cwd: request.cwd,
    encoding: 'utf8',
    env: request.env,
    maxBuffer: 64 * 1024 * 1024,
    shell: false
  })
  if (child.error !== undefined || child.status !== 0) {
    fail(code, `${label} failed`)
  }
  return { exitCode: 0, stdout: child.stdout ?? '', stderr: child.stderr ?? '' }
}

export function createClosedBuildEnvironment(repositoryRoot, targetNode) {
  const toolDirectory = path.dirname(targetNode)
  const cacheRoot = path.join(
    repositoryRoot,
    '.cache/paperclip/tool-cache',
    sha256(path.resolve(targetNode)).slice(0, 12)
  )
  const temporaryRoot = path.join(cacheRoot, 'tmp')
  return {
    GOMAXPROCS: '2',
    HOME: path.join(cacheRoot, 'build-home'),
    LANG: 'C',
    LC_ALL: 'C',
    PATH: `${toolDirectory}${path.delimiter}/usr/bin${path.delimiter}/bin`,
    TMPDIR: temporaryRoot,
    UV_THREADPOOL_SIZE: '2',
    npm_config_cache: path.join(cacheRoot, 'npm-cache'),
    npm_config_child_concurrency: '1',
    npm_config_devdir: path.join(cacheRoot, 'node-gyp'),
    npm_config_update_notifier: 'false',
    npm_config_workspace_concurrency: '1'
  }
}

export function createProductionBuildInvocations(workspaceRoot) {
  if (typeof workspaceRoot !== 'string' || !path.isAbsolute(workspaceRoot)) {
    fail('RUNTIME_BUILD_INPUT_INVALID', 'Production build workspace must be absolute')
  }
  return [
    ['--dir', workspaceRoot, 'run', 'preflight:workspace-links'],
    ['--dir', workspaceRoot, '--filter', '@paperclipai/server...', 'run', 'build'],
    ['--dir', workspaceRoot, '--filter', '@paperclipai/ui', 'run', 'build']
  ]
}

export async function bundleRuntimeSupervisor({ repositoryRoot, outputPath } = {}) {
  if (
    typeof repositoryRoot !== 'string' ||
    repositoryRoot.length === 0 ||
    typeof outputPath !== 'string' ||
    outputPath.length === 0
  ) {
    fail('RUNTIME_SUPERVISOR_BUNDLE_INVALID', 'Supervisor bundle paths are required')
  }
  if (esbuildPackage.version !== LOCKED_ESBUILD_VERSION) {
    fail('RUNTIME_SUPERVISOR_BUNDLER_DRIFT', 'Repo-local supervisor bundler version drifted')
  }
  const entryPoint = path.join(
    path.resolve(repositoryRoot),
    'scripts/paperclip/unix-process-supervisor.mjs'
  )
  const resolvedOutput = path.resolve(outputPath)
  if (!fs.statSync(entryPoint).isFile() || fs.existsSync(resolvedOutput)) {
    fail('RUNTIME_SUPERVISOR_BUNDLE_INVALID', 'Supervisor bundle input or output is invalid')
  }
  fs.mkdirSync(path.dirname(resolvedOutput), { recursive: true, mode: 0o700 })
  await esbuild.build({
    absWorkingDir: path.resolve(repositoryRoot),
    entryPoints: [entryPoint],
    outfile: resolvedOutput,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node20'],
    external: ['node:*'],
    legalComments: 'none',
    logLevel: 'silent',
    minify: false,
    sourcemap: false,
    treeShaking: true,
    write: true
  })
  fs.chmodSync(resolvedOutput, 0o755)
  return Object.freeze({
    bundler: 'esbuild',
    version: LOCKED_ESBUILD_VERSION,
    outputPath: resolvedOutput
  })
}

function copyPatchedSource(repositoryRoot, sourceLock, workspaceRoot) {
  const pristine = path.join(repositoryRoot, 'vendor/paperclip/upstream')
  fs.cpSync(pristine, workspaceRoot, buildOfflineReplayCopyOptions())
  runClosed(
    {
      command: '/usr/bin/git',
      args: ['-C', workspaceRoot, 'init', '--quiet'],
      cwd: repositoryRoot,
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
    },
    'RUNTIME_PATCH_APPLY_FAILED',
    'Isolated patch workspace initialization'
  )
  for (const patchRecord of sourceLock.patches) {
    const patchFile = path.join(repositoryRoot, ...patchRecord.file.split('/'))
    for (const mode of [['apply', '--check'], ['apply']]) {
      runClosed(
        {
          command: '/usr/bin/git',
          args: ['-C', workspaceRoot, ...mode, '--', patchFile],
          cwd: repositoryRoot,
          env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
        },
        'RUNTIME_PATCH_APPLY_FAILED',
        'Locked patch replay'
      )
    }
  }
}

function copyPristineSource(sourceRoot, workspaceRoot) {
  fs.cpSync(sourceRoot, workspaceRoot, buildOfflineReplayCopyOptions())
}

export function isRuntimePayloadPlaceholder(relativePath) {
  return path.posix.basename(relativePath) === '.gitkeep'
}

function listFiles(root, current = '') {
  const directory = current === '' ? root : path.join(root, ...current.split('/'))
  const files = []
  for (const entry of fs
    .readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => compareCodePoints(left.name, right.name))) {
    const relative = current === '' ? entry.name : `${current}/${entry.name}`
    const absolute = path.join(directory, entry.name)
    if (entry.isFile() && isRuntimePayloadPlaceholder(relative)) continue
    if (entry.isSymbolicLink()) {
      const real = fs.realpathSync(absolute)
      if (!real.startsWith(`${path.resolve(root)}${path.sep}`) || !fs.statSync(real).isFile()) {
        fail(
          'RUNTIME_CLOSURE_RECEIPT_INVALID',
          'Runtime staging symlink escaped or targeted a directory'
        )
      }
      files.push({ relative, sourcePath: real })
    } else if (entry.isDirectory()) files.push(...listFiles(root, relative))
    else if (entry.isFile()) files.push({ relative, sourcePath: absolute })
    else fail('RUNTIME_CLOSURE_RECEIPT_INVALID', 'Runtime staging contains a special file')
  }
  return files
}

function isMachO(file) {
  const descriptor = fs.openSync(file, 'r')
  const bytes = Buffer.alloc(4)
  try {
    fs.readSync(descriptor, bytes, 0, 4, 0)
  } finally {
    fs.closeSync(descriptor)
  }
  return new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca']).has(
    bytes.toString('hex')
  )
}

const OPTIONAL_FAT_PACKAGE_LOCKS = Object.freeze({
  'fsevents@2.3.3': Object.freeze({
    packageJsonSha256: '500839fcc76f6c5efcb454e6614b23c26775e75e1140619fff9ca64c291aec2b',
    machoFiles: Object.freeze([
      Object.freeze({
        relativePath: 'fsevents.node',
        architectures: Object.freeze(['arm64', 'x64']),
        platform: 'darwin'
      })
    ])
  })
})

export function planTargetNativePackage({
  identity,
  packageJsonSha256,
  machoFiles,
  postgresIdentity,
  target
}) {
  if (
    typeof identity !== 'string' ||
    !SHA256_PATTERN.test(packageJsonSha256) ||
    !Array.isArray(machoFiles) ||
    typeof postgresIdentity !== 'string' ||
    !isPlainObject(target) ||
    !['arm64', 'x64'].includes(target.arch)
  ) {
    fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Native package plan is incomplete')
  }
  const normalizedFiles = machoFiles
    .map((file) => {
      const relativePath = assertRelativePath(
        file?.relativePath,
        'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
        'native package file'
      )
      const architectures = Array.isArray(file.architectures)
        ? [...file.architectures].sort(compareCodePoints)
        : []
      if (
        architectures.length === 0 ||
        new Set(architectures).size !== architectures.length ||
        architectures.some((architecture) => !['arm64', 'x64'].includes(architecture))
      ) {
        fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Native package slices are invalid')
      }
      if (typeof file.platform !== 'string' || file.platform.length === 0) {
        fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Native package platform is invalid')
      }
      return { relativePath, architectures, platform: file.platform }
    })
    .sort((left, right) => compareCodePoints(left.relativePath, right.relativePath))

  const optionalFatLock = OPTIONAL_FAT_PACKAGE_LOCKS[identity]
  if (optionalFatLock !== undefined) {
    if (
      packageJsonSha256 !== optionalFatLock.packageJsonSha256 ||
      canonicalJson(normalizedFiles) !== canonicalJson(optionalFatLock.machoFiles)
    ) {
      fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Optional fat package identity drifted')
    }
    return { includePackage: false, excludedFiles: [] }
  }

  const excludedFiles = []
  for (const file of normalizedFiles) {
    if (identity === postgresIdentity) {
      if (!file.architectures.includes(target.arch) || file.platform !== target.platform) {
        fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Locked PostgreSQL target slice is missing')
      }
      continue
    }
    if (file.architectures.length !== 1) {
      fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Non-PostgreSQL fat Mach-O is forbidden')
    }
    if (file.architectures[0] !== target.arch || file.platform !== target.platform) {
      excludedFiles.push(file.relativePath)
    }
  }
  return { includePackage: true, excludedFiles }
}

function inspectMachOArchitectures(sourcePath, repositoryRoot) {
  const result = runClosed(
    {
      command: '/usr/bin/lipo',
      args: ['-archs', sourcePath],
      cwd: repositoryRoot,
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
    },
    'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
    'Mach-O package architecture inspection'
  )
  return result.stdout
    .trim()
    .split(/\s+/)
    .map((architecture) => (architecture === 'x86_64' ? 'x64' : architecture))
    .sort(compareCodePoints)
}

function inspectMachOPlatform(sourcePath, repositoryRoot) {
  const result = runClosed(
    {
      command: '/usr/bin/otool',
      args: ['-l', sourcePath],
      cwd: repositoryRoot,
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
    },
    'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
    'Mach-O package platform inspection'
  )
  const platformCodes = [...result.stdout.matchAll(/^\s*platform (\d+)\s*$/gm)].map((match) =>
    Number.parseInt(match[1], 10)
  )
  const platforms = new Set(
    platformCodes.map((code) => {
      if (code === 1) return 'darwin'
      if (code === 7) return 'ios-simulator'
      return `apple-platform-${code}`
    })
  )
  if (result.stdout.includes('cmd LC_VERSION_MIN_MACOSX')) platforms.add('darwin')
  if (result.stdout.includes('cmd LC_VERSION_MIN_IPHONEOS')) platforms.add('ios')
  if (platforms.size !== 1) {
    fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Mach-O platform identity is not exact')
  }
  return [...platforms][0]
}

function runtimeKind(destination, fallback = 'runtime-file') {
  if (destination === 'server/dist/index.js') return 'server-entry'
  if (destination === 'ui/paperclip-core.iife.js') return 'ui-iife'
  if (destination === 'ui/web/index.html') return 'ui-web-index'
  if (destination.startsWith('migrations/') && destination.endsWith('.sql')) return 'migration'
  if (destination.startsWith('skills/') && destination.endsWith('SKILL.md')) return 'skill'
  if (destination.startsWith('licenses/')) return 'license'
  if (destination === 'bin/paperclip-supervisor.mjs') return 'supervisor'
  return fallback
}

export function classifyServerRuntimeFile({
  destination,
  sourcePath,
  lockedPostgresRoot,
  target,
  fallback = 'runtime-file'
}) {
  const defaultKind = isMachO(sourcePath) ? 'executable' : runtimeKind(destination, fallback)
  if (defaultKind !== 'executable' || target?.platform !== 'darwin') return defaultKind

  const packagePrefix = `server/node_modules/@embedded-postgres/darwin-${target.arch}/native/`
  if (!destination.startsWith(packagePrefix)) return defaultKind

  const relative = destination.slice(packagePrefix.length)
  const lockedSource = resolveInside(
    lockedPostgresRoot,
    relative,
    'RUNTIME_POSTGRES_ARTIFACT_DRIFT',
    'locked PostgreSQL artifact path'
  )
  let lockedStats
  try {
    lockedStats = fs.lstatSync(lockedSource)
  } catch {
    fail(
      'RUNTIME_POSTGRES_ARTIFACT_DRIFT',
      'Target-keyed PostgreSQL package escaped the locked artifact'
    )
  }
  if (
    !lockedStats.isFile() ||
    lockedStats.isSymbolicLink() ||
    lockedStats.size !== fs.statSync(sourcePath).size ||
    sha256(fs.readFileSync(lockedSource)) !== sha256(fs.readFileSync(sourcePath))
  ) {
    fail(
      'RUNTIME_POSTGRES_ARTIFACT_DRIFT',
      'Target-keyed PostgreSQL package bytes drifted from the locked artifact'
    )
  }
  return 'postgres-native'
}

function addTreeDescriptors(
  descriptors,
  sourceRoot,
  destinationRoot,
  fallback = 'runtime-file',
  classifier = null
) {
  for (const file of listFiles(sourceRoot)) {
    const destination =
      destinationRoot === '' ? file.relative : `${destinationRoot}/${file.relative}`
    descriptors.push({
      destination,
      sourcePath: file.sourcePath,
      kind:
        classifier === null
          ? isMachO(file.sourcePath)
            ? 'executable'
            : runtimeKind(destination, fallback)
          : classifier({ destination, sourcePath: file.sourcePath, fallback })
    })
  }
}

function publishedPackageJson(sourcePath, destinationPath) {
  const packageJson = JSON.parse(fs.readFileSync(sourcePath, 'utf8'))
  const publish = packageJson.publishConfig
  if (isPlainObject(publish)) {
    if (publish.exports !== undefined) packageJson.exports = publish.exports
    if (publish.main !== undefined) packageJson.main = publish.main
    if (publish.types !== undefined) packageJson.types = publish.types
  }
  delete packageJson.devDependencies
  delete packageJson.scripts
  delete packageJson.publishConfig
  fs.writeFileSync(destinationPath, `${canonicalJson(packageJson)}\n`, { mode: 0o644, flag: 'wx' })
  return packageJson
}

function packageLicenseFiles(packageRoot, runtimePackageRoot) {
  return fs
    .readdirSync(packageRoot, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /^(?:licen[cs]e|copying|notice)(?:\..*)?$/i.test(entry.name)
    )
    .sort((left, right) => compareCodePoints(left.name, right.name))
    .map((entry) => {
      const bytes = fs.readFileSync(path.join(packageRoot, entry.name))
      return {
        path: `${runtimePackageRoot}/${entry.name}`,
        sha256: sha256(bytes),
        size: bytes.length
      }
    })
}

const MIT_LICENSE_BODY = `Permission is hereby granted, free of charge, to any person obtaining a
copy of this software and associated documentation files (the "Software"),
to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.`

function normalizedLicenseText(value) {
  return value.replace(/\r\n/g, '\n').trim().replace(/\s+/g, ' ')
}

export function resolvePackageLicense(packageJson, packageRoot) {
  if (typeof packageJson.license === 'string' && packageJson.license.length > 0) {
    return packageJson.license
  }

  if (Array.isArray(packageJson.licenses) && packageJson.licenses.length === 1) {
    const declaration = packageJson.licenses[0]
    const keys = isPlainObject(declaration) ? Object.keys(declaration).sort(compareCodePoints) : []
    const closed =
      canonicalJson(keys) === canonicalJson(['type']) ||
      canonicalJson(keys) === canonicalJson(['type', 'url'])
    if (
      closed &&
      typeof declaration.type === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9.+-]*$/.test(declaration.type) &&
      (declaration.url === undefined || typeof declaration.url === 'string')
    ) {
      return declaration.type
    }
  }

  const candidates = fs
    .readdirSync(packageRoot, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /^(?:licen[cs]e|copying|notice)(?:\..*)?$/i.test(entry.name)
    )
  if (candidates.length === 1) {
    const text = fs.readFileSync(path.join(packageRoot, candidates[0].name), 'utf8')
    const permissionIndex = text.indexOf('Permission is hereby granted')
    const prefix = permissionIndex === -1 ? '' : text.slice(0, permissionIndex).trim()
    const body = permissionIndex === -1 ? '' : text.slice(permissionIndex)
    if (
      /^(?:The MIT License \(MIT\)\s+)?Copyright[^\r\n]+$/.test(prefix) &&
      normalizedLicenseText(body) === normalizedLicenseText(MIT_LICENSE_BODY)
    ) {
      return 'MIT'
    }
  }

  fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Runtime package lacks exact license metadata')
}

function collectPackageInventory(layoutRoot) {
  const records = new Map()
  function visitNodeModules(directory, runtimePrefix) {
    if (!fs.existsSync(directory)) return
    const entries = fs.readdirSync(directory, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      if (entry.name.startsWith('@')) {
        for (const scoped of fs.readdirSync(path.join(directory, entry.name), {
          withFileTypes: true
        })) {
          if (scoped.isDirectory())
            inspectPackage(
              path.join(directory, entry.name, scoped.name),
              `${runtimePrefix}/${entry.name}/${scoped.name}`
            )
        }
      } else inspectPackage(path.join(directory, entry.name), `${runtimePrefix}/${entry.name}`)
    }
  }
  function inspectPackage(packageRoot, runtimePackageRoot) {
    const packageJsonPath = path.join(packageRoot, 'package.json')
    if (!fs.existsSync(packageJsonPath)) return
    const bytes = fs.readFileSync(packageJsonPath)
    const packageJson = JSON.parse(bytes)
    if (typeof packageJson.name !== 'string' || typeof packageJson.version !== 'string') {
      fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Runtime package lacks exact license metadata')
    }
    const license = resolvePackageLicense(packageJson, packageRoot)
    const identity = `${packageJson.name}@${packageJson.version}`
    const record = {
      name: packageJson.name,
      version: packageJson.version,
      license,
      packageJsonSha256: sha256(bytes),
      licenseFiles: packageLicenseFiles(packageRoot, runtimePackageRoot)
    }
    const existing = records.get(identity)
    if (existing === undefined) records.set(identity, record)
    else if (
      existing.packageJsonSha256 !== record.packageJsonSha256 ||
      existing.license !== record.license
    ) {
      fail('RUNTIME_LICENSE_INVENTORY_INVALID', 'Duplicate runtime package identity drifted')
    }
    visitNodeModules(path.join(packageRoot, 'node_modules'), `${runtimePackageRoot}/node_modules`)
  }
  const serverRoot = path.join(layoutRoot, 'server')
  const serverJson = fs.readFileSync(path.join(serverRoot, 'package.json'))
  const serverPackage = JSON.parse(serverJson)
  records.set(`${serverPackage.name}@${serverPackage.version}`, {
    name: serverPackage.name,
    version: serverPackage.version,
    license: resolvePackageLicense(serverPackage, serverRoot),
    packageJsonSha256: sha256(serverJson),
    licenseFiles: packageLicenseFiles(serverRoot, 'server')
  })
  visitNodeModules(path.join(serverRoot, 'node_modules'), 'server/node_modules')
  return [...records.values()].sort((left, right) =>
    compareCodePoints(`${left.name}@${left.version}`, `${right.name}@${right.version}`)
  )
}

function createProductionDriver({
  repositoryRoot,
  sourceLock,
  target,
  runtimeInput,
  verifiedCache
}) {
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  const sourceProfiles = createRuntimeSourceProfiles({
    repositoryRoot,
    sourceLock,
    sourceLockPath: EPOCH_THIRTY_SOURCE_LOCK_PATH
  })
  const storePath = path.join(
    repositoryRoot,
    '.cache/paperclip/pnpm-store',
    sourceLockDigest,
    'store'
  )
  const cacheById = new Map(
    verifiedCache.resources.map((resource) => [
      resource.id,
      path.join(repositoryRoot, '.cache/paperclip/runtime-inputs', ...resource.cacheKey.split('/'))
    ])
  )
  let embeddedWorkspaceRoot = null
  let professionalWorkspaceRoot = null
  let targetNode = null
  let environment = null
  const productionRoots = new Set()
  return {
    async patchSource() {
      const parent = path.join(repositoryRoot, '.cache/paperclip/runtime-build')
      fs.mkdirSync(parent, { recursive: true, mode: 0o700 })
      embeddedWorkspaceRoot = fs.mkdtempSync(
        path.join(
          parent,
          `.${target.platform}-${target.arch}-${sourceLockDigest.slice(0, 12)}-embedded-`
        )
      )
      professionalWorkspaceRoot = fs.mkdtempSync(
        path.join(
          parent,
          `.${target.platform}-${target.arch}-${sourceLockDigest.slice(0, 12)}-professional-`
        )
      )
      copyPatchedSource(repositoryRoot, sourceLock, embeddedWorkspaceRoot)
      copyPristineSource(sourceProfiles.professional.sourceRoot, professionalWorkspaceRoot)
      const inputs = path.join(embeddedWorkspaceRoot, '.githave-runtime-inputs')
      fs.mkdirSync(inputs, { recursive: true, mode: 0o700 })
      targetNode = await extractNodeExecutable(cacheById.get('node:artifact'), inputs, runtimeInput)
      extractPostgresArchive(cacheById.get('postgres:artifact'), path.join(inputs, 'postgres'))
      await bundleRuntimeSupervisor({
        repositoryRoot,
        outputPath: path.join(inputs, 'paperclip-supervisor.mjs')
      })
      environment = createClosedBuildEnvironment(repositoryRoot, targetNode)
      fs.mkdirSync(environment.TMPDIR, { recursive: true, mode: 0o700 })
      return {
        workspaceRoot: embeddedWorkspaceRoot,
        professionalWorkspaceRoot,
        sourceLockDigest
      }
    },
    async install() {
      let result = null
      for (const [label, workspace] of [
        ['embedded', embeddedWorkspaceRoot],
        ['professional', professionalWorkspaceRoot]
      ]) {
        result = runClosed(
          {
            command: targetNode,
            args: [
              path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
              '--mode=offline',
              '--',
              '--dir',
              workspace,
              'install',
              '--offline',
              '--frozen-lockfile',
              '--side-effects-cache=false',
              '--store-dir',
              storePath
            ],
            cwd: repositoryRoot,
            env: environment
          },
          'RUNTIME_OFFLINE_INSTALL_FAILED',
          `Locked ${label} offline install`
        )
      }
      return result
    },
    async build() {
      const plan = createProductionBuildPlan({
        embeddedWorkspaceRoot,
        professionalWorkspaceRoot
      })
      const bootstrap = path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs')
      for (const [label, args] of [
        ['embedded', plan.embeddedPreflight],
        ['professional', plan.professionalPreflight]
      ]) {
        runClosed(
          {
            command: targetNode,
            args: [bootstrap, '--mode=offline', '--', ...args],
            cwd: repositoryRoot,
            env: environment
          },
          'RUNTIME_BUILD_FAILED',
          `Locked ${label} workspace-link preflight`
        )
      }
      runClosed(
        {
          command: targetNode,
          args: [bootstrap, '--mode=offline', '--', ...plan.server],
          cwd: repositoryRoot,
          env: environment
        },
        'RUNTIME_BUILD_FAILED',
        'Locked server closure build'
      )
      return runClosed(
        {
          command: targetNode,
          args: [bootstrap, '--mode=offline', '--', ...plan.professionalUi],
          cwd: repositoryRoot,
          env: environment
        },
        'RUNTIME_BUILD_FAILED',
        'Locked full Web UI build'
      )
    },
    async collect() {
      const buildRoot = path.join(embeddedWorkspaceRoot, '.githave-runtime-build')
      fs.mkdirSync(buildRoot, { recursive: true, mode: 0o700 })
      const embedRoot = path.join(buildRoot, 'embed')
      buildEmbedBundle({
        outputRoot: embedRoot,
        patchedSource: {
          schemaVersion: 1,
          status: 'verified',
          sourceLockDigest,
          workspaceRoot: embeddedWorkspaceRoot
        },
        repositoryRoot,
        sourceLock,
        runner(invocation) {
          return runClosed(
            {
              command: targetNode,
              args: invocation.argv,
              cwd: invocation.options.cwd,
              env: environment
            },
            'EMBED_BUILD_FAILED',
            'Locked IIFE build'
          )
        }
      })
      verifyEmbedBundleDirectory(embedRoot)

      const productionParent = path.join(repositoryRoot, '.cache/paperclip/runtime-production')
      fs.mkdirSync(productionParent, { recursive: true, mode: 0o700 })
      const productionRoot = fs.mkdtempSync(
        path.join(
          productionParent,
          `.${target.platform}-${target.arch}-${sourceLockDigest.slice(0, 12)}-`
        )
      )
      productionRoots.add(productionRoot)
      fs.cpSync(embeddedWorkspaceRoot, productionRoot, {
        ...buildOfflineReplayCopyOptions(),
        filter(source) {
          const relative = path.relative(embeddedWorkspaceRoot, source)
          if (relative === '') return true
          const segments = relative.split(path.sep)
          return (
            !segments.includes('node_modules') &&
            ![
              '.git',
              '.githave-runtime-build',
              '.githave-runtime-debug',
              '.githave-runtime-inputs'
            ].includes(segments[0])
          )
        }
      })
      runClosed(
        {
          command: targetNode,
          args: [
            path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
            '--mode=offline',
            '--',
            '--dir',
            productionRoot,
            'install',
            '--offline',
            '--frozen-lockfile',
            '--side-effects-cache=false',
            '--prod',
            '--filter',
            '@paperclipai/server...',
            '--node-linker=hoisted',
            '--store-dir',
            storePath
          ],
          cwd: repositoryRoot,
          env: { ...environment, NODE_ENV: 'production' }
        },
        'RUNTIME_PRODUCTION_CLOSURE_FAILED',
        'Frozen production closure install'
      )

      const layoutRoot = path.join(buildRoot, 'layout')
      const serverLayout = path.join(layoutRoot, 'server')
      const uiWebLayout = path.join(layoutRoot, 'ui-web')
      const professionalUiDist = path.join(professionalWorkspaceRoot, 'ui', 'dist')
      if (!fs.existsSync(path.join(professionalUiDist, 'index.html'))) {
        fail('RUNTIME_UI_CLOSURE_INVALID', 'Full Paperclip Web UI build is unavailable')
      }
      fs.cpSync(professionalUiDist, uiWebLayout, buildOfflineReplayCopyOptions())
      fs.mkdirSync(path.join(serverLayout, 'node_modules'), { recursive: true })
      fs.cpSync(
        path.join(productionRoot, 'server/dist'),
        path.join(serverLayout, 'dist'),
        buildOfflineReplayCopyOptions()
      )
      publishedPackageJson(
        path.join(productionRoot, 'server/package.json'),
        path.join(serverLayout, 'package.json')
      )
      const paperclipLicense = fs.readFileSync(path.join(productionRoot, 'LICENSE'))
      fs.writeFileSync(path.join(serverLayout, 'LICENSE'), paperclipLicense, {
        flag: 'wx',
        mode: 0o644
      })
      // Upstream published static discovery resolves this runtime path as server/ui-dist.
      fs.cpSync(
        professionalUiDist,
        path.join(serverLayout, 'ui-dist'),
        buildOfflineReplayCopyOptions()
      )
      const professionalAuthorityPath = path.join(layoutRoot, 'professional-ui-authority.json')
      writeJson(professionalAuthorityPath, {
        patchRecords: [],
        pristineDigest: sourceProfiles.professional.pristineDigest,
        pristineFileManifestSha256:
          sourceProfiles.professional.pristineFileManifestSha256,
        profile: 'professional-native-web-v1',
        schemaVersion: 1,
        sourceLockDigest
      })

      const graph = runClosed(
        {
          command: targetNode,
          args: [
            path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
            '--mode=offline',
            '--',
            '--dir',
            productionRoot,
            'list',
            '--prod',
            '--depth',
            'Infinity',
            '--json',
            '--filter',
            '@paperclipai/server'
          ],
          cwd: repositoryRoot,
          env: environment
        },
        'RUNTIME_PRODUCTION_CLOSURE_FAILED',
        'Production dependency graph'
      )
      const identities = new Set()
      const workspacePackages = new Map()
      function visitDependency(node) {
        if (!isPlainObject(node)) return
        if (typeof node.from === 'string' && typeof node.version === 'string') {
          if (node.version.startsWith('link:') && typeof node.path === 'string') {
            workspacePackages.set(node.from, node.path)
          } else identities.add(`${node.from}@${node.version}`)
        }
        if (isPlainObject(node.dependencies)) {
          for (const dependency of Object.values(node.dependencies)) visitDependency(dependency)
        }
      }
      for (const graphRoot of JSON.parse(graph.stdout)) visitDependency(graphRoot)

      const installedModules = path.join(productionRoot, 'node_modules')
      function copyExternalPackage(packageRoot, destinationRoot) {
        const packageJsonPath = path.join(packageRoot, 'package.json')
        if (!fs.existsSync(packageJsonPath)) return
        const packageJsonBytes = fs.readFileSync(packageJsonPath)
        const packageJson = JSON.parse(packageJsonBytes)
        const identity = `${packageJson.name}@${packageJson.version}`
        if (!identities.has(identity)) return
        const postgresIdentity = `${runtimeInput.postgres.packageName}@${runtimeInput.postgres.packageVersion}`
        const optionalFatLock = OPTIONAL_FAT_PACKAGE_LOCKS[identity]
        if (optionalFatLock !== undefined) {
          const machoFiles = optionalFatLock.machoFiles.map(({ relativePath }) => {
            const sourcePath = path.join(packageRoot, ...relativePath.split('/'))
            if (!fs.existsSync(sourcePath) || !isMachO(sourcePath)) {
              fail(
                'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
                'Optional fat package native file is missing'
              )
            }
            return {
              relativePath,
              architectures: inspectMachOArchitectures(sourcePath, repositoryRoot),
              platform: inspectMachOPlatform(sourcePath, repositoryRoot)
            }
          })
          const plan = planTargetNativePackage({
            identity,
            packageJsonSha256: sha256(packageJsonBytes),
            machoFiles,
            postgresIdentity,
            target
          })
          if (!plan.includePackage) return
        }
        const copyOptions = buildOfflineReplayCopyOptions()
        delete copyOptions.verbatimSymlinks
        fs.cpSync(packageRoot, destinationRoot, {
          ...copyOptions,
          dereference: true,
          filter(source) {
            if (path.basename(source) === '.bin') return false
            const stats = fs.statSync(source)
            if (!stats.isFile() || !isMachO(source)) return true
            const relativePath = path.relative(packageRoot, source).split(path.sep).join('/')
            const plan = planTargetNativePackage({
              identity,
              packageJsonSha256: sha256(packageJsonBytes),
              machoFiles: [
                {
                  relativePath,
                  architectures: inspectMachOArchitectures(source, repositoryRoot),
                  platform: inspectMachOPlatform(source, repositoryRoot)
                }
              ],
              postgresIdentity,
              target
            })
            return !plan.excludedFiles.includes(relativePath)
          }
        })
      }
      for (const entry of fs.readdirSync(installedModules, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        if (entry.name.startsWith('@')) {
          for (const scoped of fs.readdirSync(path.join(installedModules, entry.name), {
            withFileTypes: true
          })) {
            if (!scoped.isDirectory()) continue
            copyExternalPackage(
              path.join(installedModules, entry.name, scoped.name),
              path.join(serverLayout, 'node_modules', entry.name, scoped.name)
            )
          }
        } else {
          copyExternalPackage(
            path.join(installedModules, entry.name),
            path.join(serverLayout, 'node_modules', entry.name)
          )
        }
      }
      for (const [packageName, packageRoot] of workspacePackages) {
        const destination = path.join(serverLayout, 'node_modules', ...packageName.split('/'))
        fs.mkdirSync(destination, { recursive: true })
        const packageJson = JSON.parse(
          fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8')
        )
        for (const relative of packageJson.files ?? ['dist']) {
          const source = path.join(packageRoot, relative)
          if (fs.existsSync(source)) {
            fs.cpSync(source, path.join(destination, relative), buildOfflineReplayCopyOptions())
          }
        }
        publishedPackageJson(
          path.join(packageRoot, 'package.json'),
          path.join(destination, 'package.json')
        )
        const licenseCandidates = fs
          .readdirSync(packageRoot)
          .filter((name) => /^(?:licen[cs]e|copying|notice)(?:\..*)?$/i.test(name))
        if (licenseCandidates.length === 0 && packageJson.license === 'MIT') {
          fs.writeFileSync(path.join(destination, 'LICENSE'), paperclipLicense, {
            flag: 'wx',
            mode: 0o644
          })
        } else {
          for (const licenseFile of licenseCandidates) {
            const sourceLicense = path.join(packageRoot, licenseFile)
            const destinationLicense = path.join(destination, licenseFile)
            if (fs.existsSync(destinationLicense)) {
              const destinationStats = fs.lstatSync(destinationLicense)
              if (
                !destinationStats.isFile() ||
                destinationStats.isSymbolicLink() ||
                sha256(fs.readFileSync(sourceLicense)) !==
                  sha256(fs.readFileSync(destinationLicense))
              ) {
                fail(
                  'RUNTIME_LICENSE_INVENTORY_INVALID',
                  'Workspace package license bytes drifted during closure assembly'
                )
              }
            } else {
              fs.copyFileSync(sourceLicense, destinationLicense, fs.constants.COPYFILE_EXCL)
            }
          }
        }
      }

      const postgresRoot = path.join(
        embeddedWorkspaceRoot,
        '.githave-runtime-inputs/postgres/native'
      )
      const descriptors = []
      addTreeDescriptors(descriptors, serverLayout, 'server', 'runtime-file', (file) =>
        classifyServerRuntimeFile({
          ...file,
          lockedPostgresRoot: postgresRoot,
          target
        })
      )
      addTreeDescriptors(descriptors, embedRoot, 'ui')
      addTreeDescriptors(descriptors, uiWebLayout, 'ui/web', 'ui-web')
      addTreeDescriptors(
        descriptors,
        path.join(embeddedWorkspaceRoot, 'packages/db/dist/migrations'),
        'migrations'
      )
      addTreeDescriptors(
        descriptors,
        path.join(embeddedWorkspaceRoot, 'packages/skills-catalog/catalog'),
        'skills/catalog'
      )
      descriptors.push({
        destination: 'bin/node',
        sourcePath: targetNode,
        kind: 'executable'
      })
      descriptors.push({
        destination: 'bin/paperclip-supervisor.mjs',
        sourcePath: path.join(
          embeddedWorkspaceRoot,
          '.githave-runtime-inputs/paperclip-supervisor.mjs'
        ),
        kind: 'supervisor'
      })
      descriptors.push({
        destination: 'ui/professional-authority.json',
        sourcePath: professionalAuthorityPath,
        kind: 'ui-web-authority'
      })
      for (const file of listFiles(postgresRoot)) {
        const destination =
          file.relative === 'bin/postgres' ? 'bin/postgres' : `postgres/${file.relative}`
        descriptors.push({
          destination,
          sourcePath: file.sourcePath,
          kind:
            destination === 'bin/postgres'
              ? 'executable'
              : isMachO(file.sourcePath)
                ? 'postgres-native'
                : 'runtime-file'
        })
      }
      const sourceLicense = path.join(embeddedWorkspaceRoot, 'LICENSE')
      descriptors.push({
        destination: 'licenses/Paperclip-MIT.txt',
        sourcePath: sourceLicense,
        kind: 'license'
      })
      return {
        files: descriptors,
        packageInventory: collectPackageInventory(layoutRoot)
      }
    },
    async inspectExecutable({ destination, sourcePath }) {
      const archResult = runClosed(
        {
          command: '/usr/bin/lipo',
          args: ['-archs', sourcePath],
          cwd: repositoryRoot,
          env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
        },
        'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
        'Mach-O architecture inspection'
      )
      const architectures = archResult.stdout
        .trim()
        .split(/\s+/)
        .map((architecture) => (architecture === 'x86_64' ? 'x64' : architecture))
        .sort(compareCodePoints)
      const dependencyResult = runClosed(
        {
          command: '/usr/bin/otool',
          args: ['-L', sourcePath],
          cwd: repositoryRoot,
          env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
        },
        'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
        'Mach-O dependency inspection'
      )
      const dynamicDependencies = [
        ...new Set(
          dependencyResult.stdout
            .split('\n')
            .map((line) => /^\s+([^\s]+)\s+\(compatibility version/.exec(line)?.[1])
            .filter((value) => typeof value === 'string')
        )
      ].sort(compareCodePoints)
      return {
        format: 'mach-o',
        platform: inspectMachOPlatform(sourcePath, repositoryRoot),
        arch: target.arch,
        architectures,
        dynamicDependencies,
        destination
      }
    },
    async cleanup() {
      const productionParent = path.resolve(repositoryRoot, '.cache/paperclip/runtime-production')
      for (const temporaryRoot of productionRoots) {
        const resolved = path.resolve(temporaryRoot)
        if (
          path.dirname(resolved) !== productionParent ||
          !path
            .basename(resolved)
            .startsWith(`.${target.platform}-${target.arch}-${sourceLockDigest.slice(0, 12)}-`)
        ) {
          fail('RUNTIME_CLEANUP_SCOPE_INVALID', 'Production cleanup root escaped its parent')
        }
        fs.rmSync(resolved, { recursive: true, force: true })
      }
      productionRoots.clear()

      const buildParent = path.resolve(repositoryRoot, '.cache/paperclip/runtime-build')
      for (const [label, temporaryRoot] of [
        ['embedded', embeddedWorkspaceRoot],
        ['professional', professionalWorkspaceRoot]
      ]) {
        if (temporaryRoot === null) continue
        const resolved = path.resolve(temporaryRoot)
        const expectedPrefix = `.${target.platform}-${target.arch}-${sourceLockDigest.slice(0, 12)}-${label}-`
        if (
          path.dirname(resolved) !== buildParent ||
          !path.basename(resolved).startsWith(expectedPrefix)
        ) {
          fail('RUNTIME_CLEANUP_SCOPE_INVALID', 'Build cleanup root escaped its parent')
        }
        fs.rmSync(resolved, { recursive: true, force: true })
      }
      embeddedWorkspaceRoot = null
      professionalWorkspaceRoot = null

      if (environment !== null) {
        const toolCacheParent = path.resolve(repositoryRoot, '.cache/paperclip/tool-cache')
        const resolved = path.resolve(path.dirname(environment.TMPDIR))
        if (
          path.dirname(resolved) !== toolCacheParent ||
          !/^[a-f0-9]{12}$/.test(path.basename(resolved))
        ) {
          fail('RUNTIME_CLEANUP_SCOPE_INVALID', 'Tool-cache cleanup root escaped its parent')
        }
        fs.rmSync(resolved, { recursive: true, force: true })
        environment = null
      }
    }
  }
}

async function main() {
  const target = parseProductionArguments(process.argv.slice(2))
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const sourceLock = JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, EPOCH_THIRTY_SOURCE_LOCK_PATH),
      'utf8'
    )
  )
  const runtimeInputLock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json'), 'utf8')
  )
  const runtimeInput = selectRuntimeInput(runtimeInputLock, target)
  const verifiedCache = await fetchRuntimeInputs({
    lock: runtimeInputLock,
    target,
    cacheRoot: path.join(repositoryRoot, '.cache/paperclip/runtime-inputs'),
    mode: 'offline'
  })
  const outputRoot = path.join(
    repositoryRoot,
    '.paperclip-dist',
    `${target.platform}-${target.arch}`,
    'runtime'
  )
  const storeAuthority = {
    cacheRoot: path.join(repositoryRoot, '.cache/paperclip'),
    repositoryRoot,
    sourceLockPath: EPOCH_THIRTY_SOURCE_LOCK_PATH
  }
  resolveVerifiedPnpmStore(storeAuthority)
  let report
  try {
    report = await assembleRuntime({
      repositoryRoot,
      sourceLock,
      runtimeInputLock,
      target,
      verifiedCache: { status: verifiedCache.status, target: verifiedCache.target },
      outputRoot,
      driver: createProductionDriver({
        repositoryRoot,
        sourceLock,
        target,
        runtimeInput,
        verifiedCache
      })
    })
  } finally {
    resolveVerifiedPnpmStore(storeAuthority)
  }
  process.stdout.write(`${JSON.stringify(report)}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'RUNTIME_ASSEMBLER_FAILED', message: error?.message })}\n`
    )
    process.exitCode = 1
  })
}
