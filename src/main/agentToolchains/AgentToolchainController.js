import { hasGovernedAdapter } from './AgentAssignmentReadiness.js'
import { AGENT_TOOL_IDS } from './LockedToolRegistry.js'
import { projectToolchainStatus } from './ToolchainStatusProjector.js'
import { compareCodePoints, frozenClone, isPlainObject } from './durableJson.js'
import { isAgentToolchainPlatformId, resolveAgentToolchainPlatformId } from './hostPlatform.js'

const PLATFORM_ID = resolveAgentToolchainPlatformId()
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
const CC_SWITCH_READS = Object.freeze({
  overview: 'system.snapshot',
  providers: 'providers.list',
  mcp: 'mcp.list',
  skills: 'skills.list',
  snapshots: 'database.snapshots.list'
})
const CC_SWITCH_APPS = new Set(['claude', 'codex', 'opencode', 'pi', 'hermes'])
const CC_SWITCH_MUTATIONS = Object.freeze({
  'provider.switch': 'providers.switch',
  'provider.delete': 'providers.delete',
  'mcp.toggle': 'mcp.toggle',
  'mcp.delete': 'mcp.delete',
  'skill.uninstall': 'skills.uninstall',
  'snapshot.create': 'database.snapshots.create',
  'snapshot.restore': 'database.snapshots.restore'
})
const CONFIG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const SNAPSHOT_ID_PATTERN = /^snapshot-[A-Za-z0-9._:-]{1,118}\.sql$/u

export class AgentToolchainControllerError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentToolchainControllerError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentToolchainControllerError(code, message)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('AGENT_TOOLCHAIN_INPUT_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('AGENT_TOOLCHAIN_INPUT_INVALID', `${label} has unknown or missing fields`)
  }
}

function validateMetadata(value) {
  exactKeys(
    value,
    ['version', 'license', 'diskBytes', 'lastVerifiedAt', 'authority'],
    'toolchain metadata'
  )
  if (
    (value.version !== null && (typeof value.version !== 'string' || value.version.length > 128)) ||
    (value.license !== null && (typeof value.license !== 'string' || value.license.length > 64)) ||
    (value.diskBytes !== null && (!Number.isSafeInteger(value.diskBytes) || value.diskBytes < 0)) ||
    (value.lastVerifiedAt !== null &&
      (typeof value.lastVerifiedAt !== 'string' ||
        Number.isNaN(Date.parse(value.lastVerifiedAt)) ||
        new Date(value.lastVerifiedAt).toISOString() !== value.lastVerifiedAt)) ||
    typeof value.authority !== 'string' ||
    value.authority.length === 0 ||
    value.authority.length > 128
  ) {
    fail('AGENT_TOOLCHAIN_STATUS_INVALID', 'Toolchain metadata is invalid')
  }
}

