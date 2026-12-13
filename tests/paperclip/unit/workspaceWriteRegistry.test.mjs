import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const modulePath = path.join(repositoryRoot, 'src/main/paperclip/WorkspaceWriteRegistry.js')

assert.equal(
  fs.existsSync(modulePath),
  true,
  'P6-05 RED: WorkspaceWriteRegistry.js must implement the adjacent GREEN'
)

const { WorkspaceWriteRegistry } = require(modulePath)

function binding(overrides = {}) {
  return {
    workspaceId: 'workspace-a',
    ownerId: 'owner-a',
    epoch: 7,
    ...overrides
  }
}

function writer(overrides = {}) {
  return {
    ...binding(),
    writerId: 'writer-a',
    processTreeId: 'process-tree-a',
    ...overrides
  }
}

function hasCode(code) {
  return (error) => error?.code === code && !/workspace-a|owner-a|writer-a|process-tree-a/.test(error.message)
}

test('registers exact owner/epoch writers and releases leases idempotently', () => {
  const registry = new WorkspaceWriteRegistry()
  registry.bindWorkspace(binding())
  const lease = registry.registerWriter(writer())
  assert.equal(Object.isFrozen(lease), true)
  assert.deepEqual(registry.inspect(binding()), {
    activeWriterCount: 1,
    barrierState: 'open',
    epoch: 7,
    unmanagedMutationSequence: 0,
    workspaceId: 'workspace-a'
  })
  assert.equal(lease.release(), true)
  assert.equal(lease.release(), false)
  assert.equal(registry.inspect(binding()).activeWriterCount, 0)
})

test('rejects owner, epoch, duplicate writer, and rebind drift', () => {
  const registry = new WorkspaceWriteRegistry()
  registry.bindWorkspace(binding())
  registry.registerWriter(writer())
  assert.throws(
    () => registry.registerWriter(writer({ ownerId: 'owner-b', writerId: 'writer-b' })),
    hasCode('WORKSPACE_WRITE_OWNER_MISMATCH')
  )
  assert.throws(
    () => registry.registerWriter(writer({ epoch: 8, writerId: 'writer-b' })),
    hasCode('WORKSPACE_WRITE_EPOCH_MISMATCH')
  )
  assert.throws(() => registry.registerWriter(writer()), hasCode('WORKSPACE_WRITER_DUPLICATE'))
  assert.throws(
    () => registry.bindWorkspace(binding({ epoch: 8 })),
    hasCode('WORKSPACE_BINDING_BUSY')
  )
})

test('atomically blocks new writers and resolves only after active writers exit', async () => {
  const registry = new WorkspaceWriteRegistry()
  registry.bindWorkspace(binding())
  const first = registry.registerWriter(writer())
  const pendingBarrier = registry.acquireBarrier({ ...binding(), timeoutMs: 250 })
  assert.equal(registry.inspect(binding()).barrierState, 'snapshot_pending')
  assert.throws(
    () => registry.registerWriter(writer({ writerId: 'writer-b' })),
    hasCode('WORKSPACE_WRITE_BLOCKED')
  )
  let resolved = false
  void pendingBarrier.then(() => { resolved = true })
  await Promise.resolve()
  assert.equal(resolved, false)
  first.release()
  const barrier = await pendingBarrier
  assert.equal(Object.isFrozen(barrier), true)
  assert.deepEqual(barrier.inspect(), {
    epoch: 7,
    state: 'held',
    unmanagedMutation: false,
    workspaceId: 'workspace-a'
  })
  assert.equal(barrier.release(), true)
  assert.equal(barrier.release(), false)
  assert.equal(registry.inspect(binding()).barrierState, 'open')
})

test('records unmanaged mutation against the held barrier without treating it as a writer', async () => {
  const registry = new WorkspaceWriteRegistry()
  registry.bindWorkspace(binding())
  const barrier = await registry.acquireBarrier({ ...binding(), timeoutMs: 250 })
  assert.deepEqual(registry.notifyUnmanagedMutation(binding()), {
    accepted: true,
    unmanagedMutationSequence: 1
  })
  assert.equal(barrier.inspect().unmanagedMutation, true)
  assert.equal(registry.inspect(binding()).activeWriterCount, 0)
  assert.throws(
    () => registry.notifyUnmanagedMutation(binding({ epoch: 8 })),
    hasCode('WORKSPACE_WRITE_EPOCH_MISMATCH')
  )
  barrier.release()
})

test('times out writer drain, releases the fence, and permits a later writer', async () => {
  const registry = new WorkspaceWriteRegistry()
  registry.bindWorkspace(binding())
  const active = registry.registerWriter(writer())
  await assert.rejects(
    registry.acquireBarrier({ ...binding(), timeoutMs: 15 }),
    hasCode('WORKSPACE_WRITER_DRAIN_TIMEOUT')
  )
  assert.equal(registry.inspect(binding()).barrierState, 'open')
  const next = registry.registerWriter(writer({ writerId: 'writer-b' }))
  assert.equal(next.release(), true)
  assert.equal(active.release(), true)
})
