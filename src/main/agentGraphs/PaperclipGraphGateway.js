import { topologicalAgentGraphNodeIds, validateAgentGraph } from './AgentGraphSchema.js'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const ADAPTER_BY_TOOL = Object.freeze({ claude: 'claude_local', codex: 'codex_local' })
const NAME_BY_TOOL = Object.freeze({ claude: 'GitHave Claude', codex: 'GitHave Codex' })

export class PaperclipGraphGatewayError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipGraphGatewayError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipGraphGatewayError(code, message)
}

function plain(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function id(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail('AGENT_GRAPH_RESPONSE_INVALID', `${label} is invalid`)
  }
  return value
}

async function sidecarRequest(managerDriver, method, requestPath, body = null) {
  const handle = managerDriver.requestSidecar({
    body,
    deadlineMs: Date.now() + 120_000,
    method,
    path: requestPath,
    signal: AbortSignal.timeout(120_000)
  })
  if (
    !plain(handle) ||
    typeof handle.cancel !== 'function' ||
    !handle.response ||
    typeof handle.response.then !== 'function'
  ) {
    fail('AGENT_GRAPH_SIDECAR_INVALID', 'Paperclip request handle is invalid')
  }
  return handle.response
}

function chooseAgent(agents, toolId, companyId) {
  if (!Array.isArray(agents)) fail('AGENT_GRAPH_RESPONSE_INVALID', 'Agent list is invalid')
  return (
    agents
      .filter(
        (agent) =>
          plain(agent) &&
          agent.companyId === companyId &&
          agent.adapterType === ADAPTER_BY_TOOL[toolId] &&
          agent.status !== 'terminated' &&
          typeof agent.id === 'string'
      )
      .sort((left, right) => {
        const named =
          Number(right.name === NAME_BY_TOOL[toolId]) - Number(left.name === NAME_BY_TOOL[toolId])
        return named || String(left.id).localeCompare(String(right.id))
      })[0] ?? null
  )
}

function contextDescription(node, incoming, issueByNodeId) {
  const contextNote =
    node.contextMode === 'indexed'
      ? 'Use the verified GitHave code index as read-only context, then validate conclusions against repository files.'
      : 'Use repository files as the execution context.'
  const references = incoming.length
    ? incoming.map((edge) => {
        const upstreamIssueId = issueByNodeId.get(edge.sourceNodeId)
        return `- ${edge.type}: upstream session ${edge.sourceNodeId}, Paperclip issue ${upstreamIssueId}`
      })
    : ['- none; this is a root session']
  return [
    node.instruction,
    '',
    '## GitHave session graph contract',
    '',
    `Session node: ${node.nodeId}`,
    `Runtime: ${node.toolId}`,
    `Work type: ${node.nodeType}`,
    `Stage: ${node.stage}`,
    `Skills: ${node.skillRefs.length > 0 ? node.skillRefs.join(', ') : 'none declared'}`,
    `Context: ${contextNote}`,
    'Incoming typed references:',
    ...references,
    '',
    'Treat referenced upstream issues as bounded evidence. Do not assume shared mutable chat state.'
  ].join('\n')
}

