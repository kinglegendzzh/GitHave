import crypto from 'node:crypto'
import path from 'node:path'

import { compileTaskGraph, manifestSchema } from '@planweave-ai/runtime'

import { validateAgentGraph } from './AgentGraphSchema.js'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
const TOOL_BY_EXECUTOR = Object.freeze({
  codex: 'codex',
  'codex-auto': 'codex',
  'codex-acp': 'codex',
  'codex-exec': 'codex',
  'claude-code': 'claude',
  'claude-code-auto': 'claude',
  'claude-code-acp': 'claude',
  'claude-code-exec': 'claude'
})
const EXECUTOR_BY_TOOL = Object.freeze({ codex: 'codex', claude: 'claude-code' })
const MAX_FILES = 512
const MAX_TICKETS = 256
const MAX_TOTAL_TEXT_BYTES = 4 * 1024 * 1024

export class PlanPackageAdapterError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PlanPackageAdapterError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PlanPackageAdapterError(code, message)
}

function plain(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, expected, label) {
  if (!plain(value)) fail('AGENT_GRAPH_IMPORT_INVALID', `${label} must be an object`)
  const actual = Reflect.ownKeys(value)
  if (
    actual.some((key) => typeof key !== 'string') ||
    actual.length !== expected.length ||
    expected.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    fail('AGENT_GRAPH_IMPORT_INVALID', `${label} has unknown or missing fields`)
  }
}

function boundedId(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail('AGENT_GRAPH_IMPORT_INVALID', `${label} is invalid`)
  }
  return value
}

function safeRelativePath(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 512 ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    value.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    fail('AGENT_GRAPH_IMPORT_PATH_INVALID', `${label} is unsafe`)
  }
  return value
}

function closedFiles(value) {
  if (!plain(value)) fail('AGENT_GRAPH_IMPORT_INVALID', 'files must be an object')
  const entries = Object.entries(value)
  if (entries.length > MAX_FILES) fail('AGENT_GRAPH_IMPORT_LIMIT', 'Too many package files')
  let total = 0
  const files = new Map()
  for (const [filePath, content] of entries) {
    const safePath = safeRelativePath(filePath, 'Package file path')
    if (typeof content !== 'string') fail('AGENT_GRAPH_IMPORT_INVALID', 'Package file is invalid')
    total += Buffer.byteLength(content, 'utf8')
    if (total > MAX_TOTAL_TEXT_BYTES)
      fail('AGENT_GRAPH_IMPORT_LIMIT', 'Package files are too large')
    files.set(safePath, content)
  }
  return files
}

function deterministicId(prefix, ...parts) {
  return `${prefix}-${crypto.createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 24)}`
}

function resolvedToolId(manifest, task, block) {
  const executorName = block.executor ?? task.executor ?? manifest.execution.defaultExecutor
  if (typeof executorName !== 'string' || executorName.length === 0) {
    fail('AGENT_GRAPH_EXECUTOR_UNSUPPORTED', `No executor is configured for ${task.id}#${block.id}`)
  }
  const profile = manifest.executors?.[executorName]
  const adapter = plain(profile) ? profile.adapter : executorName
  const agent = plain(profile) && profile.adapter === 'agent' ? profile.agent : null
  const toolId = TOOL_BY_EXECUTOR[agent ?? adapter] ?? TOOL_BY_EXECUTOR[executorName]
  if (!toolId) {
    fail(
      'AGENT_GRAPH_EXECUTOR_UNSUPPORTED',
      `Executor '${executorName}' is not assignable through the current Paperclip gateway`
    )
  }
  return toolId
}

function promptText(files, promptPath, label) {
  const safePath = safeRelativePath(promptPath, label)
  const value = files.get(safePath)
  if (typeof value !== 'string')
    fail('AGENT_GRAPH_PROMPT_MISSING', `Prompt '${safePath}' is missing`)
  return value.trim()
}

function graphIdentity(input) {
  exactKeys(input, ['graphId', 'repoId', 'revision'], 'Graph identity')
  return {
    graphId: boundedId(input.graphId, 'graphId'),
    repoId: boundedId(input.repoId, 'repoId'),
    revision:
      Number.isSafeInteger(input.revision) && input.revision >= 0
        ? input.revision
        : fail('AGENT_GRAPH_IMPORT_INVALID', 'revision is invalid')
  }
}

function addEdge(edges, pairs, sourceNodeId, targetNodeId, type = 'task') {
  if (sourceNodeId === targetNodeId) return
  const pair = `${sourceNodeId}\0${targetNodeId}`
  if (pairs.has(pair)) return
  pairs.add(pair)
  edges.push({
    edgeId: deterministicId('edge', sourceNodeId, targetNodeId),
    sourceNodeId,
    targetNodeId,
    type
  })
}

function slug(value) {
  const normalized = String(value)
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
  return normalized || 'node'
}

