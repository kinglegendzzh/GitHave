import assert from 'node:assert/strict'
import test from 'node:test'

import { createAgentWorkflowService } from '../../../src/main/agentWorkflows/AgentWorkflowService.js'

function tool(toolId, { ready = true, category = 'agent_cli' } = {}) {
  return {
    toolId,
    displayNameKey: `tool.${toolId}`,
    category,
    ready,
    reasonCode: ready ? null : 'auth_required',
    capabilities: ['repository_task'],
    dimensions: {
      runtimeStatus: ready ? 'installed' : 'absent',
      authStatus: ready ? 'authenticated' : 'required',
      healthStatus: ready ? 'ready' : 'unchecked'
    },
    source: 'managed',
    metadata: { version: '1.0.0', executablePath: '/must/not/escape' }
  }
}

function fixture({ indexStatus = 'ready', tools = [tool('codex'), tool('deepseek-harness')] } = {}) {
  const calls = []
  const service = createAgentWorkflowService({
    repositoryLookup: {
      async listAvailableRepoIds() {
        return ['repo-7']
      },
      async getById(repoId) {
        return { repoId, displayName: 'Example', root: '/private/example' }
      }
    },
    indexInspector(root) {
      assert.equal(root, '/private/example')
      return { status: indexStatus, hasDatabase: true, hasVectors: true }
    },
    toolchainController: {
      async list() {
        return { tools }
      }
    },
    paperclipGateway: {
      async createAndRun(input) {
        calls.push(input)
        return { schemaVersion: 1, issueId: 'issue-1', status: 'todo' }
      }
    }
  })
  return { service, calls }
}

test('projects repositories and runtimes without leaking roots or executable paths', async () => {
  const { service } = fixture()
  const snapshot = await service.snapshot()
  assert.equal(Object.isFrozen(snapshot), true)
  assert.deepEqual(snapshot.repositories, [
    {
      repoId: 'repo-7',
      displayName: 'Example',
      index: { status: 'ready', hasDatabase: true, hasVectors: true }
    }
  ])
  assert.deepEqual(
    snapshot.runtimes.map(({ toolId, assignable }) => ({ toolId, assignable })),
    [
      { toolId: 'codex', assignable: true },
      { toolId: 'deepseek-harness', assignable: false }
    ]
  )
  assert.doesNotMatch(JSON.stringify(snapshot), /private\/example|executablePath/u)
})

test('creates one governed task only for a ready fixed Paperclip adapter', async () => {
  const { service, calls } = fixture()
  const result = await service.createTask({
    repoId: 'repo-7',
    toolId: 'codex',
    title: '  Repair login  ',
    description: '  Add a regression test.  ',
    contextMode: 'indexed'
  })
  assert.deepEqual(calls, [
    {
      repoId: 'repo-7',
      toolId: 'codex',
      title: 'Repair login',
      description: 'Add a regression test.',
      contextMode: 'indexed'
    }
  ])
  assert.equal(result.issueId, 'issue-1')
})

test('fails closed for missing index, unready runtime, unsupported harness, and extra fields', async () => {
  await assert.rejects(
    fixture({ indexStatus: 'partial' }).service.createTask({
      repoId: 'repo-7',
      toolId: 'codex',
      title: 'Task',
      description: 'Description',
      contextMode: 'indexed'
    }),
    (error) => error?.code === 'AGENT_WORKFLOW_INDEX_NOT_READY'
  )
  await assert.rejects(
    fixture({ tools: [tool('codex', { ready: false })] }).service.createTask({
      repoId: 'repo-7',
      toolId: 'codex',
      title: 'Task',
      description: 'Description',
      contextMode: 'repository'
    }),
    (error) => error?.code === 'AGENT_WORKFLOW_RUNTIME_NOT_READY'
  )
  await assert.rejects(
    fixture().service.createTask({
      repoId: 'repo-7',
      toolId: 'deepseek-harness',
      title: 'Task',
      description: 'Description',
      contextMode: 'repository'
    }),
    (error) => error?.code === 'AGENT_WORKFLOW_INPUT_INVALID'
  )
  await assert.rejects(
    fixture().service.createTask({
      repoId: 'repo-7',
      toolId: 'codex',
      title: 'Task',
      description: 'Description',
      contextMode: 'repository',
      command: 'shell.exe'
    }),
    (error) => error?.code === 'AGENT_WORKFLOW_INPUT_INVALID'
  )
})
