import assert from 'node:assert/strict'
import test from 'node:test'

import { validateAgentGraph } from '../../../src/main/agentGraphs/AgentGraphSchema.js'
import { matchesGraphReceipt } from '../../../src/renderer/src/utils/agentPlanReview.js'
import { combinePlans, comparePlans } from '../../../src/renderer/src/utils/planComparison.js'

function graph() {
  return {
    schemaVersion: 2,
    graphId: 'plan',
    repoId: 'atlas',
    revision: 1,
    executionMode: 'manual',
    nodes: ['inspect', 'review'].map((nodeId, x) => ({
      nodeId,
      kind: 'session',
      toolId: x ? 'claude' : 'codex',
      title: nodeId,
      instruction: 'Show evidence',
      contextMode: 'indexed',
      nodeType: x ? 'review' : 'research',
      stage: 'check',
      skillRefs: [],
      position: { x, y: 0 }
    })),
    edges: [
      { edgeId: 'results', sourceNodeId: 'inspect', targetNodeId: 'review', type: 'artifact' }
    ],
    viewport: { x: 1, y: 1, zoom: 1 }
  }
}
function receiptFor(doc) {
  const manual = doc.executionMode === 'manual'
  return {
    schemaVersion: 1,
    graphId: doc.graphId,
    repoId: doc.repoId,
    revision: doc.revision,
    companyId: 'team',
    projectId: 'search',
    status: manual ? 'waiting_for_claim' : doc.edges.length ? 'running' : 'queued',
    nodes: doc.nodes.map(({ nodeId, toolId }, index) => {
      const blocked = doc.edges.some((edge) => edge.targetNodeId === nodeId)
      return {
        nodeId,
        toolId,
        issueId: 'issue-' + index,
        agentId: manual ? null : 'agent-' + toolId,
        status: blocked ? 'blocked' : manual ? 'backlog' : 'todo',
        dependencyState: blocked ? 'waiting' : manual ? 'claimable' : 'assignment_queued'
      }
    })
  }
}

test('only a complete receipt for this graph, revision and execution mode is shown', () => {
  for (const executionMode of ['manual', 'coordinator']) {
    const doc = { ...graph(), executionMode }
    const receipt = receiptFor(doc)
    const [a, b] = receipt.nodes
    assert.equal(matchesGraphReceipt(doc, receipt), true)
    assert.equal(matchesGraphReceipt(doc, { ...receipt, nodes: [b, a] }), true)
    assert.equal(matchesGraphReceipt(doc, undefined), false)
    const parallel = { ...doc, edges: [] }
    assert.equal(matchesGraphReceipt(parallel, receiptFor(parallel)), true)
    assert.equal(matchesGraphReceipt(parallel, receipt), false)
    for (const patch of [
      { schemaVersion: 0 },
      { graphId: 'else' },
      { repoId: 'other' },
      { revision: 3 },
      { companyId: null },
      { projectId: 'invalid project' },
      { status: 'done' },
      { nodes: [a] },
      { nodes: [null, b] },
      { nodes: [a, a] },
      { nodes: [a, b, a] }
    ])
      assert.equal(matchesGraphReceipt(doc, { ...receipt, ...patch }), false)
    for (const patch of [
      { nodeId: a.nodeId },
      { toolId: a.toolId },
      { issueId: a.issueId },
      { issueId: 'bad id' },
      { status: 'todo' },
      { dependencyState: 'claimable' },
      { agentId: executionMode === 'manual' ? 'agent' : null }
    ])
      assert.equal(matchesGraphReceipt(doc, { ...receipt, nodes: [a, { ...b, ...patch }] }), false)
  }
})

test('comparison is restricted to the same base revision, graph and repository', () => {
  const base = graph(),
    draft = graph(),
    latest = { ...graph(), revision: 2 }
  for (const changed of [
    { graphId: 'other' },
    { repoId: 'other' },
    { revision: 1 },
    { revision: 2.5 }
  ]) {
    assert.equal(comparePlans(base, draft, { ...latest, ...changed }), null)
  }
  assert.equal(comparePlans(base, { ...draft, revision: 0 }, latest), null)
  const same = comparePlans(base, draft, latest)
  assert.deepEqual(same.changes, [])
  assert.deepEqual(combinePlans(same, {}), { blocker: '', changed: false, graph: latest })
})

