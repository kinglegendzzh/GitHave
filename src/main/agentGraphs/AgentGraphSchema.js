const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

export const AGENT_GRAPH_SCHEMA_VERSION = 2
export const AGENT_GRAPH_MAX_NODES = 256
export const AGENT_GRAPH_MAX_EDGES = 1024
export const AGENT_GRAPH_TOOL_IDS = Object.freeze(['claude', 'codex'])
export const AGENT_GRAPH_CONTEXT_MODES = Object.freeze(['indexed', 'repository'])
export const AGENT_GRAPH_EDGE_TYPES = Object.freeze(['task', 'artifact', 'evidence'])
export const AGENT_GRAPH_EXECUTION_MODES = Object.freeze(['manual', 'coordinator'])
export const AGENT_GRAPH_NODE_TYPES = Object.freeze([
  'implementation',
  'review',
  'decision',
  'research'
])
export const AGENT_GRAPH_MAX_SKILL_REFS = 16

const TOOL_IDS = new Set(AGENT_GRAPH_TOOL_IDS)
const CONTEXT_MODES = new Set(AGENT_GRAPH_CONTEXT_MODES)
const EDGE_TYPES = new Set(AGENT_GRAPH_EDGE_TYPES)
const EXECUTION_MODES = new Set(AGENT_GRAPH_EXECUTION_MODES)
const NODE_TYPES = new Set(AGENT_GRAPH_NODE_TYPES)

export class AgentGraphValidationError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentGraphValidationError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentGraphValidationError(code, message)
}

function plain(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected, label) {
  if (!plain(value)) fail('AGENT_GRAPH_INPUT_INVALID', `${label} must be an object`)
  const actual = Reflect.ownKeys(value)
  if (
    actual.some((key) => typeof key !== 'string') ||
    actual.length !== expected.length ||
    expected.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    fail('AGENT_GRAPH_INPUT_INVALID', `${label} has unknown or missing fields`)
  }
}

function boundedId(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail('AGENT_GRAPH_INPUT_INVALID', `${label} is invalid`)
  }
  return value
}

function boundedText(value, minimum, maximum, label) {
  if (typeof value !== 'string' || value.trim().length < minimum || value.length > maximum) {
    fail('AGENT_GRAPH_INPUT_INVALID', `${label} is invalid`)
  }
  return value.trim()
}

function boundedSkillRef(value, label) {
  const result = boundedText(value, 1, 256, label)
  if (/\p{Cc}/u.test(result)) fail('AGENT_GRAPH_INPUT_INVALID', `${label} is invalid`)
  return result
}

function migrateVersionOneGraph(input) {
  exactKeys(
    input,
    ['schemaVersion', 'graphId', 'repoId', 'revision', 'nodes', 'edges', 'viewport'],
    'Agent graph v1'
  )
  if (!Array.isArray(input.nodes))
    fail('AGENT_GRAPH_NODE_LIMIT', 'Agent graph node count is invalid')
  return {
    ...input,
    schemaVersion: AGENT_GRAPH_SCHEMA_VERSION,
    executionMode: 'coordinator',
    nodes: input.nodes.map((node, index) => {
      exactKeys(
        node,
        ['nodeId', 'kind', 'toolId', 'title', 'instruction', 'contextMode', 'position'],
        `nodes[${index}]`
      )
      return {
        ...node,
        nodeType: 'implementation',
        stage: 'delivery',
        skillRefs: []
      }
    })
  }
}

export function migrateAgentGraph(input) {
  if (!plain(input)) fail('AGENT_GRAPH_INPUT_INVALID', 'Agent graph must be an object')
  if (input.schemaVersion === 1) return migrateVersionOneGraph(input)
  if (input.schemaVersion === AGENT_GRAPH_SCHEMA_VERSION) return input
  fail('AGENT_GRAPH_VERSION_UNSUPPORTED', 'Agent graph schema version is unsupported')
}

function finiteCoordinate(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 10_000_000) {
    fail('AGENT_GRAPH_INPUT_INVALID', `${label} is invalid`)
  }
  return value
}

