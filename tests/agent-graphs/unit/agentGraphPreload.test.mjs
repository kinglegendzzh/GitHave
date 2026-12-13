import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { CHANNELS, createAgentGraphsApi } = require('../../../src/preload/agentGraphs.js')

test('preload exposes only bounded graph operations and rejects executable fields', async () => {
  const calls = []
  const api = createAgentGraphsApi({
    async invoke(channel, input) {
      calls.push({ channel, input })
      return input
    }
  })
  assert.deepEqual(await api.get({ repoId: 'repo-1' }), { repoId: 'repo-1' })
  assert.deepEqual(await api.run({ graphId: 'graph-1', revision: 1 }), {
    graphId: 'graph-1',
    revision: 1
  })
  assert.deepEqual(
    calls.map((call) => call.channel),
    [CHANNELS.get, CHANNELS.run]
  )
  await assert.rejects(() => api.run({ graphId: 'graph-1', revision: 1, command: 'whoami' }), {
    code: 'INVALID_AGENT_GRAPH_SURFACE'
  })
})
