const ADAPTER_TO_TOOL = Object.freeze({
  claude_local: 'claude',
  codex_local: 'codex'
})

export function hasGovernedAdapter(toolId, adapterId) {
  return (
    typeof adapterId === 'string' &&
    Object.hasOwn(ADAPTER_TO_TOOL, adapterId) &&
    ADAPTER_TO_TOOL[adapterId] === toolId
  )
}

export class AgentAssignmentReadinessError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentAssignmentReadinessError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentAssignmentReadinessError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export function projectReadyAssignableAgents(agents, toolchainSnapshot) {
  if (
    !Array.isArray(agents) ||
    agents.length > 10000 ||
    !isPlainObject(toolchainSnapshot) ||
    !Array.isArray(toolchainSnapshot.tools)
  ) {
    fail('AGENT_ASSIGNMENT_READINESS_INVALID', 'Agent readiness inputs are invalid')
  }
  const readyByTool = new Map()
  for (const tool of toolchainSnapshot.tools) {
    if (
      !isPlainObject(tool) ||
      typeof tool.toolId !== 'string' ||
      typeof tool.ready !== 'boolean'
    ) {
      fail('AGENT_ASSIGNMENT_READINESS_INVALID', 'Toolchain readiness record is invalid')
    }
    readyByTool.set(tool.toolId, tool.ready)
  }
  const projected = []
  for (const agent of agents) {
    if (
      !isPlainObject(agent) ||
      typeof agent.id !== 'string' ||
      agent.id.length < 1 ||
      agent.id.length > 256 ||
      typeof agent.adapterType !== 'string' ||
      agent.adapterType.length < 1 ||
      agent.adapterType.length > 128 ||
      typeof agent.status !== 'string'
    ) {
      fail('AGENT_ASSIGNMENT_READINESS_INVALID', 'Paperclip agent record is invalid')
    }
    const toolId = ADAPTER_TO_TOOL[agent.adapterType]
    if (toolId !== undefined && readyByTool.get(toolId) === true && agent.status !== 'terminated') {
      projected.push(agent)
    }
  }
  return Object.freeze(projected)
}

export function createAgentAssignmentReadinessRequest(requestUpstream, snapshotProvider) {
  if (typeof requestUpstream !== 'function' || typeof snapshotProvider !== 'function') {
    fail('AGENT_ASSIGNMENT_READINESS_INVALID', 'Agent readiness request dependencies are invalid')
  }
  return function readinessRequest(descriptor) {
    const handle = requestUpstream(descriptor)
    if (
      !isPlainObject(handle) ||
      typeof handle.cancel !== 'function' ||
      handle.response === null ||
      typeof handle.response?.then !== 'function'
    ) {
      fail('AGENT_ASSIGNMENT_READINESS_INVALID', 'Agent readiness request handle is invalid')
    }
    if (descriptor?.operationId !== 'paperclip.embedded.agents.list.v2') return handle
    return Object.freeze({
      cancel: handle.cancel.bind(handle),
      response: Promise.all([handle.response, snapshotProvider()]).then(([agents, snapshot]) =>
        projectReadyAssignableAgents(agents, snapshot)
      )
    })
  }
}
