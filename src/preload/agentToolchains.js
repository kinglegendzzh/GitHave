'use strict'

const TOOL_IDS = new Set([
  'paperclip',
  'cc-switch',
  'codex',
  'claude',
  'opencode',
  'pi',
  'hermes',
  'deepseek-harness'
])
const ACTIONS = new Set([
  'install',
  'install_managed',
  'verify',
  'login',
  'repair',
  'update',
  'rollback',
  'uninstall_preserve_data',
  'purge'
])
const RESOURCES = new Set(['overview', 'providers', 'mcp', 'skills', 'snapshots'])
const CC_SWITCH_APPS = new Set(['claude', 'codex', 'opencode', 'pi', 'hermes'])
const CC_SWITCH_MUTATIONS = new Set([
  'provider.switch',
  'provider.delete',
  'mcp.toggle',
  'mcp.delete',
  'skill.uninstall',
  'snapshot.create',
  'snapshot.restore'
])
const CONFIG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const SNAPSHOT_ID_PATTERN = /^snapshot-[A-Za-z0-9._:-]{1,118}\.sql$/u
const CHANNELS = Object.freeze({
  list: 'githave-agent-toolchains:list',
  mutate: 'githave-agent-toolchains:mutate',
  readCcSwitch: 'githave-agent-toolchains:cc-switch-read',
  mutateCcSwitch: 'githave-agent-toolchains:cc-switch-mutate',
  progress: 'githave-agent-toolchains:progress'
})

function fail() {
  const error = new Error('INVALID_AGENT_TOOLCHAIN_SURFACE')
  error.code = 'INVALID_AGENT_TOOLCHAIN_SURFACE'
  throw error
}

function plain(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.prototype.toString.call(value) === '[object Object]'
  )
}

function exact(value, keys) {
  if (!plain(value)) fail()
  const actual = Reflect.ownKeys(value)
  if (
    actual.some((key) => typeof key !== 'string') ||
    actual.length !== keys.length ||
    keys.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    fail()
  }
}

function bounded(value, limit = 128) {
  return typeof value === 'string' && value.length > 0 && value.length <= limit
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function clone(value, maximumBytes = 1024 * 1024) {
  let encoded
  try {
    encoded = JSON.stringify(value)
  } catch {
    fail()
  }
  if (typeof encoded !== 'string' || Buffer.byteLength(encoded, 'utf8') > maximumBytes) fail()
  try {
    return deepFreeze(structuredClone(value))
  } catch {
    fail()
  }
}

function validateMutation(input) {
  exact(input, ['toolId', 'action', 'channelId', 'confirmation'])
  if (
    !TOOL_IDS.has(input.toolId) ||
    !ACTIONS.has(input.action) ||
    input.channelId !== 'stable' ||
    (input.confirmation !== null && !bounded(input.confirmation))
  ) {
    fail()
  }
  return clone(input, 1024)
}

function validateRead(input) {
  exact(input, ['resource', 'app'])
  if (!RESOURCES.has(input.resource)) fail()
  if (input.resource === 'providers' ? !CC_SWITCH_APPS.has(input.app) : input.app !== null) fail()
  return clone(input, 256)
}

function validateCcSwitchMutation(input) {
  exact(input, ['action', 'app', 'id', 'enabled', 'confirmation'])
  if (!CC_SWITCH_MUTATIONS.has(input.action)) fail()
  const appScoped =
    input.action === 'provider.switch' ||
    input.action === 'provider.delete' ||
    input.action === 'mcp.toggle'
  const idRequired = input.action !== 'snapshot.create'
  const idPattern = input.action === 'snapshot.restore' ? SNAPSHOT_ID_PATTERN : CONFIG_ID_PATTERN
  if (
    (appScoped ? !CC_SWITCH_APPS.has(input.app) : input.app !== null) ||
    (idRequired ? typeof input.id !== 'string' || !idPattern.test(input.id) : input.id !== null) ||
    (input.action === 'mcp.toggle' ? typeof input.enabled !== 'boolean' : input.enabled !== null) ||
    (input.confirmation !== null && !bounded(input.confirmation))
  ) {
    fail()
  }
  return clone(input, 1024)
}

function validateProgress(value) {
  if (!plain(value) || value.schemaVersion !== 1 || !bounded(value.operationId)) fail()
  if (!TOOL_IDS.has(value.toolId) || !ACTIONS.has(value.action)) fail()
  if (!['started', 'completed', 'failed'].includes(value.phase)) fail()
  return clone(value, 4096)
}

function createAgentToolchainsApi(ipcRenderer) {
  if (
    typeof ipcRenderer?.invoke !== 'function' ||
    typeof ipcRenderer?.on !== 'function' ||
    typeof ipcRenderer?.removeListener !== 'function'
  ) {
    fail()
  }
  return Object.freeze({
    list: Object.freeze(async () => clone(await ipcRenderer.invoke(CHANNELS.list))),
    mutate: Object.freeze(async (input) =>
      clone(await ipcRenderer.invoke(CHANNELS.mutate, validateMutation(input)))
    ),
    readCcSwitch: Object.freeze(async (input) =>
      clone(await ipcRenderer.invoke(CHANNELS.readCcSwitch, validateRead(input)))
    ),
    mutateCcSwitch: Object.freeze(async (input) =>
      clone(await ipcRenderer.invoke(CHANNELS.mutateCcSwitch, validateCcSwitchMutation(input)))
    ),
    onProgress: Object.freeze((listener) => {
      if (typeof listener !== 'function') fail()
      const receive = (_event, value) => {
        try {
          listener(validateProgress(value))
        } catch {
          // Invalid Main events never become renderer authority.
        }
      }
      ipcRenderer.on(CHANNELS.progress, receive)
      let disposed = false
      return Object.freeze(() => {
        if (disposed) return
        disposed = true
        ipcRenderer.removeListener(CHANNELS.progress, receive)
      })
    })
  })
}

module.exports = Object.freeze({ CHANNELS, createAgentToolchainsApi })
