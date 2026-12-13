import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AGENT_TOOLCHAIN_IPC_CHANNELS,
  registerAgentToolchainIpc
} from '../../../src/main/agentToolchains/AgentToolchainIpc.js'

function fixture() {
  const handlers = new Map()
  const removed = []
  const ipcMain = {
    handle(channel, handler) {
      assert.equal(handlers.has(channel), false)
      handlers.set(channel, handler)
    },
    removeHandler(channel) {
      handlers.delete(channel)
      removed.push(channel)
    }
  }
  const calls = []
  const controller = {
    async list() {
      calls.push(['list'])
      return { tools: [] }
    },
    async mutate(input) {
      calls.push(['mutate', input])
      return { result: true }
    },
    async readCcSwitch(input) {
      calls.push(['read', input])
      return { result: true }
    },
    async mutateCcSwitch(input) {
      calls.push(['cc-switch-mutate', input])
      return { result: true }
    }
  }
  const dispose = registerAgentToolchainIpc({
    ipcMain,
    controller,
    authorizeSender: (event) => event.senderId === 7
  })
  return { handlers, removed, calls, dispose }
}

test('registers exactly four guarded request channels and disposes them once', async () => {
  const setup = fixture()
  assert.deepEqual(
    [...setup.handlers.keys()].sort(),
    [
      AGENT_TOOLCHAIN_IPC_CHANNELS.list,
      AGENT_TOOLCHAIN_IPC_CHANNELS.mutate,
      AGENT_TOOLCHAIN_IPC_CHANNELS.readCcSwitch,
      AGENT_TOOLCHAIN_IPC_CHANNELS.mutateCcSwitch
    ].sort()
  )
  await setup.handlers.get(AGENT_TOOLCHAIN_IPC_CHANNELS.list)({ senderId: 7 })
  await setup.handlers.get(AGENT_TOOLCHAIN_IPC_CHANNELS.mutate)(
    { senderId: 7 },
    { toolId: 'codex' }
  )
  await setup.handlers.get(AGENT_TOOLCHAIN_IPC_CHANNELS.mutateCcSwitch)(
    { senderId: 7 },
    { action: 'snapshot.create' }
  )
  assert.deepEqual(
    setup.calls.map((entry) => entry[0]),
    ['list', 'mutate', 'cc-switch-mutate']
  )
  await assert.rejects(
    setup.handlers.get(AGENT_TOOLCHAIN_IPC_CHANNELS.list)({ senderId: 8 }),
    (error) => error?.code === 'AGENT_TOOLCHAIN_IPC_SENDER_INVALID'
  )
  setup.dispose()
  setup.dispose()
  assert.equal(setup.handlers.size, 0)
  assert.equal(setup.removed.length, 4)
})
