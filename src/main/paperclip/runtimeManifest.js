import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { canonicalExecutablePluginClosureDigest } from './executablePluginClosureDigest.js'
import {
  canonicalSourceLockDigest,
  validateSourceLock
} from '../../../scripts/paperclip/verify-source-lock.mjs'
import {
  canonicalRuntimeInputLockDigest,
  selectRuntimeInput,
  validateRuntimeInputLock
} from './runtimeInputLock.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const EPOCH_TWENTY_NINE_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-29.json'
const EPOCH_THIRTY_SOURCE_LOCK_PATH = 'vendor/paperclip/source-locks/epoch-30.json'
const OPERATION_TRANSPORT_PATCH_PATH =
  'vendor/paperclip/patches/1001-locked-operation-transport.patch'
const WORLD_LIFECYCLE_PATCH_PATH = 'vendor/paperclip/patches/1002-world-lifecycle-adapter.patch'
const WORLD_ROUTER_ISOLATION_PATCH_PATH =
  'vendor/paperclip/patches/1003-world-router-isolation.patch'
const EMBEDDED_WORKSPACE_UI_PATCH_PATH = 'vendor/paperclip/patches/1004-embedded-workspace-ui.patch'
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
const RECEIPTS = new WeakSet()
const EVIDENCE_FILES = new Set([
  'runtime-manifest.json',
  'sbom.spdx.json',
  'THIRD_PARTY_NOTICES.txt'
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
const MANIFEST_KEYS = Object.freeze([
  'schemaVersion',
  'protocolVersion',
  'platform',
  'arch',
  'source',
  'sourceLockDigest',
  'patches',
  'operationCatalog',
  'operationSchemaRegistry',
  'runtimeInputLockDigest',
  'serverEntry',
  'uiIife',
  'processTree',
  'coreExecutablePlugins',
  'packages',
  'files'
])
const FILE_KEYS = Object.freeze(['path', 'sha256', 'size', 'executable', 'kind'])
const SBOM_KEYS = Object.freeze([
  'spdxVersion',
  'dataLicense',
  'name',
  'sourceLockDigest',
  'runtimeInputLockDigest',
  'coreExecutablePlugins',
  'packages',
  'files'
])

export class RuntimeManifestError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RuntimeManifestError'
    this.code = code
  }
}

function fail(code, message) {
  throw new RuntimeManifestError(code, message)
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
  fail('RUNTIME_MANIFEST_INVALID', 'Runtime evidence contains non-canonical data')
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
    fail(code, `${label} is not a closed relative path`)
  }
  return value
}

function resolveInside(root, relativePath, code, label) {
  assertRelativePath(relativePath, code, label)
  const resolvedRoot = path.resolve(root)
  const resolved = path.resolve(resolvedRoot, ...relativePath.split('/'))
  if (!resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    fail(code, `${label} escaped the runtime root`)
  }
  return resolved
}

function readJson(file, code, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    fail(code, `${label} is unavailable or invalid`)
  }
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

export function runtimeInputDigestForManifest(lock) {
  if (!isPlainObject(lock) || !Array.isArray(lock.coreExecutablePlugins)) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime input lock is incomplete')
  }
  if (lock.coreExecutablePlugins.length === 0) {
    return canonicalRuntimeInputLockDigest(lock)
  }
  validateRuntimeInputLock(cloneWithoutExecutablePlugins(lock))
  return sha256Json(lock)
}

