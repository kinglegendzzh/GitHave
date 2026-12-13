import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AGENT_WORKFLOW_IPC_CHANNELS,
  registerAgentWorkflowIpc
} from '../../../src/main/agentWorkflows/AgentWorkflowIpc.js'

test('registers two guarded channels and removes them idempotently', async () => {
  const handlers = new Map()
  const calls = []
  const dispose = registerAgentWorkflowIpc({
    ipcMain: {
      handle(channel, handler) {
        handlers.set(channel, handler)
      },
      removeHandler(channel) {
        handlers.delete(channel)
      }
    },
    authorizeSender: (event) => event.senderId === 7,
    service: {
      async snapshot() {
        calls.push(['snapshot'])
        return { tools: [] }
      },
      async createTask(input) {
        calls.push(['createTask', input])
        return { issueId: 'issue-1' }
      }
    }
  })
  assert.deepEqual([...handlers.keys()].sort(), Object.values(AGENT_WORKFLOW_IPC_CHANNELS).sort())
  await handlers.get(AGENT_WORKFLOW_IPC_CHANNELS.snapshot)({ senderId: 7 })
  await handlers.get(AGENT_WORKFLOW_IPC_CHANNELS.createTask)({ senderId: 7 }, { repoId: '7' })
  assert.deepEqual(calls.map(([operation]) => operation), ['snapshot', 'createTask'])
  await assert.rejects(
    handlers.get(AGENT_WORKFLOW_IPC_CHANNELS.snapshot)({ senderId: 8 }),
    (error) => error?.code === 'AGENT_WORKFLOW_SENDER_INVALID'
  )
  dispose()
  dispose()
  assert.equal(handlers.size, 0)
})
