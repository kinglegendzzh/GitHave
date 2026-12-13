import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { AGENT_TOOLCHAIN_PLATFORM_IDS } from './hostPlatform.js'

const TOOL_IDS = Object.freeze([
  'paperclip',
  'cc-switch',
  'codex',
  'claude',
  'opencode',
  'pi',
  'hermes',
  'deepseek-harness'
])
const TOOL_CATEGORY_BY_ID = Object.freeze({
  paperclip: 'orchestrator',
  'cc-switch': 'configuration_sidecar',
  codex: 'agent_cli',
  claude: 'agent_cli',
  opencode: 'agent_cli',
  pi: 'agent_cli',
  hermes: 'agent_cli',
  'deepseek-harness': 'agent_harness'
})
const AGENT_CLI_TOOL_IDS = Object.freeze(
  TOOL_IDS.filter((toolId) => TOOL_CATEGORY_BY_ID[toolId] === 'agent_cli')
)
const TOOL_ID_SET = new Set(TOOL_IDS)
const PLATFORM_IDS = AGENT_TOOLCHAIN_PLATFORM_IDS
const PLATFORM_ID_SET = new Set(PLATFORM_IDS)
const CATEGORY_IDS = new Set([
  'orchestrator',
  'configuration_sidecar',
  'agent_cli',
  'agent_harness'
])
const DELIVERY_IDS = new Set(['bundled', 'managed_private'])
const AVAILABILITY_IDS = new Set([
  'existing_authority',
  'locked_assets',
  'lock_pending',
  'unsupported'
])
const EXTRACTION_FORMAT_IDS = new Set(['tar_gz', 'zip', 'binary', 'npm_lock'])
const CAPABILITY_IDS = new Set([
  'orchestration',
  'task_management',
  'project_binding',
  'provider_config',
  'mcp_config',
  'skills_config',
  'backup',
  'managed_run',
  'session_continuity',
  'cancel',
  'tool_events',
  'cost',
  'skills',
  'verification',
  'standalone_harness'
])
const PROBE_PROFILE_IDS = new Set([
  'paperclip_runtime',
  'cc_switch_core',
  'codex_cli',
  'claude_cli',
  'opencode_cli',
  'pi_cli',
  'hermes_cli',
  'deepseek_harness'
])
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/u
const ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/u

export class LockedToolRegistryError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LockedToolRegistryError'
    this.code = code
  }
}

function fail(code, message) {
  throw new LockedToolRegistryError(code, message)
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
  if (!isPlainObject(value)) fail('TOOLCHAIN_LOCK_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('TOOLCHAIN_LOCK_INVALID', `${label} has unknown or missing fields`)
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

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function frozenClone(value) {
  return deepFreeze(structuredClone(value))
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
    fail('TOOLCHAIN_LOCK_INVALID', `${label} must stay inside the repository or asset root`)
  }
}

function validateImmutableHttpsOrigin(value) {
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool asset origin must be an immutable HTTPS URL')
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.hash !== '' ||
    /(?:^|[/.@_-])(?:latest|main|master|head)(?:$|[/.@_-])/iu.test(parsed.pathname)
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool asset origin must be an immutable HTTPS URL')
  }
}

function validateRedirectHosts(value) {
  if (
    !Array.isArray(value) ||
    new Set(value).size !== value.length ||
    value.some(
      (host) =>
        typeof host !== 'string' ||
        host.length === 0 ||
        host !== host.toLowerCase() ||
        !/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/u.test(host)
    )
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool redirect hosts must be a closed hostname set')
  }
}

function validateProbe(probe) {
  exactKeys(
    probe,
    ['argv', 'outputRegex', 'outputStream', 'timeoutMs', 'maxOutputBytes'],
    'tool probe'
  )
  if (
    !Array.isArray(probe.argv) ||
    probe.argv.length === 0 ||
    probe.argv.some((argument) => typeof argument !== 'string' || argument.length === 0) ||
    typeof probe.outputRegex !== 'string' ||
    !probe.outputRegex.startsWith('^') ||
    !probe.outputRegex.endsWith('$') ||
    !['stdout', 'stderr'].includes(probe.outputStream) ||
    !Number.isSafeInteger(probe.timeoutMs) ||
    probe.timeoutMs < 100 ||
    probe.timeoutMs > 60_000 ||
    !Number.isSafeInteger(probe.maxOutputBytes) ||
    probe.maxOutputBytes < 1 ||
    probe.maxOutputBytes > 16 * 1024 * 1024
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool probe is not closed')
  }
  try {
    new RegExp(probe.outputRegex, 'u')
  } catch {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool probe regex is invalid')
  }
}

