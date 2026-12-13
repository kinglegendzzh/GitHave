import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  createEmptyAgentGraph,
  validateAgentGraph
} from '../../../src/main/agentGraphs/AgentGraphSchema.js'
import { reusePlanDraft } from '../../../src/renderer/src/utils/reusePlanDraft.js'

function translate(lang) {
  const agent = JSON.parse(
    readFileSync(
      new URL('../../../src/renderer/src/i18n/locales/' + lang + '/agent.json', import.meta.url)
    )
  )
  return (key, params = {}) =>
    key
      .split('.')
      .reduce((item, name) => item[name], { agent })
      .replace(/\{(stage|title)\}/gu, (_, name) => params[name])
}
const runtime = { toolId: 'codex', assignable: true, ready: true }
const base = {
  goal: 'Goal: Reuse search\nConstraints: Stable ordering',
  executionMode: 'coordinator',
  indexStatus: 'ready',
  runtimes: [runtime],
  t: translate('en-US')
}
for (const lang of ['zh-CN', 'en-US']) {
  test(
    lang +
      ' retains the original brief and yields session data accepted by the existing graph schema',
    () => {
      const goal =
        lang === 'zh-CN'
          ? '模块：检索\n目标：复用排序\n约束：保留接口\n阅读位置 rank.ts · L3–9'
          : base.goal
      const result = reusePlanDraft({ ...base, goal, t: translate(lang) })
      assert.equal(result.blocker, '')
      assert.deepEqual(
        result.tasks.map((node) => node.nodeType),
        ['research', 'implementation', 'review']
      )
      assert.deepEqual(result.toolIds, ['codex'])
      const nodes = result.tasks.map((task, index) => {
        assert.ok(task.title.includes(lang === 'zh-CN' ? '复用排序' : 'Reuse search'))
        assert.ok(task.instruction.endsWith('\n\n' + goal))
        assert.equal(task.contextMode, 'indexed')
        assert.equal(task.toolId, 'codex')
        return {
          ...task,
          nodeId: 'task-' + index,
          kind: 'session',
          position: { x: index * 340, y: 130 }
        }
      })
      const edges = [0, 1].map((i) => ({
        edgeId: 'edge-' + i,
        type: 'task',
        sourceNodeId: nodes[i].nodeId,
        targetNodeId: nodes[i + 1].nodeId
      }))
      const graph = validateAgentGraph(
        { ...createEmptyAgentGraph({ repoId: '31', graphId: 'graph-31' }), nodes, edges },
        { requireNodes: true }
      )
      assert.equal(graph.nodes.length, 3)
      assert.equal(graph.edges.length, 2)
    }
  )
}

test('keeps coordinator tools limited to ready, assignable adapters and manual tools in scope', () => {
  const waiting = { ...runtime, ready: false }
  const claude = { ...runtime, toolId: 'claude' }
  const unavailable = [
    { ...runtime, assignable: false },
    { ...runtime, toolId: 'unsupported' },
    waiting
  ]
  assert.equal(reusePlanDraft({ ...base, runtimes: unavailable }).blocker, 'runtime')
  const runtimes = [...unavailable, claude, claude]
  assert.deepEqual(reusePlanDraft({ ...base, runtimes }).toolIds, ['claude'])
  const manual = reusePlanDraft({ ...base, runtimes, executionMode: 'manual' })
  assert.deepEqual(manual.toolIds, ['codex', 'claude'])
  assert.ok(manual.tasks.every((n) => n.toolId === 'claude'))
  assert.equal(
    reusePlanDraft({ ...base, runtimes: [waiting], executionMode: 'manual' }).tasks[0].toolId,
    'codex'
  )
  assert.equal(
    reusePlanDraft({ ...base, runtimes: [], executionMode: 'manual' }).blocker,
    'runtime'
  )
})

test('every non-ready index state uses repository context', () => {
  for (const indexStatus of ['missing', 'indexing', 'partial', 'unknown', undefined]) {
    const proposal = reusePlanDraft({ ...base, indexStatus })
    assert.equal(proposal.tasks.length, 3)
    assert.ok(proposal.tasks.every((n) => n.contextMode === 'repository'))
  }
})

test('no partial plan is offered for missing goals, invalid modes or an oversized result', () => {
  for (const goal of ['', '  ', 'Source: sample\nModule: ranking', 'x'.repeat(16385)])
    assert.equal(reusePlanDraft({ ...base, goal }), null)
  assert.equal(reusePlanDraft({ ...base, executionMode: 'invalid' }), null)
  for (const goal of ['x'.repeat(512), 'Goal: Read\n' + 'x'.repeat(16368)]) {
    const result = reusePlanDraft({ ...base, goal })
    assert.equal(result.blocker, 'limit')
    assert.deepEqual(result.tasks, [])
  }
})
