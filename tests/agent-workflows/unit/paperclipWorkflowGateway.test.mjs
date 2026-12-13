import assert from 'node:assert/strict'
import test from 'node:test'

import { createPaperclipWorkflowGateway } from '../../../src/main/agentWorkflows/PaperclipWorkflowGateway.js'

function fixture({ existingAgent = null } = {}) {
  const calls = []
  const bootstrapManager = {
    async ensureRepository(repoId) {
      calls.push(['bootstrap', repoId])
      return { status: 'ready', companyId: 'company-1', projectId: 'project-1' }
    }
  }
  const managerDriver = {
    requestSidecar(descriptor) {
      calls.push(['sidecar', descriptor.method, descriptor.path, descriptor.body])
      let value
      if (descriptor.method === 'GET') value = existingAgent ? [existingAgent] : []
      else if (descriptor.path.endsWith('/agents')) {
        value = {
          id: 'agent-1',
          companyId: 'company-1',
          adapterType: descriptor.body.adapterType,
          status: 'active'
        }
      } else if (descriptor.path.includes('/resume?')) {
        value = { ...existingAgent, status: 'active' }
      } else if (descriptor.path.endsWith('/issues')) {
        value = { id: 'issue-1', status: 'todo' }
      } else {
        throw new Error(`Unexpected request ${descriptor.method} ${descriptor.path}`)
      }
      return { cancel() {}, response: Promise.resolve(value) }
    }
  }
  return {
    calls,
    gateway: createPaperclipWorkflowGateway({ bootstrapManager, managerDriver })
  }
}

test('creates a fixed Codex Agent and relies on the native assignment wakeup', async () => {
  const setup = fixture()
  const result = await setup.gateway.createAndRun({
    repoId: 'repo-7',
    toolId: 'codex',
    title: 'Repair login',
    description: 'Add regression coverage.',
    contextMode: 'indexed'
  })
  assert.deepEqual(result, {
    schemaVersion: 1,
    repoId: 'repo-7',
    companyId: 'company-1',
    projectId: 'project-1',
    agentId: 'agent-1',
    issueId: 'issue-1',
    status: 'todo',
    wakeupStatus: 'assignment_queued'
  })
  const requests = setup.calls.filter(([kind]) => kind === 'sidecar')
  assert.deepEqual(
    requests.map(([, method, requestPath]) => [method, requestPath]),
    [
      ['GET', '/companies/company-1/agents'],
      ['POST', '/companies/company-1/agents'],
      ['POST', '/companies/company-1/issues']
    ]
  )
  assert.equal(requests[1][3].adapterType, 'codex_local')
  assert.match(requests[2][3].description, /read-only context/u)
  assert.equal(Object.hasOwn(requests[2][3], 'command'), false)
})

test('reuses and resumes a paused fixed Claude Agent', async () => {
  const setup = fixture({
    existingAgent: {
      id: 'agent-claude',
      name: 'GitHave Claude',
      companyId: 'company-1',
      adapterType: 'claude_local',
      status: 'paused'
    }
  })
  const result = await setup.gateway.createAndRun({
    repoId: 'repo-7',
    toolId: 'claude',
    title: 'Review change',
    description: 'Return findings.',
    contextMode: 'repository'
  })
  assert.equal(result.agentId, 'agent-claude')
  const requests = setup.calls.filter(([kind]) => kind === 'sidecar')
  assert.deepEqual(
    requests.map(([, method, requestPath]) => [method, requestPath]),
    [
      ['GET', '/companies/company-1/agents'],
      ['POST', '/agents/agent-claude/resume?companyId=company-1'],
      ['POST', '/companies/company-1/issues']
    ]
  )
})

test('rejects arbitrary runtime and unknown fields before touching Paperclip', async () => {
  const setup = fixture()
  await assert.rejects(
    setup.gateway.createAndRun({
      repoId: 'repo-7',
      toolId: 'deepseek-harness',
      title: 'Task',
      description: 'Description',
      contextMode: 'repository'
    }),
    (error) => error?.code === 'AGENT_WORKFLOW_RUNTIME_UNSUPPORTED'
  )
  await assert.rejects(
    setup.gateway.createAndRun({
      repoId: 'repo-7',
      toolId: 'codex',
      title: 'Task',
      description: 'Description',
      contextMode: 'repository',
      executablePath: '/tmp/codex'
    }),
    (error) => error?.code === 'AGENT_WORKFLOW_INPUT_INVALID'
  )
  assert.deepEqual(setup.calls, [])
})
