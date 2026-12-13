export function parsePlanGoal(value) {
  const instruction = value.trim()
  if (!instruction || value.length > 16384) return null
  const goal = instruction.match(/^(?:目标|Goal)[ \t]*[:：][ \t]*(.+)$/imu)?.[1].trim()
  const lines = instruction.split(/\r?\n/u)
  const first = lines.find(
    (line) => !/^(?:来源|Source|模块|Module|约束|Constraints)\s*[:：]/iu.test(line)
  )
  return { title: (goal || first || '').trim().slice(0, 512), instruction }
}

export function reviewAgentPlan({ nodes, edges, executionMode, runtimes, indexStatus }) {
  const rows = new Map(nodes.map(({ id, data }) => [id, { id, data, inputs: [], depth: 0 }]))
  for (const { source, target, data } of edges) {
    const upstream = rows.get(source)
    const row = rows.get(target)
    if (!upstream || !row) return { rows: [...rows.values()], blocker: 'invalid' }
    row.inputs.push({ id: source, title: upstream.data.title, type: data.type })
  }

  // Only project dependency levels for review. Main validates and schedules the saved graph.
  const visiting = new Set()
  function visit(row) {
    if (row.depth) return true
    if (visiting.has(row.id)) return false
    visiting.add(row.id)
    let depth = 1
    for (const input of row.inputs) {
      const upstream = rows.get(input.id)
      if (!visit(upstream)) return false
      depth = Math.max(depth, upstream.depth + 1)
    }
    visiting.delete(row.id)
    row.depth = depth
    return true
  }

  const ordered = [...rows.values()]
  if (!ordered.every(visit)) return { rows: ordered, blocker: 'cycle' }
  ordered.sort((a, b) => a.depth - b.depth)
  const ready = new Set(runtimes.filter((item) => item.ready === true).map((item) => item.toolId))
  let blocker = ''
  if (indexStatus !== 'ready' && ordered.some(({ data }) => data.contextMode === 'indexed')) {
    blocker = 'index'
  } else if (
    executionMode === 'coordinator' &&
    ordered.some(({ data }) => !ready.has(data.toolId))
  ) {
    blocker = 'runtime'
  }
  return { rows: ordered, blocker }
}

function receiptId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value)
}

export function matchesGraphReceipt(graph, receipt) {
  if (
    receipt?.schemaVersion !== 1 ||
    receipt.graphId !== graph.graphId ||
    receipt.repoId !== graph.repoId ||
    receipt.revision !== graph.revision ||
    !receiptId(receipt.companyId) ||
    !receiptId(receipt.projectId) ||
    !Array.isArray(receipt.nodes) ||
    !graph.nodes.length ||
    receipt.nodes.length !== graph.nodes.length
  )
    return false
  const manual = graph.executionMode === 'manual'
  const waiting = new Set(graph.edges.map((edge) => edge.targetNodeId))
  const status = manual ? 'waiting_for_claim' : waiting.size ? 'running' : 'queued'
  if (receipt.status !== status) return false
  const tools = new Map(graph.nodes.map((node) => [node.nodeId, node.toolId]))
  const issues = new Set()
  const agentByTool = new Map()
  for (const item of receipt.nodes) {
    const blocked = waiting.has(item?.nodeId)
    if (
      !tools.has(item?.nodeId) ||
      item.toolId !== tools.get(item.nodeId) ||
      !receiptId(item.issueId) ||
      issues.has(item.issueId) ||
      (manual ? item.agentId !== null : !receiptId(item.agentId)) ||
      item.status !== (blocked ? 'blocked' : manual ? 'backlog' : 'todo') ||
      item.dependencyState !== (blocked ? 'waiting' : manual ? 'claimable' : 'assignment_queued')
    )
      return false
    if (!manual) {
      if (agentByTool.has(item.toolId)) {
        if (agentByTool.get(item.toolId) !== item.agentId) return false
      } else {
        if ([...agentByTool.values()].includes(item.agentId)) return false
        agentByTool.set(item.toolId, item.agentId)
      }
    }
    tools.delete(item.nodeId)
    issues.add(item.issueId)
  }
  return true
}