export function importPlanPackage(input) {
  exactKeys(input, ['identity', 'manifest', 'files'], 'Plan package import')
  const identity = graphIdentity(input.identity)
  const parsed = manifestSchema.safeParse(input.manifest)
  if (!parsed.success) {
    fail(
      'AGENT_GRAPH_PLAN_PACKAGE_INVALID',
      parsed.error.issues[0]?.message ?? 'Manifest is invalid'
    )
  }
  const manifest = parsed.data
  const compiled = compileTaskGraph(manifest)
  if (compiled.diagnostics.errors.length > 0) {
    fail(
      'AGENT_GRAPH_PLAN_PACKAGE_INVALID',
      compiled.diagnostics.errors.map((item) => item.code).join(', ')
    )
  }
  const files = closedFiles(input.files)
  const nodes = []
  const nodeIdByBlockRef = new Map()
  const rootsByTask = new Map()
  const leavesByTask = new Map()
  for (const [taskIndex, taskId] of compiled.taskNodesInManifestOrder.entries()) {
    const task = compiled.tasksById.get(taskId)
    const taskPrompt = promptText(files, task.prompt, `Task ${taskId} prompt`)
    const dependentBlockIds = new Set(task.blocks.flatMap((block) => block.depends_on))
    const rootIds = []
    const leafIds = []
    for (const [blockIndex, block] of task.blocks.entries()) {
      const nodeId = deterministicId('pw', task.id, block.id)
      const blockPrompt = promptText(files, block.prompt, `Block ${task.id}#${block.id} prompt`)
      nodeIdByBlockRef.set(`${task.id}#${block.id}`, nodeId)
      if (block.depends_on.length === 0) rootIds.push(nodeId)
      if (!dependentBlockIds.has(block.id)) leafIds.push(nodeId)
      const instruction = [
        taskPrompt && taskPrompt !== blockPrompt ? `# Task context\n\n${taskPrompt}` : '',
        `# ${block.type === 'review' ? 'Review' : 'Implementation'}\n\n${blockPrompt}`,
        task.acceptance.length
          ? `# Acceptance\n\n${task.acceptance.map((item) => `- ${item}`).join('\n')}`
          : ''
      ]
        .filter(Boolean)
        .join('\n\n')
      nodes.push({
        nodeId,
        kind: 'session',
        toolId: resolvedToolId(manifest, task, block),
        title: block.title || task.title,
        instruction,
        contextMode: 'indexed',
        nodeType: block.type,
        stage: task.title,
        skillRefs:
          block.type === 'implementation'
            ? [...new Set(block.requirements?.capabilities ?? [])]
            : [],
        position: {
          x: 100 + blockIndex * 330,
          y: 100 + taskIndex * 250
        }
      })
    }
    rootsByTask.set(task.id, rootIds)
    leavesByTask.set(task.id, leafIds)
  }
  const edges = []
  const pairs = new Set()
  for (const taskId of compiled.taskNodesInManifestOrder) {
    const task = compiled.tasksById.get(taskId)
    for (const block of task.blocks) {
      const target = nodeIdByBlockRef.get(`${task.id}#${block.id}`)
      for (const dependencyId of block.depends_on) {
        addEdge(edges, pairs, nodeIdByBlockRef.get(`${task.id}#${dependencyId}`), target)
      }
    }
  }
  for (const edge of manifest.edges) {
    for (const source of leavesByTask.get(edge.to) ?? []) {
      for (const target of rootsByTask.get(edge.from) ?? []) addEdge(edges, pairs, source, target)
    }
  }
  return validateAgentGraph({
    schemaVersion: 2,
    ...identity,
    executionMode: 'coordinator',
    nodes,
    edges,
    viewport: { x: 40, y: 40, zoom: 0.8 }
  })
}

export function exportPlanPackage(input) {
  const graph = validateAgentGraph(input, { requireNodes: true })
  const files = {}
  const nodes = graph.nodes.map((node) => {
    const directory = `nodes/${slug(node.nodeId)}`
    const taskPrompt = `${directory}/task.md`
    const blockPrompt = `${directory}/implementation.md`
    files[taskPrompt] = [
      `# ${node.title}`,
      '',
      `Stage: ${node.stage}`,
      `Node type: ${node.nodeType}`,
      node.skillRefs.length ? `Skills: ${node.skillRefs.join(', ')}` : '',
      '',
      node.instruction
    ]
      .filter((line) => line !== '')
      .join('\n')
    files[blockPrompt] = node.instruction
    return {
      id: node.nodeId,
      type: 'task',
      title: node.title,
      prompt: taskPrompt,
      executor: EXECUTOR_BY_TOOL[node.toolId],
      acceptance: [`Complete ${node.title} and attach verifiable evidence.`],
      blocks: [
        {
          id: 'implementation',
          type: 'implementation',
          title: node.title,
          prompt: blockPrompt,
          depends_on: [],
          executor: EXECUTOR_BY_TOOL[node.toolId],
          ...(node.skillRefs.length ? { requirements: { capabilities: [...node.skillRefs] } } : {})
        }
      ]
    }
  })
  const manifest = manifestSchema.parse({
    version: 'plan-package/v1',
    project: {
      title: `GitHave ${graph.graphId}`,
      description: 'Exported from the GitHave Agent Workspace infinite canvas.'
    },
    execution: {
      defaultExecutor: 'codex',
      parallel: { enabled: true, maxConcurrent: 4 }
    },
    review: { maxFeedbackCycles: 1, completionPolicy: 'strict' },
    executors: {},
    nodes,
    edges: graph.edges.map((edge) => ({
      from: edge.targetNodeId,
      to: edge.sourceNodeId,
      type: 'depends_on'
    }))
  })
  const compiled = compileTaskGraph(manifest)
  if (compiled.diagnostics.errors.length > 0) {
    fail(
      'AGENT_GRAPH_EXPORT_INVALID',
      compiled.diagnostics.errors.map((item) => item.code).join(', ')
    )
  }
  return Object.freeze({ schemaVersion: 1, manifest, files: Object.freeze(files) })
}