function validateChannel(channel, channelId) {
  if (channelId !== 'stable') {
    fail('TOOLCHAIN_LOCK_INVALID', 'Only the stable tool channel is supported')
  }
  exactKeys(
    channel,
    [
      'version',
      'origin',
      'redirectHosts',
      'assetName',
      'byteLength',
      'sha256',
      'extraction',
      'fileCount',
      'treeDigest',
      'files',
      'entrypoint',
      'license',
      'probe'
    ],
    'tool channel'
  )
  if (
    !SEMVER_PATTERN.test(channel.version) ||
    typeof channel.assetName !== 'string' ||
    channel.assetName.length === 0 ||
    path.posix.basename(channel.assetName) !== channel.assetName ||
    !Number.isSafeInteger(channel.byteLength) ||
    channel.byteLength < 1 ||
    !SHA256_PATTERN.test(channel.sha256) ||
    !EXTRACTION_FORMAT_IDS.has(channel.extraction) ||
    !Number.isSafeInteger(channel.fileCount) ||
    channel.fileCount < 2 ||
    !SHA256_PATTERN.test(channel.treeDigest) ||
    !Array.isArray(channel.files) ||
    channel.files.length < 2 ||
    channel.files.length > channel.fileCount
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool channel identity is invalid')
  }
  validateImmutableHttpsOrigin(channel.origin)
  validateRedirectHosts(channel.redirectHosts)
  validateRelativePath(channel.entrypoint, 'Tool entrypoint')
  const filePaths = new Set()
  for (const file of channel.files) {
    exactKeys(file, ['path', 'byteLength', 'sha256', 'mode'], 'tool asset file')
    validateRelativePath(file.path, 'Tool asset file')
    if (
      filePaths.has(file.path) ||
      !Number.isSafeInteger(file.byteLength) ||
      file.byteLength < 0 ||
      !SHA256_PATTERN.test(file.sha256) ||
      !['executable', 'data'].includes(file.mode)
    ) {
      fail('TOOLCHAIN_LOCK_INVALID', 'Tool asset file is invalid')
    }
    filePaths.add(file.path)
  }
  if (!filePaths.has(channel.entrypoint)) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool entrypoint is missing from the file manifest')
  }
  exactKeys(channel.license, ['spdx', 'noticePath', 'sourcePath'], 'tool license')
  if (
    typeof channel.license.spdx !== 'string' ||
    channel.license.spdx.length === 0 ||
    typeof channel.license.noticePath !== 'string' ||
    typeof channel.license.sourcePath !== 'string'
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool license is invalid')
  }
  validateRelativePath(channel.license.noticePath, 'Tool license notice')
  validateRelativePath(channel.license.sourcePath, 'Tool license source')
  if (!filePaths.has(channel.license.noticePath)) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool license notice is missing from the file manifest')
  }
  validateProbe(channel.probe)
}

function validateAuthority(authority) {
  exactKeys(
    authority,
    ['kind', 'sourceLockPath', 'runtimeInputLockPath'],
    'existing tool authority'
  )
  if (!['paperclip_epoch', 'cc_switch_core'].includes(authority.kind)) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Existing authority kind is unsupported')
  }
  validateRelativePath(authority.sourceLockPath, 'Source lock path')
  validateRelativePath(authority.runtimeInputLockPath, 'Runtime input lock path')
}

function validatePlatform(platform) {
  exactKeys(platform, ['availability', 'authority', 'channels', 'probeProfile'], 'tool platform')
  if (
    !AVAILABILITY_IDS.has(platform.availability) ||
    !PROBE_PROFILE_IDS.has(platform.probeProfile) ||
    !isPlainObject(platform.channels)
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Tool platform is invalid')
  }
  if (platform.availability === 'existing_authority') {
    validateAuthority(platform.authority)
    if (Object.keys(platform.channels).length !== 0) {
      fail('TOOLCHAIN_LOCK_INVALID', 'Existing authority cannot also declare managed assets')
    }
    return
  }
  if (platform.authority !== null) {
    fail(
      'TOOLCHAIN_LOCK_INVALID',
      'Managed or pending platform cannot declare an existing authority'
    )
  }
  const channels = Object.entries(platform.channels)
  if (['lock_pending', 'unsupported'].includes(platform.availability) && channels.length !== 0) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Unavailable platform cannot expose installable channels')
  }
  if (platform.availability === 'locked_assets' && channels.length === 0) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Locked platform must expose an immutable asset channel')
  }
  for (const [channelId, channel] of channels) validateChannel(channel, channelId)
}

