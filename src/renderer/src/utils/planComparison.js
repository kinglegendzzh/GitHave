import { reviewAgentPlan } from './agentPlanReview.js'

function values(kind, item) {
  if (kind === 'policy' || !item) return item
  if (kind === 'edge') return [item.sourceNodeId, item.targetNodeId, item.type]
  return [
    item.title,
    item.instruction,
    item.nodeType,
    item.stage,
    item.toolId,
    item.contextMode,
    item.skillRefs,
    item.position.x,
    item.position.y
  ]
}

function changesFor(kind, base, draft, latest) {
  const entries = new Map()
  for (const [side, graph] of Object.entries({ base, draft, latest })) {
    const items = kind === 'policy' ? [graph.executionMode] : graph[kind + 's']
    for (const item of items) {
      const id = kind === 'policy' ? 'mode' : item[kind + 'Id']
      if (!entries.has(id)) entries.set(id, { kind, key: kind + ':' + id })
      entries.get(id)[side] = item
    }
  }
  const changes = []
  for (const row of entries.values()) {
    const local = JSON.stringify(values(kind, row.draft))
    const saved = JSON.stringify(values(kind, row.latest))
    if (local === saved) continue
    const prior = JSON.stringify(values(kind, row.base))
    const suggested = prior === saved ? 'draft' : prior === local ? 'latest' : ''
    changes.push({ ...row, suggested })
  }
  return changes
}

export function comparePlans(base, draft, latest) {
  if (
    !base ||
    !draft ||
    !latest ||
    base.graphId !== draft.graphId ||
    base.graphId !== latest.graphId ||
    base.repoId !== draft.repoId ||
    base.repoId !== latest.repoId ||
    base.revision !== draft.revision ||
    !Number.isSafeInteger(latest.revision) ||
    latest.revision <= base.revision
  )
    return null
  const changes = ['policy', 'node', 'edge'].flatMap((kind) =>
    changesFor(kind, base, draft, latest)
  )
  changes.sort((a, b) => Number(Boolean(a.suggested)) - Number(Boolean(b.suggested)))
  return { draft, latest, changes }
}

function validateConnections(nodes, edges) {
  if (nodes.length > 256 || edges.length > 1024) return 'limit'
  const pairs = new Set()
  for (const edge of edges) {
    const pair = edge.sourceNodeId + '\u0000' + edge.targetNodeId
    if (pairs.has(pair)) return 'duplicate'
    pairs.add(pair)
  }
  // Runtime and index checks belong to review, so a draft can still be recovered offline.
  const { blocker } = reviewAgentPlan({
    nodes: nodes.map((node) => ({ id: node.nodeId, data: node })),
    edges: edges.map((edge) => ({
      source: edge.sourceNodeId,
      target: edge.targetNodeId,
      data: edge
    })),
    runtimes: [],
    executionMode: 'manual',
    indexStatus: 'ready'
  })
  return blocker
}

export function combinePlans(comparison, choices) {
  const { draft, latest, changes } = comparison
  const unresolved = changes.filter(
    (row) => !['draft', 'latest'].includes(choices[row.key] ?? row.suggested)
  )
  if (unresolved.length) return { blocker: 'unresolved', count: unresolved.length }
  const nodes = new Map(latest.nodes.map((node) => [node.nodeId, node]))
  const edges = new Map(latest.edges.map((edge) => [edge.edgeId, edge]))
  let executionMode = latest.executionMode
  let changed = false
  for (const row of changes) {
    if ((choices[row.key] ?? row.suggested) !== 'draft') continue
    changed = true
    if (row.kind === 'policy') executionMode = draft.executionMode
    else {
      const collection = row.kind === 'node' ? nodes : edges
      const id = (row.draft ?? row.latest)[row.kind + 'Id']
      if (row.draft) collection.set(id, row.draft)
      else collection.delete(id)
    }
  }
  const result = {
    ...latest,
    executionMode,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    viewport: changed ? draft.viewport : latest.viewport
  }
  const blocker = validateConnections(result.nodes, result.edges)
  return blocker ? { blocker } : { blocker: '', changed, graph: result }
}
