import assert from 'node:assert/strict'
import test from 'node:test'
import { hasGovernedAdapter } from '../../../src/main/agentToolchains/AgentAssignmentReadiness.js'
import { createAgentCliAuthenticationProbe } from '../../../src/main/agentToolchains/AgentCliAuthenticationProbe.js'
import {
  createProviderReader,
  localModelNames
} from '../../../src/renderer/src/utils/agentProviderCoverage.js'
import {
  cloudProviders,
  embeddingProviders
} from '../../../src/renderer/src/service/modelProviderPresets.js'

test('Codex authentication requires unambiguous positive status even with exit zero', async () => {
  const cases = [
    ['Not logged in', 'required'],
    ['You are not logged in using ChatGPT', 'required'],
    ['Logged in using ChatGPT\nNot logged in', 'required'],
    ['Logged in using an unknown provider', 'required'],
    ['Logged in using an API key - Not logged in', 'required'],
    ['Logged in using an API key - ab…cd', 'authenticated'],
    ['Logged in', 'authenticated'],
    ['Logged in using ChatGPT\n', 'authenticated'],
    ['Logged in using an API key - fixture', 'authenticated']
  ]
  for (const [output, status] of cases) {
    const probe = createAgentCliAuthenticationProbe({
      platform: 'darwin',
      environment: { HOME: '/fixture' },
      execFileImpl: (_, _args, _options, callback) => callback(null, '', output)
    })
    const receipt = await probe.inspect({ toolId: 'codex', executablePath: '/fixture/codex' })
    assert.equal(receipt.status, status)
    if (status === 'required') assert.equal(receipt.evidenceDigest, null)
    assert.equal(JSON.stringify(receipt).includes(output.trim()), false)
  }
})

test('the runtime inventory never upgrades an installed tool or mismatched adapter into a governed assignment', () => {
  assert.equal(hasGovernedAdapter('codex', 'codex_local'), true)
  assert.equal(hasGovernedAdapter('claude', 'claude_local'), true)
  for (const id of ['opencode', 'pi', 'hermes', 'deepseek-harness']) {
    assert.equal(hasGovernedAdapter(id, id + '_local'), false)
  }
  assert.equal(hasGovernedAdapter('codex', 'claude_local'), false)
  assert.equal(hasGovernedAdapter('codex', null), false)
  assert.equal(hasGovernedAdapter('codex', 'constructor'), false)
})

test('only the latest provider request can populate the selected tool, including delayed failures', async () => {
  const requests = []
  const load = createProviderReader(
    (request) => new Promise((resolve, reject) => requests.push({ request, resolve, reject }))
  )
  const first = load({ resource: 'providers', app: 'codex', available: true })
  const second = load({ resource: 'providers', app: 'claude', available: true })
  const last = load({ resource: 'providers', app: 'opencode', available: true })
  assert.deepEqual(
    requests.map((x) => x.request),
    ['codex', 'claude', 'opencode'].map((app) => ({ resource: 'providers', app }))
  )
  requests[2].resolve({ resource: 'providers', result: [{ id: 'current' }] })
  assert.deepEqual(await last, {
    resource: 'providers',
    app: 'opencode',
    providers: [{ id: 'current' }],
    error: null
  })
  requests[1].reject(new Error('stale'))
  requests[0].resolve({ resource: 'providers', result: [{ id: 'stale' }] })
  assert.equal(await first, null)
  assert.equal(await second, null)
})

test('provider inventory is independent of unrelated reads and fails closed on malformed replies', async () => {
  const load = createProviderReader(async ({ resource, app }) => {
    if (resource === 'providers') return { resource, result: [] }
    assert.equal(app, null)
    if (resource === 'skills') throw new Error('fail')
    return { resource: 'providers', result: [] }
  })
  assert.equal(
    (await load({ resource: 'skills', app: 'pi', available: true })).error,
    'CC_SWITCH_CORE_READ_FAILED'
  )
  assert.equal((await load({ resource: 'providers', app: 'pi', available: true })).error, null)
  assert.equal(
    (await load({ resource: 'mcp', app: 'pi', available: true })).error,
    'CC_SWITCH_MANAGER_PROTOCOL_INVALID'
  )
  assert.equal(
    (await load({ resource: 'providers', app: 'pi', available: false })).error,
    'CC_SWITCH_CORE_UNAVAILABLE'
  )
})

test('incomplete or ambiguous configuration IDs cannot create actionable rows', async () => {
  for (const result of [[null], [{}], [{ id: 'a' }, { id: 'a' }], [{ id: ' ' }]]) {
    const load = createProviderReader(async ({ resource }) => ({ resource, result }))
    const state = await load({ resource: 'providers', app: 'codex', available: true })
    assert.equal(state.error, 'CC_SWITCH_MANAGER_PROTOCOL_INVALID')
    assert.equal(state.providers, undefined)
  }
  const load = createProviderReader(async ({ resource }) => ({
    resource,
    result: ['snapshot-test.sql']
  }))
  const state = await load({ resource: 'snapshots', app: 'codex', available: true })
  assert.deepEqual(state.snapshots, ['snapshot-test.sql'])
})

test('model names come from the shared presets or an explicit local inventory', () => {
  for (const [id, provider] of Object.entries(embeddingProviders)) {
    assert.ok(cloudProviders[id])
    assert.ok(provider.models.length)
  }
  assert.ok(cloudProviders.anthropic.models.length)
  assert.ok(cloudProviders.deepseek.models.length)
  assert.deepEqual(localModelNames([{ name: 'qwen:1', id: 'unneeded' }, { name: 'qwen:1' }]), [
    'qwen:1'
  ])
  assert.equal(localModelNames([{ id: 'invalid' }]), null)
  assert.equal(localModelNames(null), null)
  assert.deepEqual(localModelNames([]), [])
})
