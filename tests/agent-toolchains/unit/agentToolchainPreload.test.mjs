import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const { CHANNELS, createAgentToolchainsApi } = require(
  path.join(repositoryRoot, 'src/preload/agentToolchains.js')
)

function fixture() {
  const invokes = []
  const listeners = new Map()
  const ipcRenderer = {
    async invoke(channel, input) {
      invokes.push([channel, input])
      return channel === CHANNELS.list ? { schemaVersion: 1, tools: [] } : { ok: true }
    },
    on(channel, listener) {
      listeners.set(channel, listener)
    },
    removeListener(channel, listener) {
      if (listeners.get(channel) === listener) listeners.delete(channel)
    }
  }
  return { api: createAgentToolchainsApi(ipcRenderer), invokes, listeners }
}

test('exposes only fixed list, tool mutations, CC Switch reads and disposable progress methods', async () => {
  const setup = fixture()
  assert.deepEqual(Object.keys(setup.api).sort(), [
    'list',
    'mutate',
    'mutateCcSwitch',
    'onProgress',
    'readCcSwitch'
  ])
  const list = await setup.api.list()
  assert.equal(Object.isFrozen(list), true)
  await setup.api.mutate({
    toolId: 'codex',
    action: 'verify',
    channelId: 'stable',
    confirmation: null
  })
  await setup.api.readCcSwitch({ resource: 'providers', app: 'codex' })
  await setup.api.mutateCcSwitch({
    action: 'provider.switch',
    app: 'codex',
    id: 'provider-1',
    enabled: null,
    confirmation: null
  })
  assert.deepEqual(
    setup.invokes.map((entry) => entry[0]),
    [CHANNELS.list, CHANNELS.mutate, CHANNELS.readCcSwitch, CHANNELS.mutateCcSwitch]
  )
  await assert.rejects(
    setup.api.mutate({ toolId: 'codex', action: 'shell.exec' }),
    (error) => error?.code === 'INVALID_AGENT_TOOLCHAIN_SURFACE'
  )
  await assert.rejects(
    setup.api.mutateCcSwitch({
      action: 'shell.exec',
      app: null,
      id: null,
      enabled: null,
      confirmation: null
    }),
    (error) => error?.code === 'INVALID_AGENT_TOOLCHAIN_SURFACE'
  )
})

test('validates progress before delivery and cleanup removes only its listener', () => {
  const setup = fixture()
  const events = []
  const dispose = setup.api.onProgress((value) => events.push(value))
  const receive = setup.listeners.get(CHANNELS.progress)
  receive(
    {},
    {
      schemaVersion: 1,
      operationId: 'codex:verify',
      toolId: 'codex',
      action: 'verify',
      phase: 'started'
    }
  )
  receive({}, { schemaVersion: 1, operationId: 'bad', phase: 'started' })
  assert.equal(events.length, 1)
  assert.equal(Object.isFrozen(events[0]), true)
  dispose()
  dispose()
  assert.equal(setup.listeners.has(CHANNELS.progress), false)
})
