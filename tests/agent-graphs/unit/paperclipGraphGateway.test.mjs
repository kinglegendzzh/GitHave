import assert from 'node:assert/strict'
import test from 'node:test'

import { createPaperclipGraphGateway } from '../../../src/main/agentGraphs/PaperclipGraphGateway.js'

test('maps each session node to an isolated issue and native blocker wake chain', async () => {
  const requests = []
  let issueNumber = 0
  const gateway = createPaperclipGraphGateway({
    bootstrapManager: {
      ensureRepository: async () => ({
        status: 'ready',
        companyId: 'company-1',
        projectId: 'project-1'
      })
    },
    managerDriver: {
      requestSidecar(request) {
        requests.push(request)
        let response
        if (request.method === 'GET') {
          response = [
            {
              id: 'agent-codex',
              companyId: 'company-1',
              name: 'GitHave Codex',
              adapterType: 'codex_local',
              status: 'idle'
            },
            {
              id: 'agent-claude',
              companyId: 'company-1',
              name: 'GitHave Claude',
              adapterType: 'claude_local',
              status: 'idle'
            }
          ]
        } else {
          issueNumber += 1
          response = {
            id: `issue-${issueNumber}`,
            status: request.body.status
          }
        }
        return { cancel() {}, response: Promise.resolve(response) }
      }
    }
  })
  const result = await gateway.runGraph({
    schemaVersion: 1,
    graphId: 'graph-1',
    repoId: 'repo-1',
    revision: 3,
    nodes: [
      {
        nodeId: 'research',
        kind: 'session',
        toolId: 'codex',
        title: 'Research',
        instruction: 'Find evidence.',
        contextMode: 'repository',
        position: { x: 0, y: 0 }
      },
      {
        nodeId: 'deliver',
        kind: 'session',
        toolId: 'claude',
        title: 'Deliver',
        instruction: 'Build it.',
        contextMode: 'repository',
        position: { x: 300, y: 0 }
      }
    ],
    edges: [
      {
        edgeId: 'edge-1',
        sourceNodeId: 'research',
        targetNodeId: 'deliver',
        type: 'evidence'
      }
    ],
    viewport: { x: 0, y: 0, zoom: 1 }
  })
  const creates = requests.filter((request) => request.path.endsWith('/issues'))
  assert.equal(creates.length, 2)
  assert.deepEqual(creates[0].body.blockedByIssueIds, [])
  assert.equal(creates[0].body.status, 'todo')
  assert.deepEqual(creates[1].body.blockedByIssueIds, ['issue-1'])
  assert.equal(creates[1].body.status, 'blocked')
  assert.match(creates[1].body.description, /evidence: upstream session research/)
  assert.deepEqual(
    result.nodes.map((node) => node.issueId),
    ['issue-1', 'issue-2']
  )
  assert.equal(
    requests.some((request) => request.path.includes('/wakeup')),
    false
  )
})

test('manual mode creates claimable unassigned issues without provisioning agents', async () => {
  const requests = []
  const gateway = createPaperclipGraphGateway({
    bootstrapManager: {
      ensureRepository: async () => ({
        status: 'ready',
        companyId: 'company-1',
        projectId: 'project-1'
      })
    },
    managerDriver: {
      requestSidecar(request) {
        requests.push(request)
        return {
          cancel() {},
          response: Promise.resolve({ id: 'issue-manual', status: request.body.status })
        }
      }
    }
  })
  const result = await gateway.runGraph({
    schemaVersion: 2,
    graphId: 'graph-manual',
    repoId: 'repo-1',
    revision: 1,
    executionMode: 'manual',
    nodes: [
      {
        nodeId: 'research',
        kind: 'session',
        toolId: 'codex',
        title: 'Research',
        instruction: 'Find evidence.',
        contextMode: 'repository',
        nodeType: 'research',
        stage: 'discovery',
        skillRefs: ['web-research'],
        position: { x: 0, y: 0 }
      }
    ],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].path.endsWith('/issues'), true)
  assert.equal(requests[0].body.status, 'backlog')
  assert.equal(Object.hasOwn(requests[0].body, 'assigneeAgentId'), false)
  assert.equal(result.status, 'waiting_for_claim')
  assert.equal(result.nodes[0].agentId, null)
  assert.equal(result.nodes[0].dependencyState, 'claimable')
})
