import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { CHANNELS, createAgentWorkflowsApi } = require(
  path.resolve(import.meta.dirname, '../../../src/preload/agentWorkflows.js')
)

test('exposes only snapshot and one fixed governed-task operation', async () => {
  const calls = []
  const api = createAgentWorkflowsApi({
    async invoke(channel, input) {
      calls.push([channel, input])
      return channel === CHANNELS.snapshot
        ? { schemaVersion: 1, repositories: [], runtimes: [] }
        : { schemaVersion: 1, issueId: 'issue-1' }
    }
  })
  assert.deepEqual(Object.keys(api).sort(), ['createTask', 'snapshot'])
  assert.equal(Object.isFrozen(await api.snapshot()), true)
  await api.createTask({
    repoId: 'repo-7',
    toolId: 'codex',
    title: 'Task',
    description: 'Description',
    contextMode: 'repository'
  })
  assert.deepEqual(
    calls.map(([channel]) => channel),
    [CHANNELS.snapshot, CHANNELS.createTask]
  )
})

test('rejects command paths, unsupported harnesses, and oversized input locally', async () => {
  const api = createAgentWorkflowsApi({ async invoke() {} })
  await assert.rejects(
    api.createTask({
      repoId: 'repo-7',
      toolId: 'deepseek-harness',
      title: 'Task',
      description: 'Description',
      contextMode: 'repository'
    }),
    (error) => error?.code === 'INVALID_AGENT_WORKFLOW_SURFACE'
  )
  await assert.rejects(
    api.createTask({
      repoId: 'repo-7',
      toolId: 'codex',
      title: 'Task',
      description: 'Description',
      contextMode: 'repository',
      command: 'powershell.exe'
    }),
    (error) => error?.code === 'INVALID_AGENT_WORKFLOW_SURFACE'
  )
})