test('merge keeps independent edits and requires a choice for a shared change without mutating inputs', () => {
  const base = graph(),
    draft = graph(),
    latest = { ...graph(), revision: 3 }
  draft.nodes[0].title = 'Inspect retries'
  draft.nodes[1].skillRefs = ['quality']
  draft.viewport.x = 30
  latest.nodes[0].instruction = 'Review timeouts'
  latest.executionMode = 'coordinator'
  latest.edges[0].type = 'evidence'
  const original = structuredClone([base, draft, latest])
  const diff = comparePlans(base, draft, latest)
  assert.deepEqual(combinePlans(diff, {}), { blocker: 'unresolved', count: 1 })
  assert.deepEqual(combinePlans(diff, { 'node:inspect': 'unknown' }), {
    blocker: 'unresolved',
    count: 1
  })
  const merged = combinePlans(diff, { 'node:inspect': 'draft' })
  assert.equal(merged.changed, true)
  assert.equal(merged.blocker, '')
  assert.deepEqual(validateAgentGraph(merged.graph), {
    ...draft,
    revision: 3,
    executionMode: 'coordinator',
    edges: latest.edges
  })
  const saved = Object.fromEntries(diff.changes.map((row) => [row.key, 'latest']))
  assert.deepEqual(combinePlans(diff, saved), { blocker: '', changed: false, graph: latest })
  assert.deepEqual([base, draft, latest], original)
})

test('a deletion versus an edit is explicit and cannot leave a dangling dependency', () => {
  const base = graph(),
    draft = graph(),
    latest = { ...graph(), revision: 2 }
  draft.nodes.pop()
  draft.edges = []
  latest.nodes[1].title = 'Review ranking'
  const diff = comparePlans(base, draft, latest)
  assert.equal(combinePlans(diff, {}).blocker, 'unresolved')
  assert.equal(
    combinePlans(diff, { 'node:review': 'draft', 'edge:results': 'latest' }).blocker,
    'invalid'
  )
  const removed = combinePlans(diff, { 'node:review': 'draft' })
  assert.deepEqual(validateAgentGraph(removed.graph), { ...draft, revision: 2 })
  assert.equal(
    combinePlans(diff, { 'node:review': 'latest' }).graph.nodes[1].title,
    'Review ranking'
  )
})

test('combining two valid plans cannot introduce duplicate dependencies, cycles or excess tasks', () => {
  const base = { ...graph(), edges: [] }
  const draft = graph(),
    latest = { ...graph(), revision: 2 }
  latest.edges[0].edgeId = 'another'
  assert.equal(combinePlans(comparePlans(base, draft, latest), {}).blocker, 'duplicate')
  latest.edges[0].sourceNodeId = 'review'
  latest.edges[0].targetNodeId = 'inspect'
  assert.equal(combinePlans(comparePlans(base, draft, latest), {}).blocker, 'cycle')
  const extend = (prefix) =>
    Array.from({ length: 130 }, (_, i) => ({ ...base.nodes[0], nodeId: prefix + i }))
  draft.nodes.push(...extend('a'))
  latest.nodes.push(...extend('b'))
  const diff = comparePlans(base, validateAgentGraph(draft), validateAgentGraph(latest))
  assert.equal(combinePlans(diff, {}).blocker, 'limit')
})

test('a tool keeps one assigned agent, and another adapter cannot claim that same agent', () => {
  const doc = { ...graph(), executionMode: 'coordinator' }
  const receipt = receiptFor(doc)
  receipt.nodes[1].agentId = receipt.nodes[0].agentId
  assert.equal(matchesGraphReceipt(doc, receipt), false)
  doc.nodes[1].toolId = doc.nodes[0].toolId
  receipt.nodes[1].toolId = doc.nodes[1].toolId
  assert.equal(matchesGraphReceipt(doc, receipt), true)
  receipt.nodes[1].agentId = 'unexpected'
  assert.equal(matchesGraphReceipt(doc, receipt), false)
})
