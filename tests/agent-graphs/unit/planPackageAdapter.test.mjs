import assert from 'node:assert/strict'
import test from 'node:test'

import {
  exportPlanPackage,
  importPlanPackage,
  importWayfinderTickets
} from '../../../src/main/agentGraphs/PlanPackageAdapter.js'

const identity = { graphId: 'graph-1', repoId: 'repo-1', revision: 4 }

test('imports and exports plan-package/v1 through the pinned PlanWeave compiler', () => {
  const manifest = {
    version: 'plan-package/v1',
    project: { title: 'Checkout', description: 'Two-stage delivery' },
    execution: { parallel: { enabled: true, maxConcurrent: 2 } },
    review: { maxFeedbackCycles: 1, completionPolicy: 'strict' },
    executors: {},
    nodes: [
      {
        id: 'research',
        type: 'task',
        title: 'Research',
        prompt: 'nodes/research/task.md',
        executor: 'codex',
        acceptance: ['Evidence recorded'],
        blocks: [
          {
            id: 'implementation',
            type: 'implementation',
            title: 'Inspect repository',
            prompt: 'nodes/research/implementation.md',
            depends_on: [],
            executor: 'codex',
            requirements: { capabilities: ['web-research'] }
          }
        ]
      },
      {
        id: 'deliver',
        type: 'task',
        title: 'Deliver',
        prompt: 'nodes/deliver/task.md',
        executor: 'claude-code',
        acceptance: ['Tests pass'],
        blocks: [
          {
            id: 'implementation',
            type: 'implementation',
            title: 'Implement fix',
            prompt: 'nodes/deliver/implementation.md',
            depends_on: [],
            executor: 'claude-code'
          }
        ]
      }
    ],
    edges: [{ from: 'deliver', to: 'research', type: 'depends_on' }]
  }
  const graph = importPlanPackage({
    identity,
    manifest,
    files: {
      'nodes/research/task.md': '# Research task',
      'nodes/research/implementation.md': 'Inspect relevant code and document evidence.',
      'nodes/deliver/task.md': '# Delivery task',
      'nodes/deliver/implementation.md': 'Implement and verify the accepted fix.'
    }
  })
  assert.equal(graph.schemaVersion, 2)
  assert.equal(graph.nodes.length, 2)
  assert.equal(graph.edges.length, 1)
  assert.equal(graph.nodes[0].toolId, 'codex')
  assert.equal(graph.nodes[1].toolId, 'claude')
  assert.deepEqual(graph.nodes[0].skillRefs, ['web-research'])
  assert.equal(graph.edges[0].sourceNodeId, graph.nodes[0].nodeId)
  assert.equal(graph.edges[0].targetNodeId, graph.nodes[1].nodeId)

  const exported = exportPlanPackage(graph)
  assert.equal(exported.manifest.version, 'plan-package/v1')
  assert.equal(exported.manifest.nodes.length, 2)
  assert.equal(exported.manifest.edges[0].from, graph.nodes[1].nodeId)
  assert.equal(exported.manifest.edges[0].to, graph.nodes[0].nodeId)
  assert.equal(
    Object.keys(exported.files).every((file) => file.startsWith('nodes/')),
    true
  )
})

test('imports Wayfinder markdown as a manual frontier and rejects missing blockers', () => {
  const graph = importWayfinderTickets({
    identity,
    toolId: 'codex',
    tickets: [
      {
        fileName: '01-research.md',
        markdown:
          '# Find constraints\nType: research\nStatus: open\nBlocked by:\nSkills: web-research'
      },
      {
        fileName: '02-build.md',
        markdown: '# Build the slice\nType: task\nStatus: open\nBlocked by: 01\nSkills: code-review'
      }
    ]
  })
  assert.equal(graph.executionMode, 'manual')
  assert.deepEqual(
    graph.nodes.map((node) => node.nodeType),
    ['research', 'implementation']
  )
  assert.deepEqual(graph.edges[0], {
    edgeId: graph.edges[0].edgeId,
    sourceNodeId: 'wf-1',
    targetNodeId: 'wf-2',
    type: 'task'
  })
  assert.throws(
    () =>
      importWayfinderTickets({
        identity,
        toolId: 'codex',
        tickets: [
          {
            fileName: '02-build.md',
            markdown: '# Build\nType: task\nStatus: open\nBlocked by: 01'
          }
        ]
      }),
    { code: 'AGENT_GRAPH_IMPORT_INVALID' }
  )
})
