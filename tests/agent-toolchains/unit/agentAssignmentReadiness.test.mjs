import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createAgentAssignmentReadinessRequest,
  projectReadyAssignableAgents
} from '../../../src/main/agentToolchains/AgentAssignmentReadiness.js'

const agents = Object.freeze([
  Object.freeze({ id: 'codex-ready', adapterType: 'codex_local', status: 'idle' }),
  Object.freeze({ id: 'claude-not-ready', adapterType: 'claude_local', status: 'paused' }),
  Object.freeze({ id: 'unknown-adapter', adapterType: 'process', status: 'idle' }),
  Object.freeze({ id: 'codex-terminated', adapterType: 'codex_local', status: 'terminated' })
])

test('projects only non-terminated agents whose exact adapter runtime is ready', () => {
  const projected = projectReadyAssignableAgents(agents, {
    tools: [
      { toolId: 'codex', ready: true },
      { toolId: 'claude', ready: false }
    ]
  })
  assert.deepEqual(
    projected.map((agent) => agent.id),
    ['codex-ready']
  )
  assert.equal(Object.isFrozen(projected), true)
})

test('filters only the fixed Paperclip agent-list operation and preserves cancellation', async () => {
  let cancelled = false
  const request = createAgentAssignmentReadinessRequest(
    (descriptor) => ({
      cancel() {
        cancelled = true
      },
      response: Promise.resolve(
        descriptor.operationId === 'paperclip.embedded.agents.list.v2' ? agents : { id: 'issue-1' }
      )
    }),
    async () => ({
      tools: [
        { toolId: 'codex', ready: true },
        { toolId: 'claude', ready: false }
      ]
    })
  )
  const agentHandle = request({ operationId: 'paperclip.embedded.agents.list.v2' })
  assert.deepEqual(
    (await agentHandle.response).map((agent) => agent.id),
    ['codex-ready']
  )
  agentHandle.cancel()
  assert.equal(cancelled, true)
  assert.deepEqual(await request({ operationId: 'paperclip.embedded.issues.get.v2' }).response, {
    id: 'issue-1'
  })
})

test('fails closed on malformed readiness evidence', () => {
  assert.throws(
    () => projectReadyAssignableAgents(agents, { tools: [{ toolId: 'codex', ready: 'yes' }] }),
    (error) => error?.code === 'AGENT_ASSIGNMENT_READINESS_INVALID'
  )
})
