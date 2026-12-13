import { isDeepStrictEqual } from 'node:util'

import { validateAgentGraph } from './AgentGraphSchema.js'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

export class AgentGraphServiceError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentGraphServiceError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentGraphServiceError(code, message)
}

function exactKeys(value, expected, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail('AGENT_GRAPH_INPUT_INVALID', `${label} must be an object`)
  }
  const actual = Reflect.ownKeys(value)
  if (
    actual.some((key) => typeof key !== 'string') ||
    actual.length !== expected.length ||
    expected.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    fail('AGENT_GRAPH_INPUT_INVALID', `${label} has unknown or missing fields`)
  }
}

export function createAgentGraphService({
  repositoryLookup,
  indexInspector,
  toolchainController,
  graphStore,
  paperclipGateway,
  planPackageAdapter
} = {}) {
  if (
    typeof repositoryLookup?.getById !== 'function' ||
    typeof indexInspector !== 'function' ||
    typeof toolchainController?.list !== 'function' ||
    typeof graphStore?.getOrCreate !== 'function' ||
    typeof graphStore?.read !== 'function' ||
    typeof graphStore?.write !== 'function' ||
    typeof paperclipGateway?.runGraph !== 'function' ||
    typeof planPackageAdapter?.importPlanPackage !== 'function' ||
    typeof planPackageAdapter?.exportPlanPackage !== 'function' ||
    typeof planPackageAdapter?.importWayfinderTickets !== 'function'
  ) {
    fail('AGENT_GRAPH_SERVICE_INVALID', 'Agent graph dependencies are incomplete')
  }

  const pendingRuns = new Map()

  async function verifiedRepository(repoId) {
    const repository = await repositoryLookup.getById(repoId)
    if (repository?.repoId !== repoId) {
      fail('AGENT_GRAPH_REPOSITORY_MISMATCH', 'Repository lookup returned a different repository')
    }
    return repository
  }

  async function getForRepository(input) {
    exactKeys(input, ['repoId'], 'Graph lookup')
    if (typeof input.repoId !== 'string' || !ID_PATTERN.test(input.repoId)) {
      fail('AGENT_GRAPH_INPUT_INVALID', 'Repository id is invalid')
    }
    await verifiedRepository(input.repoId)
    return graphStore.getOrCreate(input.repoId)
  }

  async function save(input) {
    const graph = validateAgentGraph(input)
    await verifiedRepository(graph.repoId)
    if (pendingRuns.get(graph.graphId)?.submitting) {
      fail('AGENT_GRAPH_DISPATCH_BUSY', 'A confirmed plan is being submitted')
    }
    return graphStore.write(graph, graph.revision)
  }

  async function run(input) {
    exactKeys(input, ['graphId', 'revision'], 'Graph run')
    if (
      typeof input.graphId !== 'string' ||
      !ID_PATTERN.test(input.graphId) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 1
    ) {
      fail('AGENT_GRAPH_INPUT_INVALID', 'Graph run input is invalid')
    }
    const { graphId, revision } = input
    const pending = pendingRuns.get(graphId)
    if (pending) {
      if (pending.revision === revision) return pending.promise
      fail('AGENT_GRAPH_DISPATCH_BUSY', 'Another version is being checked or submitted')
    }
    const request = { revision, submitting: false }
    request.promise = dispatch(graphId, request)
    pendingRuns.set(graphId, request)
    try {
      return await request.promise
    } finally {
      pendingRuns.delete(graphId)
    }
  }

  async function dispatch(graphId, request) {
    const storedGraph = await graphStore.read(graphId)
    if (storedGraph.graphId !== graphId || storedGraph.revision !== request.revision) {
      fail('AGENT_GRAPH_REVISION_CONFLICT', 'Save the latest graph before running it')
    }
    const graph = validateAgentGraph(storedGraph, { requireNodes: true })
    const [repository, toolchainSnapshot] = await Promise.all([
      verifiedRepository(graph.repoId),
      graph.executionMode === 'coordinator' ? toolchainController.list() : null
    ])
    if (graph.executionMode === 'coordinator') {
      const requiredTools = new Set(graph.nodes.map((node) => node.toolId))
      for (const toolId of requiredTools) {
        const runtime = toolchainSnapshot.tools.find((tool) => tool.toolId === toolId)
        if (!runtime || runtime.ready !== true || runtime.governedAdapter === false) {
          fail('AGENT_GRAPH_RUNTIME_NOT_READY', `${toolId} runtime is not ready`)
        }
      }
    }
    // Earlier saves finish before this read. Do not accept new saves until the gateway settles.
    request.submitting = true
    const latest = validateAgentGraph(await graphStore.read(graphId))
    if (!isDeepStrictEqual(graph, latest)) {
      fail('AGENT_GRAPH_REVISION_CONFLICT', 'The confirmed plan changed during preparation')
    }
    if (
      graph.nodes.some((node) => node.contextMode === 'indexed') &&
      indexInspector(repository.root).status !== 'ready'
    ) {
      fail('AGENT_GRAPH_INDEX_NOT_READY', 'Repository index is not ready')
    }
    return paperclipGateway.runGraph(graph)
  }

  async function importPlanPackage(input) {
    const graph = planPackageAdapter.importPlanPackage(input)
    await verifiedRepository(graph.repoId)
    return graph
  }

  async function exportPlanPackage(input) {
    const graph = validateAgentGraph(input, { requireNodes: true })
    await verifiedRepository(graph.repoId)
    return planPackageAdapter.exportPlanPackage(graph)
  }

  async function importWayfinderTickets(input) {
    const graph = planPackageAdapter.importWayfinderTickets(input)
    await verifiedRepository(graph.repoId)
    return graph
  }

  return Object.freeze({
    getForRepository,
    save,
    run,
    importPlanPackage,
    exportPlanPackage,
    importWayfinderTickets
  })
}
