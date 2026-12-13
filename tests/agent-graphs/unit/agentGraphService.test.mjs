import assert from 'node:assert/strict'
import test from 'node:test'

import { createAgentGraphService } from '../../../src/main/agentGraphs/AgentGraphService.js'

const planPackageAdapter = {
  importPlanPackage: (input) => input,
  exportPlanPackage: (input) => input,
  importWayfinderTickets: (input) => input
}

function savedGraph() {
  return {
    schemaVersion: 1,
    graphId: 'graph-1',
    repoId: 'repo-1',
    revision: 2,
    nodes: [
      {
        nodeId: 'node-1',
        kind: 'session',
        toolId: 'codex',
        title: 'Session',
        instruction: 'Do the work.',
        contextMode: 'indexed',
        position: { x: 0, y: 0 }
      }
    ],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  }
}

test('runs only the saved revision with ready runtime and verified index', async () => {
  const graph = savedGraph()
  const calls = []
  const service = createAgentGraphService({
    repositoryLookup: { getById: async () => ({ repoId: 'repo-1', root: '/repo' }) },
    indexInspector: () => ({ status: 'ready' }),
    toolchainController: { list: async () => ({ tools: [{ toolId: 'codex', ready: true }] }) },
    graphStore: {
      getOrCreate: async () => graph,
      read: async () => graph,
      write: async (value) => value
    },
    planPackageAdapter,
    paperclipGateway: {
      async runGraph(value) {
        calls.push(value)
        return { schemaVersion: 1, graphId: value.graphId }
      }
    }
  })
  assert.deepEqual(await service.run({ graphId: 'graph-1', revision: 2 }), {
    schemaVersion: 1,
    graphId: 'graph-1'
  })
  assert.equal(calls.length, 1)
  await assert.rejects(() => service.run({ graphId: 'graph-1', revision: 1 }), {
    code: 'AGENT_GRAPH_REVISION_CONFLICT'
  })
})

test('fails closed when indexed context or a runtime is not ready', async () => {
  const graph = savedGraph()
  const base = {
    repositoryLookup: { getById: async () => ({ repoId: 'repo-1', root: '/repo' }) },
    graphStore: {
      getOrCreate: async () => graph,
      read: async () => graph,
      write: async (value) => value
    },
    planPackageAdapter,
    paperclipGateway: { runGraph: async () => ({}) }
  }
  const missingIndex = createAgentGraphService({
    ...base,
    indexInspector: () => ({ status: 'missing' }),
    toolchainController: { list: async () => ({ tools: [{ toolId: 'codex', ready: true }] }) }
  })
  await assert.rejects(() => missingIndex.run({ graphId: 'graph-1', revision: 2 }), {
    code: 'AGENT_GRAPH_INDEX_NOT_READY'
  })
  const missingRuntime = createAgentGraphService({
    ...base,
    indexInspector: () => ({ status: 'ready' }),
    toolchainController: { list: async () => ({ tools: [{ toolId: 'codex', ready: false }] }) }
  })
  await assert.rejects(() => missingRuntime.run({ graphId: 'graph-1', revision: 2 }), {
    code: 'AGENT_GRAPH_RUNTIME_NOT_READY'
  })
})
