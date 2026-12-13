import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const modulePath = path.join(repositoryRoot, 'src/main/paperclip/SnapshotBackendRegistry.js')
const contractPath = path.join(repositoryRoot, 'src/main/paperclip/reviewSnapshotContract.js')

assert.equal(
  fs.existsSync(modulePath),
  true,
  'P6-06A RED: SnapshotBackendRegistry.js must implement the adjacent GREEN'
)

const { SnapshotBackendRegistry } = require(modulePath)
const { SNAPSHOT_BACKEND_METHODS } = require(contractPath)

function input(overrides = {}) {
  return {
    platform: 'darwin',
    arch: 'arm64',
    filesystem: 'apfs',
    workspaceId: 'workspace-a',
    workspaceRoot: '/main-owned/workspace-a',
    leaseId: 'lease-a',
    writerEpoch: 7,
    watcherHealthy: true,
    ...overrides
  }
}

function createBackend(overrides = {}) {
  const calls = []
  const backend = {
    id: 'apfs-helper',
    version: '1.0.0',
    async probe(value) {
      calls.push(['probe', value])
      return { status: 'supported', atomicCapture: true, reasonCode: 'supported' }
    },
    async capture(value) {
      calls.push(['capture', value])
      return {
        handleId: 'handle-a',
        immutableRoot: '/main-owned/snapshot-a',
        sourceIdentity: 'source-a',
        snapshotIdentity: 'snapshot-a',
        captureBoundary: 'boundary-a'
      }
    },
    async verifyIdentity(handleId) {
      calls.push(['verifyIdentity', handleId])
      return {
        status: 'verified_atomic',
        sourceIdentity: 'source-a',
        snapshotIdentity: 'snapshot-a'
      }
    },
    async release(handleId) {
      calls.push(['release', handleId])
      return { released: true }
    },
    ...overrides
  }
  return { backend, calls }
}

test('consumes the generated exact SnapshotBackend method registry', () => {
  assert.deepEqual([...SNAPSHOT_BACKEND_METHODS], [
    'probe',
    'capture',
    'verifyIdentity',
    'release'
  ])
  const { backend } = createBackend()
  const registry = new SnapshotBackendRegistry({ backends: [backend] })
  assert.deepEqual(registry.backendIds(), ['apfs-helper'])
  assert.throws(
    () => new SnapshotBackendRegistry({ backends: [{ ...backend, copy: async () => undefined }] }),
    (error) => error?.code === 'SNAPSHOT_BACKEND_CONTRACT_INVALID'
  )
})

test('returns managed_snapshot only after atomic probe and exact identity verification', async () => {
  const { backend, calls } = createBackend()
  const registry = new SnapshotBackendRegistry({ backends: [backend] })
  const result = await registry.capture(input())
  assert.equal(result.consistency, 'managed_snapshot')
  assert.deepEqual({
    backendId: result.backendId,
    backendVersion: result.backendVersion,
    handleId: result.handleId,
    immutableRoot: result.immutableRoot,
    sourceIdentity: result.sourceIdentity,
    snapshotIdentity: result.snapshotIdentity,
    captureBoundary: result.captureBoundary,
    verificationResult: result.verificationResult
  }, {
    backendId: 'apfs-helper',
    backendVersion: '1.0.0',
    handleId: 'handle-a',
    immutableRoot: '/main-owned/snapshot-a',
    sourceIdentity: 'source-a',
    snapshotIdentity: 'snapshot-a',
    captureBoundary: 'boundary-a',
    verificationResult: 'verified_atomic'
  })
  assert.deepEqual(calls.map(([name]) => name), ['probe', 'capture', 'verifyIdentity'])
  assert.equal(await result.release(), true)
  assert.equal(await result.release(), false)
  assert.deepEqual(calls.map(([name]) => name), ['probe', 'capture', 'verifyIdentity', 'release'])
})

test('caches supported probes by platform, arch, filesystem, and backend identity', async () => {
  const { backend, calls } = createBackend()
  const registry = new SnapshotBackendRegistry({ backends: [backend] })
  const first = await registry.capture(input())
  await first.release()
  const second = await registry.capture(input({ leaseId: 'lease-b' }))
  await second.release()
  assert.equal(calls.filter(([name]) => name === 'probe').length, 1)
  const third = await registry.capture(input({ filesystem: 'apfs-encrypted', leaseId: 'lease-c' }))
  await third.release()
  assert.equal(calls.filter(([name]) => name === 'probe').length, 2)
})

test('fails closed to live_unstable for absent, unsupported, non-atomic, or unhealthy capture', async () => {
  const empty = new SnapshotBackendRegistry({ backends: [] })
  assert.deepEqual(await empty.capture(input()), {
    consistency: 'live_unstable',
    reasonCode: 'snapshot_backend_unavailable'
  })

  for (const [probe, reasonCode] of [
    [{ status: 'unsupported', atomicCapture: false, reasonCode: 'filesystem_unsupported' }, 'filesystem_unsupported'],
    [{ status: 'unknown', atomicCapture: false, reasonCode: 'permission_unknown' }, 'permission_unknown'],
    [{ status: 'supported', atomicCapture: false, reasonCode: 'not_atomic' }, 'not_atomic']
  ]) {
    const { backend, calls } = createBackend({ probe: async () => probe })
    const registry = new SnapshotBackendRegistry({ backends: [backend] })
    assert.deepEqual(await registry.capture(input()), { consistency: 'live_unstable', reasonCode })
    assert.equal(calls.some(([name]) => name === 'capture'), false)
  }

  const { backend, calls } = createBackend()
  const unhealthy = new SnapshotBackendRegistry({ backends: [backend] })
  assert.deepEqual(await unhealthy.capture(input({ watcherHealthy: false })), {
    consistency: 'live_unstable',
    reasonCode: 'watcher_unhealthy'
  })
  assert.deepEqual(calls, [])
})

test('releases failed candidates and never relabels identity drift or backend errors', async () => {
  for (const overrides of [
    {
      verifyIdentity: async () => ({
        status: 'invalid',
        sourceIdentity: 'source-a',
        snapshotIdentity: 'snapshot-a'
      })
    },
    {
      verifyIdentity: async () => ({
        status: 'verified_atomic',
        sourceIdentity: 'source-b',
        snapshotIdentity: 'snapshot-a'
      })
    },
    {
      capture: async () => {
        const error = new Error('permission denied at secret location')
        error.code = 'EACCES'
        throw error
      }
    }
  ]) {
    const { backend, calls } = createBackend(overrides)
    const registry = new SnapshotBackendRegistry({ backends: [backend] })
    const result = await registry.capture(input())
    assert.equal(result.consistency, 'live_unstable')
    assert.match(result.reasonCode, /^snapshot_(?:capture_failed|identity_invalid)$/)
    assert.equal(JSON.stringify(result).includes('secret location'), false)
    if (calls.some(([name]) => name === 'capture')) {
      assert.equal(calls.some(([name]) => name === 'release'), true)
    }
  }
})