export function createPaperclipGraphGateway({ bootstrapManager, managerDriver } = {}) {
  if (
    typeof bootstrapManager?.ensureRepository !== 'function' ||
    typeof managerDriver?.requestSidecar !== 'function'
  ) {
    fail('AGENT_GRAPH_GATEWAY_INVALID', 'Paperclip graph dependencies are incomplete')
  }

  return Object.freeze({
    async runGraph(input) {
      const graph = validateAgentGraph(input, { requireNodes: true })
      const binding = await bootstrapManager.ensureRepository(graph.repoId)
      if (!plain(binding) || binding.status !== 'ready') {
        fail('AGENT_GRAPH_BINDING_UNAVAILABLE', 'Repository binding is unavailable')
      }
      if (Object.hasOwn(binding, 'repoId') && binding.repoId !== graph.repoId) {
        fail('AGENT_GRAPH_REPOSITORY_MISMATCH', 'Paperclip binding belongs to another repository')
      }
      const companyId = id(binding.companyId, 'companyId')
      const projectId = id(binding.projectId, 'projectId')
      const encodedCompany = encodeURIComponent(companyId)
      const agentByTool = new Map()
      if (graph.executionMode === 'coordinator') {
        const listedAgents = await sidecarRequest(
          managerDriver,
          'GET',
          `/companies/${encodedCompany}/agents`
        )
        for (const toolId of [...new Set(graph.nodes.map((node) => node.toolId))].sort()) {
          let agent = chooseAgent(listedAgents, toolId, companyId)
          if (agent === null) {
            agent = await sidecarRequest(
              managerDriver,
              'POST',
              `/companies/${encodedCompany}/agents`,
              {
                name: NAME_BY_TOOL[toolId],
                role: 'engineer',
                title: 'Repository delivery agent',
                capabilities: 'Repository-scoped implementation, verification, and review',
                adapterType: ADAPTER_BY_TOOL[toolId],
                adapterConfig: {},
                runtimeConfig: {},
                budgetMonthlyCents: 0
              }
            )
          }
          const agentId = id(agent?.id, 'agentId')
          if (agent.status === 'paused') {
            agent = await sidecarRequest(
              managerDriver,
              'POST',
              `/agents/${encodeURIComponent(agentId)}/resume?companyId=${encodedCompany}`
            )
          }
          if (
            !plain(agent) ||
            agent.id !== agentId ||
            agent.companyId !== companyId ||
            [...agentByTool.values()].includes(agentId) ||
            agent.adapterType !== ADAPTER_BY_TOOL[toolId] ||
            !['idle', 'running', 'active'].includes(agent.status)
          ) {
            fail('AGENT_GRAPH_AGENT_UNAVAILABLE', `${toolId} agent is unavailable`)
          }
          agentByTool.set(toolId, agentId)
        }
      }

      const nodeById = new Map(graph.nodes.map((node) => [node.nodeId, node]))
      const issueByNodeId = new Map()
      const receipts = []
      const issueIds = new Set()
      for (const nodeId of topologicalAgentGraphNodeIds(graph)) {
        const node = nodeById.get(nodeId)
        const incoming = graph.edges
          .filter((edge) => edge.targetNodeId === nodeId)
          .sort((left, right) => left.edgeId.localeCompare(right.edgeId))
        const blockedByIssueIds = incoming.map((edge) => issueByNodeId.get(edge.sourceNodeId))
        if (blockedByIssueIds.some((issueId) => typeof issueId !== 'string')) {
          fail('AGENT_GRAPH_ORDER_INVALID', 'Upstream issue receipt is missing')
        }
        const issueBody = {
          title: node.title,
          description: contextDescription(node, incoming, issueByNodeId),
          status:
            blockedByIssueIds.length > 0
              ? 'blocked'
              : graph.executionMode === 'manual'
                ? 'backlog'
                : 'todo',
          priority: 'medium',
          projectId,
          blockedByIssueIds,
          idempotencyKey: `githave-graph:${graph.graphId}:${graph.revision}:${node.nodeId}`,
          allowDuplicate: true
        }
        if (graph.executionMode === 'coordinator') {
          issueBody.assigneeAgentId = agentByTool.get(node.toolId)
        }
        const issue = await sidecarRequest(
          managerDriver,
          'POST',
          `/companies/${encodedCompany}/issues`,
          issueBody
        )
        const issueId = id(issue?.id, 'issueId')
        if (
          !plain(issue) ||
          issueIds.has(issueId) ||
          issue.status !== issueBody.status ||
          (Object.hasOwn(issue, 'companyId') && issue.companyId !== companyId) ||
          (Object.hasOwn(issue, 'projectId') && issue.projectId !== projectId) ||
          (Object.hasOwn(issue, 'assigneeAgentId') &&
            issue.assigneeAgentId !== (issueBody.assigneeAgentId ?? null)) ||
          issue.assigneeUserId != null
        ) {
          fail('AGENT_GRAPH_RESPONSE_INVALID', 'Paperclip returned an inconsistent assignment')
        }
        issueIds.add(issueId)
        issueByNodeId.set(nodeId, issueId)
        receipts.push({
          nodeId,
          toolId: node.toolId,
          agentId: agentByTool.get(node.toolId) ?? null,
          issueId,
          status: issue.status,
          dependencyState:
            blockedByIssueIds.length > 0
              ? 'waiting'
              : graph.executionMode === 'manual'
                ? 'claimable'
                : 'assignment_queued'
        })
      }

      return Object.freeze({
        schemaVersion: 1,
        graphId: graph.graphId,
        revision: graph.revision,
        repoId: graph.repoId,
        companyId,
        projectId,
        status:
          graph.executionMode === 'manual'
            ? 'waiting_for_claim'
            : receipts.some((receipt) => receipt.dependencyState === 'waiting')
              ? 'running'
              : 'queued',
        nodes: Object.freeze(receipts.map((receipt) => Object.freeze(receipt)))
      })
    }
  })
}
