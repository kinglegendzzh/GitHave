import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/MutatingOperationBarrier.js'
)
const catalogPath = path.join(repositoryRoot, 'config/paperclip-transport-operations.json')
const sidecarGuardPath = path.join(
  repositoryRoot,
  `.paperclip-dist/darwin-${process.arch}/runtime/server/dist/embedded-guard.js`
)
const sidecarHandlersPath = path.join(
  repositoryRoot,
  `.paperclip-dist/darwin-${process.arch}/runtime/server/dist/embedded-operation-handlers.js`
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-00B must provide src/main/paperclip/MutatingOperationBarrier.js'
)

const { createMutatingOperationBarrier } = await import(pathToFileURL(implementationPath).href)
const { createSidecarMutationGate } = await import(pathToFileURL(sidecarGuardPath).href)
const { EMBEDDED_OPERATION_HANDLERS } = await import(pathToFileURL(sidecarHandlersPath).href)
const operationCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

function sidecarOperations() {
  return Object.fromEntries(
    operationCatalog.operations.map((operation) => [
      operation.operationId,
      { sideEffect: operation.sideEffect === 'mutating' ? 'mutating' : 'read' }
    ])
  )
}

function recordingSidecarGate(actualGate, calls) {
  return {
    close(identity) {
      calls.push({ identity: structuredClone(identity), method: 'close' })
      return actualGate.close(identity)
    },
    run(request) {
      return actualGate.run(request)
    },
    waitForDrain(identity) {
      calls.push({ identity: structuredClone(identity), method: 'waitForDrain' })
      return actualGate.waitForDrain(identity)
    }
  }
}

function createHarness(sidecarOverride) {
  const sidecarCalls = []
  const actualSidecar = createSidecarMutationGate({ operations: sidecarOperations() })
  const sidecarGate = sidecarOverride ?? recordingSidecarGate(actualSidecar, sidecarCalls)
  const barrier = createMutatingOperationBarrier({
    operationCatalog,
    sidecarGate
  })
  return { actualSidecar, barrier, sidecarCalls, sidecarGate }
}

test('derives exact mutating callsite and Sidecar handler coverage from the locked catalog', () => {
  const { barrier } = createHarness()
  const catalogCoverage = operationCatalog.operations.map((operation) => ({
    capabilityMethod: operation.capabilityMethod,
    operationId: operation.operationId,
    sideEffect: operation.sideEffect,
    sourceAnchorId: operation.sourceAnchorId
  }))
  const handlerCoverage = EMBEDDED_OPERATION_HANDLERS.map((handler) => ({
    capabilityMethod: handler.capabilityMethod,
    operationId: handler.operationId,
    sourceAnchorId: handler.sourceAnchorId
  }))

  assert.deepEqual(
    handlerCoverage,
    catalogCoverage.map((operation) => ({
      capabilityMethod: operation.capabilityMethod,
      operationId: operation.operationId,
      sourceAnchorId: operation.sourceAnchorId
    }))
  )
  assert.deepEqual(barrier.operationCoverage(), catalogCoverage)
  assert.deepEqual(
    barrier.mutatingOperationIds,
    catalogCoverage
      .filter((operation) => operation.sideEffect === 'mutating')
      .map((operation) => operation.operationId)
  )
  assert.deepEqual(barrier.mutatingOperationIds, [
    'paperclip.embedded.issues.create.v2',
    'paperclip.embedded.issues.update.v2',
    'paperclip.embedded.issues.comments.add.v2',
    'paperclip.embedded.approvals.approve.v2',
    'paperclip.embedded.approvals.reject.v2',
    'paperclip.embedded.boardchat.open.v2',
    'paperclip.embedded.terminal.open.v2'
  ])
})

