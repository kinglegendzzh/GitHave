import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const modulePath = path.join(repositoryRoot, 'src/main/paperclip/WorkspaceSnapshotLease.js')

assert.equal(
  fs.existsSync(modulePath),
  true,
  'P6-07 RED: WorkspaceSnapshotLease.js must implement the adjacent GREEN'
)

const { WorkspaceSnapshotLease } = require(modulePath)
const { WorkspaceWriteRegistry } = require(
  path.join(repositoryRoot, 'src/main/paperclip/WorkspaceWriteRegistry.js')
)
const { SnapshotBackendRegistry } = require(
  path.join(repositoryRoot, 'src/main/paperclip/SnapshotBackendRegistry.js')
)

function binding(overrides = {}) {
  return {
    workspaceId: 'workspace-a',
    ownerId: 'owner-a',
    epoch: 7,
    ...overrides
  }
}

function captureInput(overrides = {}) {
  return {
    ...binding(),
    platform: 'darwin',
    arch: 'arm64',
    filesystem: 'apfs',
    workspaceRoot: '/opaque-main-owned-workspace',
    timeoutMs: 250,
    watcherHealthy: true,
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

function atomicBackend(events = []) {
  return {
    id: 'fixture-atomic',
    version: '1.0.0',
    async probe() {
      events.push('probe')
      return {
        status: 'supported',
        atomicCapture: true,
        reasonCode: 'supported'
      }
    },
    async capture() {
      events.push('capture')
      return {
        handleId: 'snapshot-handle-a',
        immutableRoot: '/opaque-immutable-snapshot',
        sourceIdentity: 'source-identity-a',
        snapshotIdentity: 'snapshot-identity-a',
        captureBoundary: 'atomic-boundary-a'
      }
    },
    async verifyIdentity() {
      events.push('verify')
      return {
        status: 'verified_atomic',
        sourceIdentity: 'source-identity-a',
        snapshotIdentity: 'snapshot-identity-a'
      }
    },
    async release() {
      events.push('snapshot-release')
      return true
    }
  }
}

function harness({ backends = [atomicBackend()], processController } = {}) {
  const writeRegistry = new WorkspaceWriteRegistry()
  writeRegistry.bindWorkspace(binding())
  const snapshotBackendRegistry = new SnapshotBackendRegistry({ backends })
  const controller = processController || {
    async terminateAndWait() {
      return { confirmed: true }
    }
  }
  return {
    lease: new WorkspaceSnapshotLease({
      processController: controller,
      snapshotBackendRegistry,
      writeRegistry
    }),
    writeRegistry
  }
}

test('holds an exclusive writer barrier, drains active writers, and exposes only verified atomic source', async () => {
  const events = []
  const { lease, writeRegistry } = harness({ backends: [atomicBackend(events)] })
  const activeWriter = writeRegistry.registerWriter(writer())
  const pending = lease.acquire(captureInput())
  assert.equal(writeRegistry.inspect(binding()).barrierState, 'snapshot_pending')
  assert.throws(
    () => writeRegistry.registerWriter(writer({ writerId: 'writer-b' })),
    (error) => error?.code === 'WORKSPACE_WRITE_BLOCKED'
  )
  assert.deepEqual(events, [])
  activeWriter.release()

  const snapshot = await pending
  assert.equal(snapshot.consistency, 'managed_snapshot')
  assert.equal(snapshot.verificationResult, 'verified_atomic')
  assert.equal(snapshot.immutableRoot, '/opaque-immutable-snapshot')
  assert.deepEqual(events, ['probe', 'capture', 'verify'])
  assert.equal(writeRegistry.inspect(binding()).barrierState, 'held')
  assert.equal(await snapshot.release(), true)
  assert.equal(await snapshot.release(), false)
  assert.deepEqual(events, ['probe', 'capture', 'verify', 'snapshot-release'])
  assert.equal(writeRegistry.inspect(binding()).barrierState, 'open')
})

test('fails closed and releases the barrier when no atomic backend exists or watcher health is lost', async () => {
  const unavailable = harness({ backends: [] })
  assert.deepEqual(await unavailable.lease.acquire(captureInput()), {
    consistency: 'live_unstable',
    reasonCode: 'snapshot_backend_unavailable'
  })
  assert.equal(unavailable.writeRegistry.inspect(binding()).barrierState, 'open')

  const watcherLoss = harness()
  assert.deepEqual(await watcherLoss.lease.acquire(captureInput({ watcherHealthy: false })), {
    consistency: 'live_unstable',
    reasonCode: 'watcher_unhealthy'
  })
  assert.equal(watcherLoss.writeRegistry.inspect(binding()).barrierState, 'open')
})

test('rejects a managed snapshot if an unmanaged writer mutates while capture is in flight', async () => {
  const events = []
  let finishCapture
  const backend = atomicBackend(events)
  backend.capture = async () => {
    events.push('capture')
    return new Promise((resolve) => {
      finishCapture = () => resolve({
        handleId: 'snapshot-handle-a',
        immutableRoot: '/opaque-immutable-snapshot',
        sourceIdentity: 'source-identity-a',
        snapshotIdentity: 'snapshot-identity-a',
        captureBoundary: 'atomic-boundary-a'
      })
    })
  }
  const { lease, writeRegistry } = harness({ backends: [backend] })
  const pending = lease.acquire(captureInput())
  while (typeof finishCapture !== 'function') await Promise.resolve()
  writeRegistry.notifyUnmanagedMutation(binding())
  finishCapture()

  assert.deepEqual(await pending, {
    consistency: 'live_unstable',
    reasonCode: 'unmanaged_writer_detected'
  })
  assert.deepEqual(events, ['probe', 'capture', 'verify', 'snapshot-release'])
  assert.equal(writeRegistry.inspect(binding()).barrierState, 'open')
})

test('cleans up a snapshot before releasing the writer barrier', async () => {
  const events = []
  const backend = atomicBackend(events)
  backend.release = async () => {
    events.push('snapshot-release')
    throw new Error('fixture cleanup failure')
  }
  const { lease, writeRegistry } = harness({ backends: [backend] })
  const snapshot = await lease.acquire(captureInput())
  assert.equal(await snapshot.release(), false)
  assert.equal(writeRegistry.inspect(binding()).barrierState, 'open')
  const laterWriter = writeRegistry.registerWriter(writer({ writerId: 'writer-later' }))
  assert.equal(laterWriter.release(), true)
})

test('marks the workspace orphaned and read-only when writer kill-and-wait cannot be confirmed', async () => {
  const recoveryCalls = []
  const { lease, writeRegistry } = harness({
    processController: {
      async terminateAndWait(input) {
        recoveryCalls.push(input)
        return { confirmed: false }
      }
    }
  })
  const activeWriter = writeRegistry.registerWriter(writer())
  const result = await lease.acquire(captureInput({ timeoutMs: 10 }))
  assert.deepEqual(result, {
    accessMode: 'read_only',
    consistency: 'live_unstable',
    reasonCode: 'writer_recovery_unconfirmed',
    workspaceState: 'orphaned'
  })
  assert.deepEqual(recoveryCalls, [binding()])
  assert.equal(writeRegistry.inspect(binding()).barrierState, 'open')
  activeWriter.release()
})
