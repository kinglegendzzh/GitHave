import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AgentGraphValidationError,
  topologicalAgentGraphNodeIds,
  validateAgentGraph
} from '../../../src/main/agentGraphs/AgentGraphSchema.js'

function graph(overrides = {}) {
  return {
    schemaVersion: 1,
    graphId: 'graph-1',
    repoId: 'repo-1',
    revision: 1,
    nodes: [
      {
        nodeId: 'research',
        kind: 'session',
        toolId: 'codex',
        title: 'Research',
        instruction: 'Inspect the repository.',
        contextMode: 'indexed',
        position: { x: 10, y: 20 }
      },
      {
        nodeId: 'deliver',
        kind: 'session',
        toolId: 'claude',
        title: 'Deliver',
        instruction: 'Implement the accepted plan.',
        contextMode: 'repository',
        position: { x: 320, y: 20 }
      }
    ],
    edges: [
      {
        edgeId: 'research-deliver',
        sourceNodeId: 'research',
        targetNodeId: 'deliver',
        type: 'evidence'
      }
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
    ...overrides
  }
}

test('validates and freezes a typed acyclic session graph', () => {
  const result = validateAgentGraph(graph(), { requireNodes: true })
  assert.equal(result.schemaVersion, 2)
  assert.equal(result.executionMode, 'coordinator')
  assert.deepEqual(result.nodes[0].skillRefs, [])
  assert.equal(result.nodes[0].nodeType, 'implementation')
  assert.deepEqual(topologicalAgentGraphNodeIds(result), ['research', 'deliver'])
  assert.equal(Object.isFrozen(result), true)
  assert.equal(Object.isFrozen(result.nodes[0]), true)
})

test('validates graph v2 workflow metadata and rejects duplicate skills', () => {
  const migrated = validateAgentGraph(graph())
  const value = validateAgentGraph({
    ...migrated,
    executionMode: 'manual',
    nodes: migrated.nodes.map((node) => ({
      ...node,
      nodeType: 'research',
      stage: 'discovery',
      skillRefs: ['web-research']
    }))
  })
  assert.equal(value.executionMode, 'manual')
  assert.equal(value.nodes[0].stage, 'discovery')
  assert.throws(
    () =>
      validateAgentGraph({
        ...value,
        nodes: [{ ...value.nodes[0], skillRefs: ['audit', 'audit'] }],
        edges: []
      }),
    AgentGraphValidationError
  )
})

test('rejects cycles, self loops, unknown keys, and unbounded runtimes', () => {
  const cases = [
    graph({
      edges: [
        { edgeId: 'a', sourceNodeId: 'research', targetNodeId: 'deliver', type: 'task' },
        { edgeId: 'b', sourceNodeId: 'deliver', targetNodeId: 'research', type: 'task' }
      ]
    }),
    graph({
      edges: [{ edgeId: 'a', sourceNodeId: 'research', targetNodeId: 'research', type: 'task' }]
    }),
    { ...graph(), command: 'rm -rf /' },
    graph({ nodes: [{ ...graph().nodes[0], toolId: 'shell' }], edges: [] })
  ]
  for (const value of cases) {
    assert.throws(() => validateAgentGraph(value), AgentGraphValidationError)
  }
})