export function createAgentToolchainController({
  registry,
  factsProvider,
  actionHandlers,
  ccSwitchManager,
  onProgress = () => undefined,
  platformId = PLATFORM_ID
} = {}) {
  if (
    registry === null ||
    typeof registry?.select !== 'function' ||
    typeof factsProvider !== 'function' ||
    !isPlainObject(actionHandlers) ||
    Object.entries(actionHandlers).some(
      ([key, value]) => !ACTIONS.has(key) || typeof value !== 'function'
    ) ||
    typeof ccSwitchManager?.request !== 'function' ||
    typeof ccSwitchManager?.mutate !== 'function' ||
    typeof ccSwitchManager?.snapshot !== 'function' ||
    typeof onProgress !== 'function' ||
    !isAgentToolchainPlatformId(platformId)
  ) {
    fail('AGENT_TOOLCHAIN_CONTROLLER_INVALID', 'Controller dependencies are incomplete')
  }

  async function inspect(toolId) {
    const selection = registry.select(toolId, platformId)
    const observed = await factsProvider(toolId, selection)
    exactKeys(observed, ['facts', 'metadata'], 'toolchain observation')
    validateMetadata(observed.metadata)
    const projected = projectToolchainStatus(registry, {
      toolId,
      platformId,
      facts: observed.facts
    })
    return frozenClone({
      ...projected,
      displayNameKey: selection.tool.displayNameKey,
      category: selection.tool.category,
      delivery: selection.tool.delivery,
      adapterId: selection.tool.adapterId,
      governedAdapter: hasGovernedAdapter(toolId, selection.tool.adapterId),
      capabilities: selection.tool.capabilities,
      platformAvailability: selection.platform.availability,
      metadata: observed.metadata
    })
  }

  async function list() {
    const tools = []
    for (const toolId of AGENT_TOOL_IDS) tools.push(await inspect(toolId))
    return Object.freeze({
      schemaVersion: 1,
      platformId,
      registryDigest: registry.registryDigest,
      tools: frozenClone(tools)
    })
  }

  async function mutate(input) {
    exactKeys(input, ['toolId', 'action', 'channelId', 'confirmation'], 'toolchain mutation')
    if (
      !ACTIONS.has(input.action) ||
      input.channelId !== 'stable' ||
      (input.confirmation !== null &&
        (typeof input.confirmation !== 'string' || input.confirmation.length > 128))
    ) {
      fail('AGENT_TOOLCHAIN_INPUT_INVALID', 'Toolchain mutation is invalid')
    }
    const before = await inspect(input.toolId)
    if (!before.allowedActions.includes(input.action)) {
      fail('AGENT_TOOLCHAIN_ACTION_FORBIDDEN', 'Toolchain action is not currently allowed')
    }
    const handler = actionHandlers[input.action]
    if (typeof handler !== 'function') {
      fail('AGENT_TOOLCHAIN_ACTION_UNAVAILABLE', 'Toolchain action authority is unavailable')
    }
    const operationId = `${input.toolId}:${input.action}`
    onProgress(
      frozenClone({
        schemaVersion: 1,
        operationId,
        toolId: input.toolId,
        action: input.action,
        phase: 'started'
      })
    )
    try {
      const result = await handler(frozenClone(input), before)
      const after = await inspect(input.toolId)
      onProgress(
        frozenClone({
          schemaVersion: 1,
          operationId,
          toolId: input.toolId,
          action: input.action,
          phase: 'completed'
        })
      )
      return frozenClone({ schemaVersion: 1, operationId, result, status: after })
    } catch (error) {
      onProgress(
        frozenClone({
          schemaVersion: 1,
          operationId,
          toolId: input.toolId,
          action: input.action,
          phase: 'failed',
          code: error?.code ?? 'AGENT_TOOLCHAIN_ACTION_FAILED'
        })
      )
      throw error
    }
  }

  async function readCcSwitch(input) {
    exactKeys(input, ['resource', 'app'], 'CC Switch read')
    const operation = CC_SWITCH_READS[input.resource]
    if (operation === undefined) fail('AGENT_TOOLCHAIN_INPUT_INVALID', 'CC Switch read is invalid')
    const needsApp = input.resource === 'providers'
    if ((needsApp && !CC_SWITCH_APPS.has(input.app)) || (!needsApp && input.app !== null)) {
      fail('AGENT_TOOLCHAIN_INPUT_INVALID', 'CC Switch read scope is invalid')
    }
    const response = await ccSwitchManager.request(operation, needsApp ? { app: input.app } : {})
    return frozenClone({
      schemaVersion: 1,
      resource: input.resource,
      generation: response.generation,
      result: response.result,
      manager: ccSwitchManager.snapshot()
    })
  }

  async function mutateCcSwitch(input) {
    exactKeys(input, ['action', 'app', 'id', 'enabled', 'confirmation'], 'CC Switch mutation')
    const operation = CC_SWITCH_MUTATIONS[input.action]
    if (operation === undefined)
      fail('AGENT_TOOLCHAIN_INPUT_INVALID', 'CC Switch mutation is invalid')
    const appScoped =
      input.action === 'provider.switch' ||
      input.action === 'provider.delete' ||
      input.action === 'mcp.toggle'
    const idRequired = input.action !== 'snapshot.create'
    const snapshotId = input.action === 'snapshot.restore'
    if (
      (appScoped ? !CC_SWITCH_APPS.has(input.app) : input.app !== null) ||
      (idRequired
        ? typeof input.id !== 'string' ||
          !(snapshotId ? SNAPSHOT_ID_PATTERN : CONFIG_ID_PATTERN).test(input.id)
        : input.id !== null) ||
      (input.action === 'mcp.toggle' ? typeof input.enabled !== 'boolean' : input.enabled !== null)
    ) {
      fail('AGENT_TOOLCHAIN_INPUT_INVALID', 'CC Switch mutation payload is invalid')
    }
    const destructiveConfirmation = {
      'provider.delete': `DELETE_PROVIDER:${input.app}:${input.id}`,
      'mcp.delete': `DELETE_MCP:${input.id}`,
      'skill.uninstall': `UNINSTALL_SKILL:${input.id}`,
      'snapshot.restore': `RESTORE_SNAPSHOT:${input.id}`
    }[input.action]
    if (
      (destructiveConfirmation === undefined && input.confirmation !== null) ||
      (destructiveConfirmation !== undefined && input.confirmation !== destructiveConfirmation)
    ) {
      fail('AGENT_TOOLCHAIN_CONFIRMATION_REQUIRED', 'CC Switch mutation confirmation is invalid')
    }
    let payload = {}
    if (input.action.startsWith('provider.')) payload = { app: input.app, id: input.id }
    else if (input.action === 'mcp.toggle')
      payload = { id: input.id, app: input.app, enabled: input.enabled }
    else if (input.action === 'mcp.delete' || input.action === 'skill.uninstall')
      payload = { id: input.id }
    else if (input.action === 'snapshot.restore') payload = { id: input.id }
    const response = await ccSwitchManager.mutate(operation, payload)
    return frozenClone({
      schemaVersion: 1,
      action: input.action,
      generation: response.generation,
      result: response.result,
      rollbackSnapshotId: response.rollbackSnapshotId ?? null,
      manager: ccSwitchManager.snapshot()
    })
  }

  return Object.freeze({ inspect, list, mutate, readCcSwitch, mutateCcSwitch })
}
