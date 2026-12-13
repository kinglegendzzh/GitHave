const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const ADAPTER_BY_TOOL = Object.freeze({
  claude: 'claude_local',
  codex: 'codex_local'
})
const NAME_BY_TOOL = Object.freeze({
  claude: 'GitHave Claude',
  codex: 'GitHave Codex'
})

export class PaperclipWorkflowGatewayError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipWorkflowGatewayError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipWorkflowGatewayError(code, message)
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

function id(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail('AGENT_WORKFLOW_RESPONSE_INVALID', `${label} is invalid`)
  }
  return value
}

async function sidecarRequest(managerDriver, method, requestPath, body = null) {
  const handle = managerDriver.requestSidecar({
    body,
    deadlineMs: Date.now() + 120_000,
    method,
    path: requestPath,
    signal: null
  })
  if (
    !plain(handle) ||
    typeof handle.cancel !== 'function' ||
    !handle.response ||
    typeof handle.response.then !== 'function'
  ) {
    fail('AGENT_WORKFLOW_SIDECAR_INVALID', 'Paperclip request handle is invalid')
  }
  return handle.response
}

function chooseAgent(agents, toolId, companyId) {
  const adapterType = ADAPTER_BY_TOOL[toolId]
  if (!Array.isArray(agents)) {
    fail('AGENT_WORKFLOW_RESPONSE_INVALID', 'Paperclip agent list is invalid')
  }
  const candidates = agents
    .filter(
      (agent) =>
        plain(agent) &&
        agent.companyId === companyId &&
        agent.adapterType === adapterType &&
        agent.status !== 'terminated' &&
        typeof agent.id === 'string'
    )
    .sort((left, right) => {
      const named =
        Number(right.name === NAME_BY_TOOL[toolId]) - Number(left.name === NAME_BY_TOOL[toolId])
      return named || String(left.id).localeCompare(String(right.id))
    })
  return candidates[0] ?? null
}

export function createPaperclipWorkflowGateway({ bootstrapManager, managerDriver } = {}) {
  if (
    typeof bootstrapManager?.ensureRepository !== 'function' ||
    typeof managerDriver?.requestSidecar !== 'function'
  ) {
    fail('AGENT_WORKFLOW_GATEWAY_INVALID', 'Paperclip workflow dependencies are incomplete')
  }

  return Object.freeze({
    async createAndRun(input) {
      exactKeys(
        input,
        ['repoId', 'toolId', 'title', 'description', 'contextMode'],
        'Paperclip workflow input'
      )
      const adapterType = ADAPTER_BY_TOOL[input.toolId]
      if (adapterType === undefined || !ID_PATTERN.test(input.repoId)) {
        fail('AGENT_WORKFLOW_RUNTIME_UNSUPPORTED', 'Runtime is not assignable through Paperclip')
      }
      const binding = await bootstrapManager.ensureRepository(input.repoId)
      if (!plain(binding) || binding.status !== 'ready') {
        fail('AGENT_WORKFLOW_BINDING_UNAVAILABLE', 'Repository binding is unavailable')
      }
      const companyId = id(binding.companyId, 'companyId')
      const projectId = id(binding.projectId, 'projectId')
      const encodedCompany = encodeURIComponent(companyId)
      let agent = chooseAgent(
        await sidecarRequest(managerDriver, 'GET', `/companies/${encodedCompany}/agents`),
        input.toolId,
        companyId
      )
      if (agent === null) {
        agent = await sidecarRequest(managerDriver, 'POST', `/companies/${encodedCompany}/agents`, {
          name: NAME_BY_TOOL[input.toolId],
          role: 'engineer',
          title: 'Repository delivery agent',
          capabilities: 'Repository-scoped implementation, verification, and review',
          adapterType,
          adapterConfig: {},
          runtimeConfig: {},
          budgetMonthlyCents: 0
        })
      }
      const agentId = id(agent?.id, 'agentId')
      if (agent.status === 'paused') {
        agent = await sidecarRequest(
          managerDriver,
          'POST',
          `/agents/${encodeURIComponent(agentId)}/resume?companyId=${encodedCompany}`
        )
      }
      if (!plain(agent) || agent.status === 'terminated') {
        fail('AGENT_WORKFLOW_AGENT_UNAVAILABLE', 'Paperclip agent is unavailable')
      }
      const contextNote =
        input.contextMode === 'indexed'
          ? 'Use the verified GitHave code index as read-only context; validate conclusions against the repository before changing code.'
          : 'Use repository files as the execution context.'
      const issue = await sidecarRequest(
        managerDriver,
        'POST',
        `/companies/${encodedCompany}/issues`,
        {
          title: input.title,
          description: `${input.description}\n\nGitHave execution context: ${contextNote}`,
          status: 'todo',
          priority: 'medium',
          projectId,
          assigneeAgentId: agentId
        }
      )
      const issueId = id(issue?.id, 'issueId')
      // Paperclip queues an assignment wakeup when an assigned non-backlog issue is
      // created. A second manual wakeup here would create duplicate runs and logs.
      return Object.freeze({
        schemaVersion: 1,
        repoId: input.repoId,
        companyId,
        projectId,
        agentId,
        issueId,
        status: typeof issue.status === 'string' ? issue.status : 'todo',
        wakeupStatus: 'assignment_queued'
      })
    }
  })
}