function validateTool(tool, expectedToolId) {
  exactKeys(
    tool,
    ['toolId', 'category', 'delivery', 'displayNameKey', 'adapterId', 'capabilities', 'platforms'],
    `tool ${expectedToolId}`
  )
  if (
    tool.toolId !== expectedToolId ||
    tool.category !== TOOL_CATEGORY_BY_ID[expectedToolId] ||
    !ID_PATTERN.test(tool.toolId) ||
    !CATEGORY_IDS.has(tool.category) ||
    !DELIVERY_IDS.has(tool.delivery) ||
    !KEY_PATTERN.test(tool.displayNameKey) ||
    (tool.adapterId !== null && !ID_PATTERN.test(tool.adapterId)) ||
    !Array.isArray(tool.capabilities) ||
    tool.capabilities.length === 0 ||
    new Set(tool.capabilities).size !== tool.capabilities.length ||
    tool.capabilities.some((capability) => !CAPABILITY_IDS.has(capability))
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', `Tool ${expectedToolId} metadata is invalid`)
  }
  exactKeys(tool.platforms, PLATFORM_IDS, `tool ${expectedToolId} platforms`)
  for (const platform of Object.values(tool.platforms)) validatePlatform(platform)
  if (
    tool.category === 'agent_cli' &&
    (tool.delivery !== 'managed_private' || tool.adapterId === null)
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Agent CLI must be privately managed and adapter-bound')
  }
  if (
    tool.category === 'agent_harness' &&
    (tool.delivery !== 'managed_private' || tool.adapterId !== null)
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Standalone harness must be privately managed and adapter-free')
  }
  if (!['agent_cli', 'agent_harness'].includes(tool.category) && tool.delivery !== 'bundled') {
    fail('TOOLCHAIN_LOCK_INVALID', 'Built-in tools must be bundled')
  }
}

export function validateAgentToolchainsLock(lock) {
  exactKeys(lock, ['schemaVersion', 'lockRevision', 'tools'], 'agent toolchains lock')
  if (
    lock.schemaVersion !== 1 ||
    typeof lock.lockRevision !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(lock.lockRevision) ||
    Number.isNaN(Date.parse(`${lock.lockRevision}T00:00:00.000Z`))
  ) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Agent toolchains lock metadata is invalid')
  }
  exactKeys(lock.tools, TOOL_IDS, 'agent toolchains')
  for (const toolId of TOOL_IDS) validateTool(lock.tools[toolId], toolId)
  return frozenClone(lock)
}

function assertContainedFile(repositoryRoot, targetPath) {
  const canonicalRoot = fs.realpathSync(repositoryRoot)
  const canonicalTarget = fs.realpathSync(targetPath)
  const relative = path.relative(canonicalRoot, canonicalTarget)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Agent toolchains lock escapes the repository')
  }
  const stat = fs.lstatSync(targetPath)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Agent toolchains lock must be a regular file')
  }
}

export function loadLockedToolRegistry({
  repositoryRoot,
  lockPath = path.join(repositoryRoot, 'config/agent-toolchains.lock.json')
} = {}) {
  if (typeof repositoryRoot !== 'string' || !path.isAbsolute(repositoryRoot)) {
    fail('TOOLCHAIN_LOCK_INVALID', 'Registry requires an absolute repository root')
  }
  assertContainedFile(repositoryRoot, lockPath)
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  } catch {
    fail('TOOLCHAIN_LOCK_INVALID', 'Agent toolchains lock cannot be decoded')
  }
  const lock = validateAgentToolchainsLock(parsed)
  const registryDigest = crypto.createHash('sha256').update(canonicalJson(lock)).digest('hex')
  const registry = {
    schemaVersion: lock.schemaVersion,
    lockRevision: lock.lockRevision,
    registryDigest,
    toolIds: TOOL_IDS,
    tools: lock.tools,
    select(toolId, platformId) {
      if (!TOOL_ID_SET.has(toolId)) {
        fail('TOOLCHAIN_UNKNOWN_TOOL', 'Unknown agent tool')
      }
      if (!PLATFORM_ID_SET.has(platformId)) {
        fail('TOOLCHAIN_UNSUPPORTED_PLATFORM', 'Unsupported agent tool platform')
      }
      return deepFreeze({
        registryDigest,
        tool: lock.tools[toolId],
        platform: lock.tools[toolId].platforms[platformId],
        platformId
      })
    }
  }
  return deepFreeze(registry)
}

export const AGENT_TOOL_IDS = TOOL_IDS
export const AGENT_TOOLCHAIN_CLI_IDS = AGENT_CLI_TOOL_IDS
export const MANAGED_AGENT_TOOL_IDS = Object.freeze(
  TOOL_IDS.filter((toolId) => ['agent_cli', 'agent_harness'].includes(TOOL_CATEGORY_BY_ID[toolId]))
)
export const AGENT_TOOL_PLATFORM_IDS = PLATFORM_IDS
