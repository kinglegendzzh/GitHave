import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { createAgentToolchainController } from '../../../src/main/agentToolchains/AgentToolchainController.js'
import { loadLockedToolRegistry } from '../../../src/main/agentToolchains/LockedToolRegistry.js'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const registry = loadLockedToolRegistry({ repositoryRoot })

function facts(runtimeStatus = 'absent') {
  return {
    adapterStatus: 'available',
    runtimeStatus,
    authStatus: runtimeStatus === 'absent' ? 'unknown' : 'authenticated',
    healthStatus: runtimeStatus === 'absent' ? 'unchecked' : 'ready',
    updateStatus: runtimeStatus === 'absent' ? 'unknown' : 'current',
    installedReceiptDigest: null,
    observedReceiptDigest: null,
    activeLeaseCount: 0
  }
}

function metadata(toolId) {
  return {
    version: toolId === 'cc-switch' ? '1.0.0' : null,
    license: toolId === 'cc-switch' ? 'MIT' : null,
    diskBytes: null,
    lastVerifiedAt: null,
    authority: toolId === 'cc-switch' ? 'cc_switch_core' : 'managed_private'
  }
}

function fixture(overrides = {}) {
  const events = []
  const observations = new Map()
  const manager = {
    snapshot: () => ({ status: 'running', generation: 7 }),
    async request(operation, payload) {
      return { generation: 7, result: { operation, payload } }
    },
    async mutate(operation, payload) {
      return {
        generation: 8,
        result: { operation, payload },
        rollbackSnapshotId: 'snapshot-before.sql'
      }
    }
  }
  const controller = createAgentToolchainController({
    registry,
    async factsProvider(toolId) {
      return (
        observations.get(toolId) ?? {
          facts: facts(toolId === 'paperclip' || toolId === 'cc-switch' ? 'embedded' : 'absent'),
          metadata: metadata(toolId)
        }
      )
    },
    actionHandlers: overrides.actionHandlers ?? {
      async verify(input) {
        return { verified: input.toolId }
      }
    },
    ccSwitchManager: manager,
    onProgress: (event) => events.push(event)
  })
  return { controller, events, observations }
}

test('lists all eight tools with five projected readiness dimensions and no command authority', async () => {
  const { controller } = fixture()
  const result = await controller.list()
  assert.deepEqual(
    result.tools.map((tool) => tool.toolId),
    ['paperclip', 'cc-switch', 'codex', 'claude', 'opencode', 'pi', 'hermes', 'deepseek-harness']
  )
  assert.equal(result.tools[0].ready, true)
  assert.equal(result.tools[2].ready, false)
  assert.equal(result.tools[7].reasonCode, 'toolchain.runtime_absent')
  assert.deepEqual(result.tools[7].allowedActions, ['install'])
  assert.deepEqual(Object.keys(result.tools[0].dimensions).sort(), [
    'adapterStatus',
    'authStatus',
    'healthStatus',
    'runtimeStatus',
    'updateStatus'
  ])
  assert.equal(JSON.stringify(result).includes('command'), false)
  assert.equal(JSON.stringify(result).includes('/Users/'), false)
})

test('allows only a status-projected fixed action and emits bounded lifecycle progress', async () => {
  const setup = fixture()
  const result = await setup.controller.mutate({
    toolId: 'paperclip',
    action: 'verify',
    channelId: 'stable',
    confirmation: null
  })
  assert.deepEqual(result.result, { verified: 'paperclip' })
  assert.deepEqual(
    setup.events.map((entry) => entry.phase),
    ['started', 'completed']
  )
  await assert.rejects(
    setup.controller.mutate({
      toolId: 'deepseek-harness',
      action: 'login',
      channelId: 'stable',
      confirmation: null
    }),
    (error) => error?.code === 'AGENT_TOOLCHAIN_ACTION_FORBIDDEN'
  )
  await assert.rejects(
    setup.controller.mutate({
      toolId: 'paperclip',
      action: 'shell.exec',
      channelId: 'stable',
      confirmation: null
    }),
    (error) => error?.code === 'AGENT_TOOLCHAIN_INPUT_INVALID'
  )
})

test('maps a closed CC Switch resource name to a fixed sidecar read operation', async () => {
  const { controller } = fixture()
  const result = await controller.readCcSwitch({ resource: 'providers', app: 'codex' })
  assert.equal(result.result.operation, 'providers.list')
  assert.deepEqual(result.result.payload, { app: 'codex' })
  assert.equal(result.manager.status, 'running')
  await assert.rejects(
    controller.readCcSwitch({ resource: 'shell', app: null }),
    (error) => error?.code === 'AGENT_TOOLCHAIN_INPUT_INVALID'
  )
  await assert.rejects(
    controller.readCcSwitch({ resource: 'providers', app: null }),
    (error) => error?.code === 'AGENT_TOOLCHAIN_INPUT_INVALID'
  )
})

test('maps only fixed CC Switch mutations and requires exact destructive confirmation', async () => {
  const { controller } = fixture()
  const switched = await controller.mutateCcSwitch({
    action: 'provider.switch',
    app: 'codex',
    id: 'provider-1',
    enabled: null,
    confirmation: null
  })
  assert.equal(switched.result.operation, 'providers.switch')
  assert.deepEqual(switched.result.payload, { app: 'codex', id: 'provider-1' })
  assert.equal(switched.rollbackSnapshotId, 'snapshot-before.sql')

  await assert.rejects(
    controller.mutateCcSwitch({
      action: 'provider.delete',
      app: 'codex',
      id: 'provider-1',
      enabled: null,
      confirmation: null
    }),
    (error) => error?.code === 'AGENT_TOOLCHAIN_CONFIRMATION_REQUIRED'
  )
  const removed = await controller.mutateCcSwitch({
    action: 'provider.delete',
    app: 'codex',
    id: 'provider-1',
    enabled: null,
    confirmation: 'DELETE_PROVIDER:codex:provider-1'
  })
  assert.equal(removed.result.operation, 'providers.delete')

  await assert.rejects(
    controller.mutateCcSwitch({
      action: 'shell.exec',
      app: null,
      id: null,
      enabled: null,
      confirmation: null
    }),
    (error) => error?.code === 'AGENT_TOOLCHAIN_INPUT_INVALID'
  )
})
