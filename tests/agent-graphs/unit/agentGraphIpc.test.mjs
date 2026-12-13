import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AGENT_GRAPH_IPC_CHANNELS,
  registerAgentGraphIpc
} from '../../../src/main/agentGraphs/AgentGraphIpc.js'

test('guards all graph IPC handlers and removes them exactly once', async () => {
  const handlers = new Map()
  const removed = []
  const ipcMain = {
    handle(channel, handler) {
      handlers.set(channel, handler)
    },
    removeHandler(channel) {
      removed.push(channel)
    }
  }
  const service = {
    getForRepository: async (input) => input,
    save: async (input) => input,
    run: async (input) => input,
    importPlanPackage: async (input) => input,
    exportPlanPackage: async (input) => input,
    importWayfinderTickets: async (input) => input
  }
  const dispose = registerAgentGraphIpc({
    ipcMain,
    service,
    authorizeSender: (event) => event.allowed === true
  })
  assert.equal(handlers.size, 6)
  await assert.rejects(() => handlers.get(AGENT_GRAPH_IPC_CHANNELS.get)({ allowed: false }, {}), {
    code: 'AGENT_GRAPH_SENDER_INVALID'
  })
  assert.deepEqual(
    await handlers.get(AGENT_GRAPH_IPC_CHANNELS.run)(
      { allowed: true },
      { graphId: 'x', revision: 1 }
    ),
    { graphId: 'x', revision: 1 }
  )
  dispose()
  dispose()
  assert.deepEqual(removed.sort(), Object.values(AGENT_GRAPH_IPC_CHANNELS).sort())
})