test('closes every mutating Main and Sidecar entry before draining both gates', async () => {
  const { actualSidecar, barrier, sidecarCalls } = createHarness()
  const mainMutation = deferred()
  const sidecarMutation = deferred()
  const mainPending = barrier.runMain(
    'paperclip.embedded.issues.update.v2',
    () => mainMutation.promise
  )
  const sidecarPending = actualSidecar.run({
    handler: () => sidecarMutation.promise,
    operationId: 'paperclip.embedded.terminal.open.v2',
    surface: 'terminal-upgrade'
  })

  const quiescePending = barrier.quiesce({
    attemptId: 'attempt-a',
    epoch: 7,
    timeoutMs: 5_000
  })
  await Promise.resolve()
  const expectedIdentity = {
    attemptId: 'attempt-a',
    barrierId: 'mutating-operation-epoch:7',
    epoch: 7
  }
  assert.deepEqual(sidecarCalls, [
    { identity: expectedIdentity, method: 'close' },
    { identity: expectedIdentity, method: 'waitForDrain' }
  ])
  assert.deepEqual(barrier.snapshot(), {
    activeMainMutations: 1,
    attemptId: 'attempt-a',
    epoch: 7,
    state: 'draining'
  })

  await assert.rejects(
    barrier.runMain('paperclip.embedded.issues.update.v2', async () => 'late-main'),
    (error) => error?.code === 'MUTATION_GATE_CLOSED'
  )
  await assert.rejects(
    actualSidecar.run({
      handler: async () => 'late-sidecar',
      operationId: 'paperclip.embedded.terminal.open.v2',
      surface: 'terminal-upgrade'
    }),
    (error) => error?.code === 'MUTATION_GATE_CLOSED'
  )
  assert.equal(
    await barrier.runMain('paperclip.embedded.companies.list.v2', async () => 'health'),
    'health'
  )
  assert.equal(
    await actualSidecar.run({
      handler: async () => 'read',
      operationId: 'paperclip.embedded.companies.list.v2',
      surface: 'http'
    }),
    'read'
  )

  mainMutation.resolve('main-done')
  sidecarMutation.resolve('sidecar-done')
  assert.equal(await mainPending, 'main-done')
  assert.equal(await sidecarPending, 'sidecar-done')
  assert.deepEqual(await quiescePending, {
    activeMainMutations: 0,
    attemptId: 'attempt-a',
    epoch: 7,
    state: 'drained'
  })
})

test('times out fail-closed and ignores a late completion from the closed epoch', async () => {
  const { barrier } = createHarness()
  const lateMutation = deferred()
  const pending = barrier.runMain('paperclip.embedded.issues.update.v2', () => lateMutation.promise)

  await assert.rejects(
    barrier.quiesce({ attemptId: 'attempt-timeout', epoch: 8, timeoutMs: 20 }),
    (error) => error?.code === 'MUTATION_DRAIN_TIMEOUT'
  )
  assert.equal(barrier.snapshot().state, 'failed_closed')
  lateMutation.resolve('late-result')
  assert.equal(await pending, 'late-result')
  assert.deepEqual(barrier.snapshot(), {
    activeMainMutations: 0,
    attemptId: 'attempt-timeout',
    epoch: 8,
    state: 'failed_closed'
  })
  await assert.rejects(
    barrier.runMain('paperclip.embedded.issues.update.v2', async () => 'must-not-run'),
    (error) => error?.code === 'MUTATION_GATE_CLOSED'
  )
})

test('keeps Main closed when Sidecar close or drain crashes and rejects epoch drift', async () => {
  for (const method of ['close', 'waitForDrain']) {
    const sidecarGate = {
      close() {
        if (method === 'close') throw new Error('sidecar crashed')
      },
      waitForDrain() {
        if (method === 'waitForDrain') return Promise.reject(new Error('sidecar crashed'))
        return Promise.resolve()
      }
    }
    const { barrier } = createHarness(sidecarGate)
    await assert.rejects(
      barrier.quiesce({ attemptId: `attempt-${method}`, epoch: 9, timeoutMs: 100 }),
      (error) => error?.code === 'SIDECAR_MUTATION_GATE_FAILED'
    )
    assert.equal(barrier.snapshot().state, 'failed_closed')
    await assert.rejects(
      barrier.runMain('paperclip.embedded.terminal.open.v2', async () => 'blocked'),
      (error) => error?.code === 'MUTATION_GATE_CLOSED'
    )
  }

  const { barrier } = createHarness()
  await barrier.quiesce({ attemptId: 'attempt-stable', epoch: 10, timeoutMs: 100 })
  await assert.rejects(
    barrier.quiesce({ attemptId: 'attempt-other', epoch: 10, timeoutMs: 100 }),
    (error) => error?.code === 'MUTATION_BARRIER_MISMATCH'
  )
  await assert.rejects(
    barrier.runMain('unknown.operation', async () => 'unknown'),
    (error) => error?.code === 'UNKNOWN_OPERATION'
  )
})
