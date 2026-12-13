import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const registryPath = path.join(repositoryRoot, 'src/main/agentToolchains/LockedToolRegistry.js')
const projectorPath = path.join(
  repositoryRoot,
  'src/main/agentToolchains/ToolchainStatusProjector.js'
)

const [registryModule, projectorModule] = await Promise.all([
  import(pathToFileURL(registryPath).href),
  import(pathToFileURL(projectorPath).href)
])
const registry = registryModule.loadLockedToolRegistry({ repositoryRoot })
const { projectToolchainStatus } = projectorModule

function facts(overrides = {}) {
  return {
    adapterStatus: 'available',
    runtimeStatus: 'installed',
    authStatus: 'authenticated',
    healthStatus: 'ready',
    updateStatus: 'current',
    installedReceiptDigest: 'a'.repeat(64),
    observedReceiptDigest: 'a'.repeat(64),
    activeLeaseCount: 0,
    ...overrides
  }
}

test('projects five independent dimensions and a deterministic ready action set', () => {
  const status = projectToolchainStatus(registry, {
    toolId: 'codex',
    platformId: 'darwin-arm64',
    facts: facts()
  })
  assert.equal(status.ready, true)
  assert.deepEqual(status.dimensions, {
    adapterStatus: 'available',
    runtimeStatus: 'installed',
    authStatus: 'authenticated',
    healthStatus: 'ready',
    updateStatus: 'current'
  })
  assert.deepEqual(status.allowedActions, ['verify', 'uninstall_preserve_data', 'purge'])
  assert.equal(Object.isFrozen(status), true)
})

test('receipt drift fails closed as repair_required and never remains ready', () => {
  const status = projectToolchainStatus(registry, {
    toolId: 'codex',
    platformId: 'darwin-arm64',
    facts: facts({ observedReceiptDigest: 'b'.repeat(64) })
  })
  assert.equal(status.ready, false)
  assert.deepEqual(status.dimensions, {
    adapterStatus: 'available',
    runtimeStatus: 'repair_required',
    authStatus: 'authenticated',
    healthStatus: 'failed',
    updateStatus: 'blocked'
  })
  assert.deepEqual(status.allowedActions, ['repair', 'uninstall_preserve_data', 'purge'])
  assert.equal(status.reasonCode, 'toolchain.receipt_drift')
})

test('active leases block mutation while preserving verification', () => {
  const status = projectToolchainStatus(registry, {
    toolId: 'codex',
    platformId: 'darwin-arm64',
    facts: facts({ updateStatus: 'available', activeLeaseCount: 2 })
  })
  assert.equal(status.ready, true)
  assert.deepEqual(status.allowedActions, ['verify'])
  assert.equal(status.reasonCode, 'toolchain.in_use')
})

test('unsupported and unknown status cannot advertise install or readiness', () => {
  const status = projectToolchainStatus(registry, {
    toolId: 'hermes',
    platformId: 'darwin-arm64',
    facts: facts({
      runtimeStatus: 'absent',
      authStatus: 'unknown',
      healthStatus: 'unchecked',
      updateStatus: 'unknown',
      installedReceiptDigest: null,
      observedReceiptDigest: null
    })
  })
  assert.equal(status.ready, false)
  assert.deepEqual(status.allowedActions, [])
  assert.equal(status.reasonCode, 'toolchain.unsupported')
})

test('rejects unknown fields and impossible digest or state values', () => {
  const invalidFacts = [
    facts({ extra: true }),
    facts({ runtimeStatus: 'magical' }),
    facts({ activeLeaseCount: -1 }),
    facts({ installedReceiptDigest: 'short' }),
    facts({ installedReceiptDigest: null, observedReceiptDigest: 'a'.repeat(64) })
  ]
  for (const candidate of invalidFacts) {
    assert.throws(
      () =>
        projectToolchainStatus(registry, {
          toolId: 'codex',
          platformId: 'darwin-arm64',
          facts: candidate
        }),
      (error) => error?.code === 'TOOLCHAIN_STATUS_INVALID'
    )
  }
})