function validateLocks({ repositoryRoot, sourceLock, runtimeInputLock, target }) {
  try {
    if (
      sourceLock.schemaVersion !== 30 ||
      sourceLock.lockEpoch !== 30 ||
      sourceLock.state !== 'complete' ||
      !hasEpochThirtyRuntimePatchTail(sourceLock.patches)
    ) {
      fail('RUNTIME_MANIFEST_INVALID', 'Runtime requires the complete epoch-30 source authority')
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
  } catch (error) {
    if (error instanceof RuntimeManifestError) throw error
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime lock evidence did not validate')
  }
}

function validatePluginGraph(plugins) {
  if (!Array.isArray(plugins)) {
    fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Executable plugin closure must be an array')
  }
  const identities = []
  for (const plugin of plugins) {
    if (
      !isPlainObject(plugin) ||
      plugin.executionSurface !== 'server' ||
      typeof plugin.id !== 'string' ||
      typeof plugin.version !== 'string' ||
      !isPlainObject(plugin.closure) ||
      !Array.isArray(plugin.closure.modules) ||
      plugin.closure.modules.length === 0 ||
      plugin.closure.digest !== canonicalExecutablePluginClosureDigest(plugin.closure)
    ) {
      fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Executable plugin identity or digest drifted')
    }
    identities.push(`${plugin.id}@${plugin.version}`)
    const moduleIds = plugin.closure.modules.map((module) => module?.moduleId)
    const moduleIdSet = new Set(moduleIds)
    if (
      moduleIdSet.size !== moduleIds.length ||
      moduleIds.some((moduleId) => typeof moduleId !== 'string')
    ) {
      fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Executable plugin module identity drifted')
    }
    for (const module of plugin.closure.modules) {
      if (
        !SHA256_PATTERN.test(module.sha256) ||
        !Number.isSafeInteger(module.size) ||
        module.size <= 0 ||
        !Array.isArray(module.dependencies) ||
        module.dependencies.some((dependency) => !moduleIdSet.has(dependency))
      ) {
        fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Executable plugin module graph escaped closure')
      }
    }
  }
  if (new Set(identities).size !== identities.length) {
    fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Executable plugin identity is duplicated')
  }
}

function validatePackageInventory(packages) {
  if (!Array.isArray(packages) || packages.length === 0) {
    fail('RUNTIME_LICENSE_INVENTORY_MISMATCH', 'Runtime package inventory is empty')
  }
  const identities = []
  for (const [index, record] of packages.entries()) {
    exactKeys(
      record,
      ['name', 'version', 'license', 'packageJsonSha256', 'licenseFiles'],
      'RUNTIME_LICENSE_INVENTORY_MISMATCH',
      `packages[${index}]`
    )
    if (
      typeof record.name !== 'string' ||
      record.name.length === 0 ||
      typeof record.version !== 'string' ||
      record.version.length === 0 ||
      typeof record.license !== 'string' ||
      record.license.length === 0 ||
      !SHA256_PATTERN.test(record.packageJsonSha256) ||
      !Array.isArray(record.licenseFiles)
    ) {
      fail('RUNTIME_LICENSE_INVENTORY_MISMATCH', 'Runtime package identity is invalid')
    }
    identities.push(`${record.name}@${record.version}`)
    const licensePaths = []
    for (const [licenseIndex, licenseFile] of record.licenseFiles.entries()) {
      exactKeys(
        licenseFile,
        ['path', 'sha256', 'size'],
        'RUNTIME_LICENSE_INVENTORY_MISMATCH',
        `packages[${index}].licenseFiles[${licenseIndex}]`
      )
      assertRelativePath(
        licenseFile.path,
        'RUNTIME_LICENSE_INVENTORY_MISMATCH',
        'package license path'
      )
      if (
        !SHA256_PATTERN.test(licenseFile.sha256) ||
        !Number.isSafeInteger(licenseFile.size) ||
        licenseFile.size <= 0
      ) {
        fail('RUNTIME_LICENSE_INVENTORY_MISMATCH', 'Runtime package license file is invalid')
      }
      licensePaths.push(licenseFile.path)
    }
    if (
      new Set(licensePaths).size !== licensePaths.length ||
      [...licensePaths]
        .sort(compareCodePoints)
        .some((licensePath, pathIndex) => licensePath !== licensePaths[pathIndex])
    ) {
      fail('RUNTIME_LICENSE_INVENTORY_MISMATCH', 'Package license files are not canonical')
    }
  }
  if (
    new Set(identities).size !== identities.length ||
    [...identities]
      .sort(compareCodePoints)
      .some((identity, index) => identity !== identities[index])
  ) {
    fail('RUNTIME_LICENSE_INVENTORY_MISMATCH', 'Runtime package inventory is not canonical')
  }
}

function expectedNotices(plugins, packages) {
  return `${[
    'Paperclip Core | MIT | locked source tree',
    ...packages.map((packageRecord) => {
      const licenseIdentity =
        packageRecord.licenseFiles.length === 0
          ? 'package-metadata'
          : packageRecord.licenseFiles
              .map((licenseFile) => `${licenseFile.path}#${licenseFile.sha256}`)
              .join(',')
      return `${packageRecord.name}@${packageRecord.version} | ${packageRecord.license} | ${licenseIdentity}`
    }),
    ...plugins.map(
      (plugin) => `${plugin.id}@${plugin.version} | ${plugin.license} | ${plugin.provenance}`
    )
  ].join('\n')}\n`
}

function validatePluginEvidence({ sourceLock, runtimeInputLock, manifest, sbom, notices }) {
  const sourcePlugins = sourceLock.coreExecutablePlugins
  const runtimePlugins = runtimeInputLock.coreExecutablePlugins
  const serialized = [
    sourcePlugins,
    runtimePlugins,
    manifest.coreExecutablePlugins,
    sbom.coreExecutablePlugins
  ].map(canonicalJson)
  if (serialized.some((value) => value !== serialized[0])) {
    fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Executable plugin lock and runtime evidence differ')
  }
  validatePluginGraph(manifest.coreExecutablePlugins)
  validatePackageInventory(manifest.packages)
  if (
    canonicalJson(sbom.packages) !== canonicalJson(manifest.packages) ||
    notices !== expectedNotices(manifest.coreExecutablePlugins, manifest.packages)
  ) {
    fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Executable plugin notices are not exact')
  }
}

function validateManifestBindings({
  manifest,
  sourceLock,
  runtimeInputLock,
  runtimeInput,
  target
}) {
  exactKeys(manifest, MANIFEST_KEYS, 'RUNTIME_MANIFEST_INVALID', 'runtime manifest')
  if (
    manifest.schemaVersion !== 1 ||
    manifest.protocolVersion !== 1 ||
    manifest.platform !== target.platform ||
    manifest.arch !== target.arch ||
    canonicalJson(manifest.source) !== canonicalJson(sourceLock.source) ||
    manifest.sourceLockDigest !== canonicalSourceLockDigest(sourceLock) ||
    canonicalJson(manifest.patches) !==
      canonicalJson(
        sourceLock.patches.map((patchRecord) => ({
          file: patchRecord.file,
          sha256: patchRecord.sha256
        }))
      ) ||
    canonicalJson(manifest.operationCatalog) !== canonicalJson(sourceLock.operationCatalog) ||
    canonicalJson(manifest.operationSchemaRegistry) !==
      canonicalJson(sourceLock.operationSchemaRegistry) ||
    !hasEpochThirtyRuntimePatchTail(sourceLock.patches) ||
    manifest.runtimeInputLockDigest !== runtimeInputDigestForManifest(runtimeInputLock) ||
    canonicalJson(manifest.processTree) !== canonicalJson(runtimeInput.processTree)
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime manifest lock binding drifted')
  }
  assertRelativePath(manifest.serverEntry, 'RUNTIME_MANIFEST_INVALID', 'server entry')
  assertRelativePath(manifest.uiIife, 'RUNTIME_MANIFEST_INVALID', 'UI IIFE')
}

function validateManifestFiles(manifest) {
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime file manifest is empty')
  }
  const paths = []
  for (const file of manifest.files) {
    exactKeys(file, FILE_KEYS, 'RUNTIME_MANIFEST_INVALID', 'runtime manifest file')
    assertRelativePath(file.path, 'RUNTIME_MANIFEST_INVALID', 'runtime manifest file path')
    if (
      EVIDENCE_FILES.has(file.path) ||
      MUTABLE_ROOTS.has(file.path.split('/')[0].toLowerCase()) ||
      !SHA256_PATTERN.test(file.sha256) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      typeof file.executable !== 'boolean' ||
      typeof file.kind !== 'string' ||
      file.kind.length === 0
    ) {
      fail('RUNTIME_MANIFEST_INVALID', 'Runtime manifest file entry is invalid')
    }
    paths.push(file.path)
  }
  if (
    new Set(paths).size !== paths.length ||
    [...paths].sort(compareCodePoints).some((filePath, index) => filePath !== paths[index])
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime manifest file order is not canonical')
  }
  const serverFiles = manifest.files.filter(
    (file) => file.path === manifest.serverEntry && file.kind === 'server-entry'
  )
  const bundleFiles = manifest.files.filter(
    (file) => file.path === manifest.uiIife && file.kind === 'ui-iife'
  )
  const webIndexFiles = manifest.files.filter(
    (file) => file.path === 'ui/web/index.html' && file.kind === 'ui-web-index'
  )
  if (serverFiles.length !== 1 || bundleFiles.length !== 1 || webIndexFiles.length !== 1) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime entry or UI bundle identity is not exact')
  }
  return new Map(manifest.files.map((file) => [file.path, file]))
}

async function collectActualPayloadFiles(runtimeRoot) {
  const files = []
  async function visit(directory, prefix = '') {
    let entries
    try {
      entries = (await fs.promises.readdir(directory, { withFileTypes: true })).sort(
        (left, right) => compareCodePoints(left.name, right.name)
      )
    } catch {
      fail('RUNTIME_FILE_SET_MISMATCH', 'Runtime directory could not be enumerated')
    }
    for (const entry of entries) {
      const relativePath = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (prefix === '' && EVIDENCE_FILES.has(relativePath)) continue
      const absolutePath = path.join(directory, entry.name)
      if (entry.isSymbolicLink()) {
        fail('RUNTIME_FILE_SET_MISMATCH', 'Runtime payload cannot contain symlinks')
      }
      if (entry.isDirectory()) {
        await visit(absolutePath, relativePath)
      } else if (entry.isFile()) {
        files.push(relativePath)
      } else {
        fail('RUNTIME_FILE_SET_MISMATCH', 'Runtime payload contains a special file')
      }
    }
  }
  await visit(runtimeRoot)
  return files.sort(compareCodePoints)
}

async function verifyPayloadBytes(runtimeRoot, fileMap) {
  const actual = await collectActualPayloadFiles(runtimeRoot)
  const expected = [...fileMap.keys()]
  if (canonicalJson(actual) !== canonicalJson(expected)) {
    fail('RUNTIME_FILE_SET_MISMATCH', 'Runtime file set differs from its manifest')
  }
  const entries = [...fileMap]
  const batchSize = 16
  for (let index = 0; index < entries.length; index += batchSize) {
    await Promise.all(
      entries.slice(index, index + batchSize).map(async ([relativePath, file]) => {
        const absolutePath = resolveInside(
          runtimeRoot,
          relativePath,
          'RUNTIME_FILE_SET_MISMATCH',
          'runtime payload file'
        )
        let stats
        let bytes
        try {
          ;[stats, bytes] = await Promise.all([
            fs.promises.lstat(absolutePath),
            fs.promises.readFile(absolutePath)
          ])
        } catch {
          fail('RUNTIME_FILE_SET_MISMATCH', 'Runtime payload file is unavailable')
        }
        if (
          !stats.isFile() ||
          stats.isSymbolicLink() ||
          bytes.length !== file.size ||
          sha256(bytes) !== file.sha256 ||
          ((stats.mode & 0o111) !== 0) !== file.executable
        ) {
          fail('RUNTIME_FILE_DIGEST_MISMATCH', 'Runtime payload bytes or mode drifted')
        }
      })
    )
  }
}

function validateSbom(sbom, manifest, target) {
  exactKeys(sbom, SBOM_KEYS, 'RUNTIME_MANIFEST_INVALID', 'runtime SBOM')
  const expectedFiles = manifest.files.map((file) => ({
    path: file.path,
    sha256: file.sha256,
    size: file.size
  }))
  if (
    sbom.spdxVersion !== 'SPDX-2.3' ||
    sbom.dataLicense !== 'CC0-1.0' ||
    sbom.name !== `githave-paperclip-runtime-${target.platform}-${target.arch}` ||
    sbom.sourceLockDigest !== manifest.sourceLockDigest ||
    sbom.runtimeInputLockDigest !== manifest.runtimeInputLockDigest ||
    canonicalJson(sbom.packages) !== canonicalJson(manifest.packages) ||
    canonicalJson(sbom.files) !== canonicalJson(expectedFiles)
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime SBOM binding drifted')
  }
}

function expectedExecutableFormat(platform) {
  if (platform === 'darwin') return 'mach-o'
  if (platform === 'linux') return 'elf'
  return 'pe'
}

async function verifyExecutables({
  runtimeRoot,
  manifest,
  runtimeInput,
  target,
  inspectExecutable,
  verifyWindowsSignature
}) {
  if (typeof inspectExecutable !== 'function') {
    fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Executable inspector is unavailable')
  }
  const executableFiles = manifest.files.filter(
    (file) =>
      file.kind === 'executable' ||
      file.kind === 'postgres-native' ||
      file.kind === 'windows-job-helper'
  )
  for (const file of executableFiles) {
    const inspection = await inspectExecutable({
      destination: file.path,
      file: resolveInside(
        runtimeRoot,
        file.path,
        'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
        'runtime executable'
      )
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
          file.path !== 'bin/postgres' &&
          (architectures.length !== 1 || architectures[0] !== target.arch)))
    if (
      !isPlainObject(inspection) ||
      inspection.format !== expectedExecutableFormat(target.platform) ||
      inspection.platform !== target.platform ||
      inspection.arch !== target.arch ||
      !Array.isArray(inspection.dynamicDependencies) ||
      darwinArchitecturesInvalid ||
      (file.kind === 'windows-job-helper' && inspection.peMachine !== 'AMD64')
    ) {
      fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Runtime executable identity drifted')
    }
  }
  if (target.platform !== 'win32') return
  const helper = runtimeInput.processTree.helper
  if (helper.state !== 'finalized') {
    fail('WINDOWS_HELPER_UNFINALIZED', 'Windows helper lock is not finalized')
  }
  const helperFile = manifest.files.find(
    (file) => file.path === 'bin/paperclip-job-object-helper.exe'
  )
  if (
    !helperFile ||
    helperFile.kind !== 'windows-job-helper' ||
    helperFile.sha256 !== helper.artifact.sha256
  ) {
    fail('WINDOWS_HELPER_IDENTITY_MISMATCH', 'Windows helper artifact identity drifted')
  }
  if (typeof verifyWindowsSignature !== 'function') {
    fail('WINDOWS_HELPER_SIGNATURE_MISMATCH', 'Windows signature verifier is unavailable')
  }
  const signature = await verifyWindowsSignature({
    file: resolveInside(
      runtimeRoot,
      helperFile.path,
      'WINDOWS_HELPER_IDENTITY_MISMATCH',
      'Windows helper'
    )
  })
  if (
    !isPlainObject(signature) ||
    signature.status !== 'valid' ||
    signature.publisher !== helper.artifact.publisher ||
    signature.publisherThumbprint !== helper.artifact.publisherThumbprint ||
    signature.timestamp !== helper.artifact.timestamp
  ) {
    fail('WINDOWS_HELPER_SIGNATURE_MISMATCH', 'Windows helper signature evidence drifted')
  }
}

function rootIdentity(runtimeRoot) {
  let stats
  try {
    stats = fs.statSync(runtimeRoot)
  } catch {
    fail('RUNTIME_FILE_SET_MISMATCH', 'Runtime root is unavailable')
  }
  if (!stats.isDirectory()) {
    fail('RUNTIME_FILE_SET_MISMATCH', 'Runtime root is not a directory')
  }
  return Object.freeze({ device: String(stats.dev), inode: String(stats.ino) })
}

function createVerifiedReceipt({
  runtimeRoot,
  manifestBytes,
  manifest,
  now,
  operationTransportPatchDigest = null
}) {
  const operationTransportPatch = manifest.patches.find(
    (patch) => patch.file === OPERATION_TRANSPORT_PATCH_PATH
  )
  const resolvedOperationTransportPatchDigest =
    operationTransportPatchDigest ?? operationTransportPatch?.sha256
  if (!SHA256_PATTERN.test(resolvedOperationTransportPatchDigest)) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime operation transport patch binding is unavailable')
  }
  const receipt = Object.freeze({
    schemaVersion: 1,
    platform: manifest.platform,
    arch: manifest.arch,
    runtimeManifestDigest: sha256(manifestBytes),
    runtimeFilesDigest: sha256Json(manifest.files),
    sourceLockDigest: manifest.sourceLockDigest,
    runtimeInputLockDigest: manifest.runtimeInputLockDigest,
    operationCatalogDigest: manifest.operationCatalog.canonicalSha256,
    operationSchemaRegistryDigest: manifest.operationSchemaRegistry.canonicalSha256,
    operationTransportPatchDigest: resolvedOperationTransportPatchDigest,
    runtimeRootIdentity: rootIdentity(runtimeRoot),
    verifiedAt: new Date(now()).toISOString()
  })
  RECEIPTS.add(receipt)
  return receipt
}

export function isVerifiedRuntimeReceipt(value) {
  return isPlainObject(value) && RECEIPTS.has(value)
}

export function reverifyPackagedRuntimeReceipt({ receipt, runtimeRoot } = {}) {
  if (
    !isVerifiedRuntimeReceipt(receipt) ||
    typeof runtimeRoot !== 'string' ||
    !path.isAbsolute(runtimeRoot)
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Packaged runtime receipt re-verification input is invalid')
  }

  const resolvedRuntimeRoot = path.resolve(runtimeRoot)
  let rootStats
  try {
    rootStats = fs.lstatSync(resolvedRuntimeRoot)
  } catch {
    fail('RUNTIME_ROOT_IDENTITY_MISMATCH', 'Packaged runtime root identity is unavailable')
  }
  if (
    !rootStats.isDirectory() ||
    rootStats.isSymbolicLink() ||
    String(rootStats.dev) !== receipt.runtimeRootIdentity.device ||
    String(rootStats.ino) !== receipt.runtimeRootIdentity.inode
  ) {
    fail('RUNTIME_ROOT_IDENTITY_MISMATCH', 'Packaged runtime root identity changed before start')
  }

  const manifestPath = path.join(resolvedRuntimeRoot, 'runtime-manifest.json')
  let manifestStats
  let manifestBytes
  try {
    ;[manifestStats, manifestBytes] = [fs.lstatSync(manifestPath), fs.readFileSync(manifestPath)]
  } catch {
    fail('RUNTIME_MANIFEST_INVALID', 'Packaged runtime manifest is unavailable before start')
  }
  if (
    !manifestStats.isFile() ||
    manifestStats.isSymbolicLink() ||
    sha256(manifestBytes) !== receipt.runtimeManifestDigest
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Packaged runtime manifest changed before start')
  }
  return receipt
}

export async function verifyPackagedRuntimeDirectory({
  runtimeRoot,
  sourceLock,
  catalog,
  target,
  inspectExecutable,
  now = Date.now
}) {
  if (
    typeof runtimeRoot !== 'string' ||
    !path.isAbsolute(runtimeRoot) ||
    !isPlainObject(sourceLock) ||
    sourceLock.state !== 'complete' ||
    !isPlainObject(catalog) ||
    !Array.isArray(catalog.operations) ||
    !isPlainObject(target) ||
    !['darwin', 'linux', 'win32'].includes(target.platform) ||
    !['arm64', 'x64'].includes(target.arch) ||
    typeof inspectExecutable !== 'function' ||
    typeof now !== 'function'
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Packaged runtime verifier input is incomplete')
  }
  const resolvedRuntimeRoot = path.resolve(runtimeRoot)
  const manifestPath = path.join(resolvedRuntimeRoot, 'runtime-manifest.json')
  let manifestBytes
  try {
    manifestBytes = fs.readFileSync(manifestPath)
  } catch {
    fail('RUNTIME_MANIFEST_INVALID', 'Packaged runtime manifest is unavailable')
  }
  const manifest = readJson(manifestPath, 'RUNTIME_MANIFEST_INVALID', 'packaged runtime manifest')
  exactKeys(manifest, MANIFEST_KEYS, 'RUNTIME_MANIFEST_INVALID', 'packaged runtime manifest')
  if (
    manifest.schemaVersion !== 1 ||
    manifest.protocolVersion !== 1 ||
    manifest.platform !== target.platform ||
    manifest.arch !== target.arch ||
    canonicalJson(manifest.source) !== canonicalJson(sourceLock.source) ||
    manifest.sourceLockDigest !== canonicalSourceLockDigest(sourceLock) ||
    canonicalJson(manifest.patches) !== canonicalJson(sourceLock.patches) ||
    canonicalJson(manifest.operationCatalog) !== canonicalJson(sourceLock.operationCatalog) ||
    canonicalJson(manifest.operationSchemaRegistry) !==
      canonicalJson(sourceLock.operationSchemaRegistry) ||
    catalog.catalogVersion !== sourceLock.operationCatalog.catalogVersion ||
    catalog.sourceTree !== sourceLock.source.tree ||
    !SHA256_PATTERN.test(manifest.runtimeInputLockDigest)
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Packaged runtime authority binding drifted')
  }
  assertRelativePath(manifest.serverEntry, 'RUNTIME_MANIFEST_INVALID', 'server entry')
  assertRelativePath(manifest.uiIife, 'RUNTIME_MANIFEST_INVALID', 'UI IIFE')
  const fileMap = validateManifestFiles(manifest)
  await verifyPayloadBytes(resolvedRuntimeRoot, fileMap)

  const executableFiles = manifest.files.filter(
    (file) =>
      file.kind === 'executable' ||
      file.kind === 'postgres-native' ||
      file.kind === 'windows-job-helper'
  )
  for (const file of executableFiles) {
    const inspection = await inspectExecutable({
      destination: file.path,
      file: resolveInside(
        resolvedRuntimeRoot,
        file.path,
        'RUNTIME_EXECUTABLE_IDENTITY_MISMATCH',
        'packaged runtime executable'
      )
    })
    if (
      !isPlainObject(inspection) ||
      inspection.format !== expectedExecutableFormat(target.platform) ||
      inspection.platform !== target.platform ||
      inspection.arch !== target.arch ||
      !Array.isArray(inspection.dynamicDependencies)
    ) {
      fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Packaged runtime executable identity drifted')
    }
  }

  if (manifest.packages.length > 0 || manifest.coreExecutablePlugins.length > 0) {
    const sbom = readJson(
      path.join(resolvedRuntimeRoot, 'sbom.spdx.json'),
      'RUNTIME_MANIFEST_INVALID',
      'packaged runtime SBOM'
    )
    let notices
    try {
      notices = fs.readFileSync(path.join(resolvedRuntimeRoot, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
    } catch {
      fail('RUNTIME_MANIFEST_INVALID', 'Packaged runtime notices are unavailable')
    }
    validateSbom(sbom, manifest, target)
    validatePackageInventory(manifest.packages)
    if (notices !== expectedNotices(manifest.coreExecutablePlugins, manifest.packages)) {
      fail('RUNTIME_PLUGIN_CLOSURE_MISMATCH', 'Packaged runtime notices are not exact')
    }
  }

  const operationTransportPatch = sourceLock.patches.find(
    (patch) => patch.file === OPERATION_TRANSPORT_PATCH_PATH
  )
  const syntheticEmptyCatalogPatch =
    catalog.operations.length === 0 && sourceLock.patches.length === 1
      ? sourceLock.patches[0]?.sha256
      : null
  return createVerifiedReceipt({
    runtimeRoot: resolvedRuntimeRoot,
    manifestBytes,
    manifest,
    now,
    operationTransportPatchDigest: operationTransportPatch?.sha256 ?? syntheticEmptyCatalogPatch
  })
}

export async function verifyRuntimeDirectory({
  repositoryRoot,
  runtimeRoot,
  sourceLock,
  runtimeInputLock,
  target,
  inspectExecutable,
  verifyWindowsSignature,
  now = Date.now
}) {
  if (
    typeof repositoryRoot !== 'string' ||
    typeof runtimeRoot !== 'string' ||
    !isPlainObject(sourceLock) ||
    !isPlainObject(runtimeInputLock) ||
    !isPlainObject(target) ||
    typeof now !== 'function'
  ) {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime verifier input is incomplete')
  }
  const resolvedRuntimeRoot = path.resolve(runtimeRoot)
  const manifestPath = path.join(resolvedRuntimeRoot, 'runtime-manifest.json')
  const sbomPath = path.join(resolvedRuntimeRoot, 'sbom.spdx.json')
  const noticesPath = path.join(resolvedRuntimeRoot, 'THIRD_PARTY_NOTICES.txt')
  let manifestBytes
  let notices
  try {
    manifestBytes = fs.readFileSync(manifestPath)
    notices = fs.readFileSync(noticesPath, 'utf8')
  } catch {
    fail('RUNTIME_MANIFEST_INVALID', 'Runtime evidence files are unavailable')
  }
  const manifest = readJson(manifestPath, 'RUNTIME_MANIFEST_INVALID', 'runtime manifest')
  const sbom = readJson(sbomPath, 'RUNTIME_MANIFEST_INVALID', 'runtime SBOM')
  const runtimeInput = validateLocks({
    repositoryRoot,
    sourceLock,
    runtimeInputLock,
    target
  })
  validateManifestBindings({ manifest, sourceLock, runtimeInputLock, runtimeInput, target })
  const fileMap = validateManifestFiles(manifest)
  validateSbom(sbom, manifest, target)
  validatePluginEvidence({ sourceLock, runtimeInputLock, manifest, sbom, notices })
  await verifyPayloadBytes(resolvedRuntimeRoot, fileMap)
  await verifyExecutables({
    runtimeRoot: resolvedRuntimeRoot,
    manifest,
    runtimeInput,
    target,
    inspectExecutable,
    verifyWindowsSignature
  })
  return createVerifiedReceipt({
    runtimeRoot: resolvedRuntimeRoot,
    manifestBytes,
    manifest,
    now
  })
}

export function parseRuntimeVerifierArguments(argv, currentPlatform = process.platform) {
  if (!Array.isArray(argv) || typeof currentPlatform !== 'string') {
    fail('RUNTIME_VERIFIER_CLI_INVALID', 'Runtime verifier CLI input is invalid')
  }
  const values = new Map()
  for (const argument of argv) {
    const match = /^(--platform|--arch)=([^\0]+)$/.exec(argument)
    if (!match || values.has(match[1])) {
      fail('RUNTIME_VERIFIER_CLI_INVALID', 'Runtime verifier argument is unknown or duplicated')
    }
    values.set(match[1], match[2])
  }
  const platform = values.get('--platform')
  const arch = values.get('--arch')
  if (
    values.size !== 2 ||
    platform !== currentPlatform ||
    platform !== 'darwin' ||
    !['arm64', 'x64'].includes(arch)
  ) {
    fail(
      'RUNTIME_VERIFIER_CLI_INVALID',
      'Runtime verifier requires one locked target for the current Darwin platform'
    )
  }
  return { platform, arch }
}

function parseDarwinPlatform(loadCommands) {
  const platformCodes = [...loadCommands.matchAll(/^\s*platform (\d+)\s*$/gm)].map((match) =>
    Number.parseInt(match[1], 10)
  )
  const platforms = new Set(
    platformCodes.map((code) => {
      if (code === 1) return 'darwin'
      if (code === 7) return 'ios-simulator'
      return `apple-platform-${code}`
    })
  )
  if (loadCommands.includes('cmd LC_VERSION_MIN_MACOSX')) platforms.add('darwin')
  if (loadCommands.includes('cmd LC_VERSION_MIN_IPHONEOS')) platforms.add('ios')
  if (platforms.size !== 1) {
    fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Mach-O platform identity is not exact')
  }
  return [...platforms][0]
}

export function createDarwinRuntimeInspector(runner, targetArch = 'x64') {
  if (typeof runner !== 'function' || !['arm64', 'x64'].includes(targetArch)) {
    fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Darwin executable inspector is incomplete')
  }
  return async function inspectDarwinRuntimeExecutable({ destination, file }) {
    const architectures = runner({ command: '/usr/bin/lipo', args: ['-archs', file] })
      .stdout.trim()
      .split(/\s+/)
      .map((architecture) => (architecture === 'x86_64' ? 'x64' : architecture))
      .sort(compareCodePoints)
    const loadCommands = runner({ command: '/usr/bin/otool', args: ['-l', file] }).stdout
    const dependencies = runner({ command: '/usr/bin/otool', args: ['-L', file] }).stdout
    const dynamicDependencies = [
      ...new Set(
        dependencies
          .split('\n')
          .map((line) => /^\s+([^\s]+)\s+\(compatibility version/.exec(line)?.[1])
          .filter((value) => typeof value === 'string')
      )
    ].sort(compareCodePoints)
    return {
      format: 'mach-o',
      platform: parseDarwinPlatform(loadCommands),
      arch: targetArch,
      architectures,
      dynamicDependencies,
      destination
    }
  }
}

function createClosedDarwinRunner(repositoryRoot) {
  return ({ command, args }) => {
    const child = spawnSync(command, args, {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      maxBuffer: 64 * 1024 * 1024,
      shell: false
    })
    if (child.error !== undefined || child.status !== 0) {
      fail('RUNTIME_EXECUTABLE_IDENTITY_MISMATCH', 'Darwin executable inspection failed')
    }
    return { stdout: child.stdout ?? '', stderr: child.stderr ?? '' }
  }
}

async function main() {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
  const target = parseRuntimeVerifierArguments(process.argv.slice(2))
  const sourceLock = readJson(
    path.join(repositoryRoot, EPOCH_THIRTY_SOURCE_LOCK_PATH),
    'RUNTIME_MANIFEST_INVALID',
    'Paperclip source lock'
  )
  const runtimeInputLock = readJson(
    path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json'),
    'RUNTIME_MANIFEST_INVALID',
    'Paperclip runtime input lock'
  )
  const runtimeRoot = path.join(
    repositoryRoot,
    '.paperclip-dist',
    `${target.platform}-${target.arch}`,
    'runtime'
  )
  const receipt = await verifyRuntimeDirectory({
    repositoryRoot,
    runtimeRoot,
    sourceLock,
    runtimeInputLock,
    target,
    inspectExecutable: createDarwinRuntimeInspector(
      createClosedDarwinRunner(repositoryRoot),
      target.arch
    )
  })
  process.stdout.write(
    `${JSON.stringify({ schemaVersion: 1, status: 'verified', target: `${target.platform}-${target.arch}`, receipt })}\n`
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'RUNTIME_VERIFICATION_FAILED', message: error?.message })}\n`
    )
    process.exitCode = 1
  })
}