function cloneAndFreeze(value) {
  const clone = structuredClone(value)
  const visit = (entry) => {
    if (entry === null || typeof entry !== 'object' || Object.isFrozen(entry)) return entry
    for (const child of Object.values(entry)) visit(child)
    return Object.freeze(entry)
  }
  return visit(clone)
}

export function topologicalAgentGraphNodeIds(graph) {
  const indegree = new Map(graph.nodes.map((node) => [node.nodeId, 0]))
  const outgoing = new Map(graph.nodes.map((node) => [node.nodeId, []]))
  for (const edge of graph.edges) {
    indegree.set(edge.targetNodeId, indegree.get(edge.targetNodeId) + 1)
    outgoing.get(edge.sourceNodeId).push(edge.targetNodeId)
  }
  const queue = graph.nodes
    .map((node) => node.nodeId)
    .filter((nodeId) => indegree.get(nodeId) === 0)
    .sort()
  const ordered = []
  while (queue.length > 0) {
    const nodeId = queue.shift()
    ordered.push(nodeId)
    for (const targetNodeId of outgoing.get(nodeId).sort()) {
      const next = indegree.get(targetNodeId) - 1
      indegree.set(targetNodeId, next)
      if (next === 0) {
        queue.push(targetNodeId)
        queue.sort()
      }
    }
  }
  if (ordered.length !== graph.nodes.length) {
    fail('AGENT_GRAPH_CYCLE', 'Agent graph must be acyclic')
  }
  return Object.freeze(ordered)
}

