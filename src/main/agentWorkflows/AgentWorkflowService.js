const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const ASSIGNABLE_TOOLS = new Set(['claude', 'codex'])
const CONTEXT_MODES = new Set(['indexed', 'repository'])

export class AgentWorkflowServiceError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentWorkflowServiceError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentWorkflowServiceError(code, message)
}

function plain(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected, label) {
  if (!plain(value)) fail('AGENT_WORKFLOW_INPUT_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('AGENT_WORKFLOW_INPUT_INVALID', `${label} has unknown or missing fields`)
  }
}

function boundedText(value, minimum, maximum) {
  return typeof value === 'string' && value.trim().length >= minimum && value.length <= maximum
}

function freeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) freeze(child)
  return Object.freeze(value)
}

function runtimeProjection(tool) {
  if (!plain(tool) || typeof tool.toolId !== 'string' || typeof tool.ready !== 'boolean') {
    fail('AGENT_WORKFLOW_STATUS_INVALID', 'Toolchain status is invalid')
  }
  return {
    toolId: tool.toolId,
    displayNameKey: tool.displayNameKey,
    category: tool.category,
    ready: tool.ready,
    assignable: ASSIGNABLE_TOOLS.has(tool.toolId),
    reasonCode: tool.reasonCode,
    capabilities: Array.isArray(tool.capabilities) ? [...tool.capabilities] : [],
    runtimeStatus: tool.dimensions?.runtimeStatus ?? 'unknown',
    authStatus: tool.dimensions?.authStatus ?? 'unknown',
    healthStatus: tool.dimensions?.healthStatus ?? 'unknown',
    source: tool.source,
    version: tool.metadata?.version ?? null
  }
}

export function createAgentWorkflowService({
  repositoryLookup,
  indexInspector,
  toolchainController,
  paperclipGateway
} = {}) {
  if (
    typeof repositoryLookup?.listAvailableRepoIds !== 'function' ||
    typeof repositoryLookup?.getById !== 'function' ||
    typeof indexInspector !== 'function' ||
    typeof toolchainController?.list !== 'function' ||
    typeof paperclipGateway?.createAndRun !== 'function'
  ) {
    fail('AGENT_WORKFLOW_SERVICE_INVALID', 'Agent workflow dependencies are incomplete')
  }

  async function snapshot() {
    const [repoIds, toolchainSnapshot] = await Promise.all([
      repositoryLookup.listAvailableRepoIds(),
      toolchainController.list()
    ])
    const repositories = []
    for (const repoId of repoIds) {
      const repository = await repositoryLookup.getById(repoId)
      repositories.push({
        repoId: repository.repoId,
        displayName: repository.displayName,
        index: indexInspector(repository.root)
      })
    }
    const runtimes = toolchainSnapshot.tools
      .filter((tool) => ['agent_cli', 'agent_harness'].includes(tool.category))
      .map(runtimeProjection)
    return freeze({
      schemaVersion: 1,
      repositories,
      runtimes,
      nextAction:
        runtimes.some((runtime) => runtime.ready && runtime.assignable)
          ? 'create_task'
          : 'prepare_runtime'
    })
  }

  async function createTask(input) {
    exactKeys(input, ['repoId', 'toolId', 'title', 'description', 'contextMode'], 'Task input')
    if (
      !ID_PATTERN.test(input.repoId) ||
      !ASSIGNABLE_TOOLS.has(input.toolId) ||
      !boundedText(input.title, 1, 512) ||
      !boundedText(input.description, 1, 16_384) ||
      !CONTEXT_MODES.has(input.contextMode)
    ) {
      fail('AGENT_WORKFLOW_INPUT_INVALID', 'Task input is invalid')
    }
    const [repository, toolchainSnapshot] = await Promise.all([
      repositoryLookup.getById(input.repoId),
      toolchainController.list()
    ])
    const runtime = toolchainSnapshot.tools.find((tool) => tool.toolId === input.toolId)
    if (!runtime || runtime.ready !== true) {
      fail('AGENT_WORKFLOW_RUNTIME_NOT_READY', 'Selected runtime is not ready')
    }
    const index = indexInspector(repository.root)
    if (input.contextMode === 'indexed' && index.status !== 'ready') {
      fail('AGENT_WORKFLOW_INDEX_NOT_READY', 'Repository index is not ready')
    }
    return freeze(
      await paperclipGateway.createAndRun({
        repoId: input.repoId,
        toolId: input.toolId,
        title: input.title.trim(),
        description: input.description.trim(),
        contextMode: input.contextMode
      })
    )
  }

  return Object.freeze({ snapshot, createTask })
}