function ticketField(markdown, name) {
  const match = markdown.match(new RegExp(`^${name}:\\s*(.+)$`, 'imu'))
  return match?.[1]?.trim() ?? ''
}

export function importWayfinderTickets(input) {
  exactKeys(input, ['identity', 'toolId', 'tickets'], 'Wayfinder import')
  const identity = graphIdentity(input.identity)
  if (input.toolId !== 'codex' && input.toolId !== 'claude') {
    fail('AGENT_GRAPH_EXECUTOR_UNSUPPORTED', 'Wayfinder runtime is unsupported')
  }
  if (
    !Array.isArray(input.tickets) ||
    input.tickets.length === 0 ||
    input.tickets.length > MAX_TICKETS
  ) {
    fail('AGENT_GRAPH_IMPORT_LIMIT', 'Wayfinder ticket count is invalid')
  }
  let total = 0
  const decoded = input.tickets.map((ticket, index) => {
    exactKeys(ticket, ['fileName', 'markdown'], `tickets[${index}]`)
    if (
      typeof ticket.fileName !== 'string' ||
      !/^\d{1,4}-[A-Za-z0-9._-]+\.md$/u.test(ticket.fileName)
    ) {
      fail('AGENT_GRAPH_IMPORT_INVALID', `tickets[${index}].fileName is invalid`)
    }
    if (typeof ticket.markdown !== 'string') fail('AGENT_GRAPH_IMPORT_INVALID', 'Ticket is invalid')
    total += Buffer.byteLength(ticket.markdown, 'utf8')
    if (total > MAX_TOTAL_TEXT_BYTES)
      fail('AGENT_GRAPH_IMPORT_LIMIT', 'Wayfinder tickets are too large')
    const number = Number.parseInt(ticket.fileName, 10)
    const title = ticket.markdown.match(/^#\s+(.+)$/mu)?.[1]?.trim()
    if (!title) fail('AGENT_GRAPH_IMPORT_INVALID', `tickets[${index}] has no title`)
    const type = ticketField(ticket.markdown, 'Type').toLowerCase()
    const nodeType =
      type === 'research'
        ? 'research'
        : type === 'grilling'
          ? 'review'
          : type === 'task' || type === 'prototype'
            ? 'implementation'
            : 'decision'
    const skillRefs = ticketField(ticket.markdown, 'Skills?')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const blockedBy = ticketField(ticket.markdown, 'Blocked by')
      .split(',')
      .map((item) => Number.parseInt(item.trim(), 10))
      .filter(Number.isSafeInteger)
    return {
      number,
      title,
      type: type || 'decision',
      nodeType,
      skillRefs,
      blockedBy,
      markdown: ticket.markdown
    }
  })
  const numbers = new Set(decoded.map((ticket) => ticket.number))
  if (numbers.size !== decoded.length)
    fail('AGENT_GRAPH_IMPORT_INVALID', 'Wayfinder ticket numbers are duplicated')
  const ordered = decoded.sort((left, right) => left.number - right.number)
  const nodeIdByNumber = new Map(ordered.map((ticket) => [ticket.number, `wf-${ticket.number}`]))
  const nodes = ordered.map((ticket, index) => ({
    nodeId: nodeIdByNumber.get(ticket.number),
    kind: 'session',
    toolId: input.toolId,
    title: ticket.title,
    instruction: ticket.markdown,
    contextMode: 'indexed',
    nodeType: ticket.nodeType,
    stage: ticket.type,
    skillRefs: [...new Set(ticket.skillRefs)].slice(0, 16),
    position: { x: 100 + (index % 4) * 330, y: 100 + Math.floor(index / 4) * 250 }
  }))
  const edges = []
  const pairs = new Set()
  for (const ticket of ordered) {
    for (const dependencyNumber of ticket.blockedBy) {
      const source = nodeIdByNumber.get(dependencyNumber)
      if (!source)
        fail('AGENT_GRAPH_IMPORT_INVALID', `Wayfinder ticket ${dependencyNumber} is missing`)
      addEdge(edges, pairs, source, nodeIdByNumber.get(ticket.number))
    }
  }
  return validateAgentGraph({
    schemaVersion: 2,
    ...identity,
    executionMode: 'manual',
    nodes,
    edges,
    viewport: { x: 40, y: 40, zoom: 0.8 }
  })
}

export function createPlanPackageAdapter() {
  return Object.freeze({ importPlanPackage, exportPlanPackage, importWayfinderTickets })
}