export function validateAgentGraph(input, { requireNodes = false } = {}) {
  input = migrateAgentGraph(input)
  exactKeys(
    input,
    [
      'schemaVersion',
      'graphId',
      'repoId',
      'revision',
      'executionMode',
      'nodes',
      'edges',
      'viewport'
    ],
    'Agent graph'
  )
  if (input.schemaVersion !== AGENT_GRAPH_SCHEMA_VERSION) {
    fail('AGENT_GRAPH_VERSION_UNSUPPORTED', 'Agent graph schema version is unsupported')
  }
  boundedId(input.graphId, 'graphId')
  boundedId(input.repoId, 'repoId')
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) {
    fail('AGENT_GRAPH_INPUT_INVALID', 'revision is invalid')
  }
  if (!EXECUTION_MODES.has(input.executionMode)) {
    fail('AGENT_GRAPH_INPUT_INVALID', 'executionMode is invalid')
  }
  if (
    !Array.isArray(input.nodes) ||
    input.nodes.length > AGENT_GRAPH_MAX_NODES ||
    (requireNodes && input.nodes.length === 0)
  ) {
    fail('AGENT_GRAPH_NODE_LIMIT', 'Agent graph node count is invalid')
  }
  if (!Array.isArray(input.edges) || input.edges.length > AGENT_GRAPH_MAX_EDGES) {
    fail('AGENT_GRAPH_EDGE_LIMIT', 'Agent graph edge count is invalid')
  }

  const nodeIds = new Set()
  const nodes = input.nodes.map((node, index) => {
    exactKeys(
      node,
      [
        'nodeId',
        'kind',
        'toolId',
        'title',
        'instruction',
        'contextMode',
        'nodeType',
        'stage',
        'skillRefs',
        'position'
      ],
      `nodes[${index}]`
    )
    const nodeId = boundedId(node.nodeId, `nodes[${index}].nodeId`)
    if (nodeIds.has(nodeId)) fail('AGENT_GRAPH_DUPLICATE_NODE', `Duplicate node ${nodeId}`)
    nodeIds.add(nodeId)
    if (node.kind !== 'session' || !TOOL_IDS.has(node.toolId)) {
      fail('AGENT_GRAPH_INPUT_INVALID', `nodes[${index}] runtime is invalid`)
    }
    if (!CONTEXT_MODES.has(node.contextMode)) {
      fail('AGENT_GRAPH_INPUT_INVALID', `nodes[${index}] context mode is invalid`)
    }
    if (!NODE_TYPES.has(node.nodeType)) {
      fail('AGENT_GRAPH_INPUT_INVALID', `nodes[${index}] node type is invalid`)
    }
    if (!Array.isArray(node.skillRefs) || node.skillRefs.length > AGENT_GRAPH_MAX_SKILL_REFS) {
      fail('AGENT_GRAPH_INPUT_INVALID', `nodes[${index}] skill refs are invalid`)
    }
    const skillRefs = node.skillRefs.map((skillRef, skillIndex) =>
      boundedSkillRef(skillRef, `nodes[${index}].skillRefs[${skillIndex}]`)
    )
    if (new Set(skillRefs).size !== skillRefs.length) {
      fail('AGENT_GRAPH_INPUT_INVALID', `nodes[${index}] skill refs contain duplicates`)
    }
    exactKeys(node.position, ['x', 'y'], `nodes[${index}].position`)
    return {
      nodeId,
      kind: 'session',
      toolId: node.toolId,
      title: boundedText(node.title, 1, 512, `nodes[${index}].title`),
      instruction: boundedText(node.instruction, 1, 16_384, `nodes[${index}].instruction`),
      contextMode: node.contextMode,
      nodeType: node.nodeType,
      stage: boundedText(node.stage, 1, 128, `nodes[${index}].stage`),
      skillRefs,
      position: {
        x: finiteCoordinate(node.position.x, `nodes[${index}].position.x`),
        y: finiteCoordinate(node.position.y, `nodes[${index}].position.y`)
      }
    }
  })

  const edgeIds = new Set()
  const edgePairs = new Set()
  const edges = input.edges.map((edge, index) => {
    exactKeys(edge, ['edgeId', 'sourceNodeId', 'targetNodeId', 'type'], `edges[${index}]`)
    const edgeId = boundedId(edge.edgeId, `edges[${index}].edgeId`)
    const sourceNodeId = boundedId(edge.sourceNodeId, `edges[${index}].sourceNodeId`)
    const targetNodeId = boundedId(edge.targetNodeId, `edges[${index}].targetNodeId`)
    if (edgeIds.has(edgeId)) fail('AGENT_GRAPH_DUPLICATE_EDGE', `Duplicate edge ${edgeId}`)
    edgeIds.add(edgeId)
    if (!nodeIds.has(sourceNodeId) || !nodeIds.has(targetNodeId)) {
      fail('AGENT_GRAPH_EDGE_ORPHAN', `edges[${index}] references a missing node`)
    }
    if (sourceNodeId === targetNodeId) {
      fail('AGENT_GRAPH_SELF_LOOP', `edges[${index}] cannot target its source`)
    }
    if (!EDGE_TYPES.has(edge.type)) {
      fail('AGENT_GRAPH_INPUT_INVALID', `edges[${index}] type is invalid`)
    }
    const pair = `${sourceNodeId}\u0000${targetNodeId}`
    if (edgePairs.has(pair)) {
      fail('AGENT_GRAPH_DUPLICATE_EDGE', `Only one typed edge is allowed per node pair`)
    }
    edgePairs.add(pair)
    return { edgeId, sourceNodeId, targetNodeId, type: edge.type }
  })

  exactKeys(input.viewport, ['x', 'y', 'zoom'], 'viewport')
  const viewport = {
    x: finiteCoordinate(input.viewport.x, 'viewport.x'),
    y: finiteCoordinate(input.viewport.y, 'viewport.y'),
    zoom: finiteCoordinate(input.viewport.zoom, 'viewport.zoom')
  }
  if (viewport.zoom < 0.1 || viewport.zoom > 4) {
    fail('AGENT_GRAPH_INPUT_INVALID', 'viewport.zoom is invalid')
  }

  const graph = {
    schemaVersion: AGENT_GRAPH_SCHEMA_VERSION,
    graphId: input.graphId,
    repoId: input.repoId,
    revision: input.revision,
    executionMode: input.executionMode,
    nodes,
    edges,
    viewport
  }
  topologicalAgentGraphNodeIds(graph)
  return cloneAndFreeze(graph)
}

export function createEmptyAgentGraph({ graphId, repoId } = {}) {
  return validateAgentGraph({
    schemaVersion: AGENT_GRAPH_SCHEMA_VERSION,
    graphId,
    repoId,
    revision: 0,
    executionMode: 'coordinator',
    nodes: [],
    edges: [],
    viewport: { x: 40, y: 40, zoom: 0.9 }
  })
}
