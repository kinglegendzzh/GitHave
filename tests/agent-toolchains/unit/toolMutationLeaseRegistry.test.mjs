import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/agentToolchains/ToolMutationLeaseRegistry.js'
)
const { createToolMutationLeaseRegistry } = await import(pathToFileURL(implementationPath).href)

test('blocks same-tool mutation while a run lease exists and permits cross-tool work', () => {
  const registry = createToolMutationLeaseRegistry({ allowedToolIds: ['codex', 'claude'] })
  const runLease = registry.acquireRunLease({
    toolId: 'codex',
    version: '1.2.3',
    ownerId: 'task-1'
  })
  assert.throws(
    () => registry.acquireMutationLease({ toolId: 'codex', action: 'update', ownerId: 'ui-1' }),
    (error) => error?.code === 'TOOLCHAIN_IN_USE'
  )
  const other = registry.acquireMutationLease({
    toolId: 'claude',
    action: 'install',
    ownerId: 'ui-2'
  })
  assert.equal(other.release(), true)
  assert.equal(runLease.release(), true)
  assert.equal(runLease.release(), false)
  const mutation = registry.acquireMutationLease({
    toolId: 'codex',
    action: 'update',
    ownerId: 'ui-1'
  })
  assert.equal(mutation.release(), true)
})

test('blocks runs and second mutations while mutation authority is held', () => {
  const registry = createToolMutationLeaseRegistry({ allowedToolIds: ['codex'] })
  const mutation = registry.acquireMutationLease({
    toolId: 'codex',
    action: 'uninstall',
    ownerId: 'ui-1'
  })
  assert.throws(
    () => registry.acquireRunLease({ toolId: 'codex', version: '1.2.3', ownerId: 'task-1' }),
    (error) => error?.code === 'TOOLCHAIN_IN_USE'
  )
  assert.throws(
    () => registry.acquireMutationLease({ toolId: 'codex', action: 'repair', ownerId: 'ui-2' }),
    (error) => error?.code === 'TOOLCHAIN_IN_USE'
  )
  assert.deepEqual(registry.inspect('codex'), {
    runLeaseCount: 0,
    mutation: { action: 'uninstall', ownerId: 'ui-1' }
  })
  mutation.release()
})

test('rejects unknown tools, versions, actions, owners and fields', () => {
  const registry = createToolMutationLeaseRegistry({ allowedToolIds: ['codex'] })
  const invalid = [
    () => registry.acquireRunLease({ toolId: 'unknown', version: '1.2.3', ownerId: 'task-1' }),
    () => registry.acquireRunLease({ toolId: 'codex', version: 'latest', ownerId: 'task-1' }),
    () => registry.acquireRunLease({ toolId: 'codex', version: '1.2.3', ownerId: '../task' }),
    () =>
      registry.acquireRunLease({
        toolId: 'codex',
        version: '1.2.3',
        ownerId: 'task-1',
        extra: true
      }),
    () => registry.acquireMutationLease({ toolId: 'codex', action: 'delete_all', ownerId: 'ui-1' })
  ]
  for (const candidate of invalid) {
    assert.throws(candidate, (error) => error?.code === 'TOOLCHAIN_LEASE_INVALID')
  }
})
