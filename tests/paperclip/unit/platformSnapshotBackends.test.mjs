import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const modulePath = path.join(repositoryRoot, 'src/main/paperclip/PlatformSnapshotBackends.js')
const registryPath = path.join(repositoryRoot, 'src/main/paperclip/SnapshotBackendRegistry.js')

assert.equal(
  fs.existsSync(modulePath),
  true,
  'P6-06C RED: PlatformSnapshotBackends.js must implement the adjacent GREEN'
)

const {
  PLATFORM_SNAPSHOT_BACKEND_SPECS,
  createPlatformSnapshotBackends
} = require(modulePath)
const { SnapshotBackendRegistry } = require(registryPath)

const expectedSpecs = [
  ['darwin-apfs', 'darwin', ['apfs'], 'apfs-volume-snapshot'],
  ['win32-vss', 'win32', ['ntfs', 'refs'], 'vss-read-only-snapshot'],
  ['linux-btrfs', 'linux', ['btrfs'], 'btrfs-read-only-snapshot'],
  ['linux-zfs', 'linux', ['zfs'], 'zfs-read-only-snapshot'],
  ['linux-lvm', 'linux', ['lvm2'], 'lvm-read-only-snapshot']
]

function createDriver(overrides = {}) {
  const calls = []
  const driver = {
    async probeHelper(request) {
      calls.push(['probeHelper', request])
      return {
        available: true,
        helperId: request.helperId,
        helperVersion: request.helperVersion,
        identityVerified: true,
        privilege: 'preauthorized',
        primitive: request.primitive,
        volumeIdentity: 'volume-a',
        workspaceVolumeIdentity: 'volume-a'
      }
    },
    async invokeHelper(request) {
      calls.push(['invokeHelper', request])
      if (request.operation === 'capture') {
        return {
          handleId: 'handle-a',
          immutableRoot: '/main-owned/immutable-a',
          sourceIdentity: 'source-a',
          snapshotIdentity: 'snapshot-a',
          captureBoundary: 'boundary-a'
        }
      }
      if (request.operation === 'verifyIdentity') {
        return {
          status: 'verified_atomic',
          sourceIdentity: 'source-a',
          snapshotIdentity: 'snapshot-a'
        }
      }
      return { released: true }
    },
    ...overrides
  }
  return { calls, driver }
}

function probeInput(spec, overrides = {}) {
  return {
    platform: spec.platform,
    arch: spec.platform === 'darwin' ? 'arm64' : 'x64',
    filesystem: spec.filesystems[0],
    workspaceId: 'workspace-a',
    ...overrides
  }
}

test('exports only the five approved atomic platform primitives', () => {
  assert.equal(Object.isFrozen(PLATFORM_SNAPSHOT_BACKEND_SPECS), true)
  assert.deepEqual(
    PLATFORM_SNAPSHOT_BACKEND_SPECS.map((spec) => [
      spec.id,
      spec.platform,
      [...spec.filesystems],
      spec.primitive
    ]),
    expectedSpecs
  )
  for (const spec of PLATFORM_SNAPSHOT_BACKEND_SPECS) {
    assert.equal(Object.isFrozen(spec), true)
    assert.match(spec.helperId, /^githave-(?:apfs|vss|btrfs|zfs|lvm)-snapshot-helper$/)
    assert.equal(spec.helperVersion, '1')
    assert.doesNotMatch(JSON.stringify(spec), /copy|reflink|watcher|fallback|sudo|runas/i)
  }
})

test('uses fixed argv and preserves volume, identity, privilege, and cleanup for every backend', async () => {
  for (const spec of PLATFORM_SNAPSHOT_BACKEND_SPECS) {
    const { calls, driver } = createDriver()
    const backends = createPlatformSnapshotBackends({ driver })
    const backend = backends.find((entry) => entry.id === spec.id)
    assert.ok(backend)
    assert.deepEqual(Reflect.ownKeys(backend).sort(), [
      'capture',
      'id',
      'probe',
      'release',
      'verifyIdentity',
      'version'
    ])
    assert.deepEqual(await backend.probe(probeInput(spec)), {
      status: 'supported',
      atomicCapture: true,
      reasonCode: 'supported'
    })
    const candidate = await backend.capture({
      workspaceRoot: '/main-owned/workspace-a',
      leaseId: 'lease-a',
      writerEpoch: 7
    })
    assert.deepEqual(candidate, {
      handleId: 'handle-a',
      immutableRoot: '/main-owned/immutable-a',
      sourceIdentity: 'source-a',
      snapshotIdentity: 'snapshot-a',
      captureBoundary: 'boundary-a'
    })
    assert.equal((await backend.verifyIdentity('handle-a')).status, 'verified_atomic')
    await backend.release('handle-a')

    const probeRequest = calls.find(([name]) => name === 'probeHelper')[1]
    assert.deepEqual(probeRequest, {
      arch: probeInput(spec).arch,
      filesystem: spec.filesystems[0],
      helperId: spec.helperId,
      helperVersion: '1',
      platform: spec.platform,
      primitive: spec.primitive,
      workspaceId: 'workspace-a'
    })
    const invocations = calls.filter(([name]) => name === 'invokeHelper').map(([, value]) => value)
    assert.deepEqual(invocations, [
      {
        argv: [
          'capture',
          '--workspace-root',
          '/main-owned/workspace-a',
          '--lease-id',
          'lease-a',
          '--writer-epoch',
          '7',
          '--read-only'
        ],
        helperId: spec.helperId,
        helperVersion: '1',
        operation: 'capture',
        shell: false
      },
      {
        argv: ['verify-identity', '--handle-id', 'handle-a'],
        helperId: spec.helperId,
        helperVersion: '1',
        operation: 'verifyIdentity',
        shell: false
      },
      {
        argv: ['release', '--handle-id', 'handle-a'],
        helperId: spec.helperId,
        helperVersion: '1',
        operation: 'release',
        shell: false
      }
    ])
    assert.doesNotMatch(JSON.stringify(invocations), /sudo|osascript|runas|powershell|-verb\s+runas/i)
  }
})

test('fails probe closed for ownership, identity, privilege, primitive, platform, and filesystem drift', async () => {
  const spec = PLATFORM_SNAPSHOT_BACKEND_SPECS[0]
  for (const [probeResult, reasonCode] of [
    [{ available: false }, 'helper_unavailable'],
    [{ identityVerified: false }, 'helper_identity_invalid'],
    [{ privilege: 'elevated_on_demand' }, 'privilege_not_preapproved'],
    [{ volumeIdentity: 'volume-b' }, 'workspace_volume_mismatch'],
    [{ primitive: 'recursive-copy' }, 'atomic_primitive_mismatch'],
    [{ helperId: 'other-helper' }, 'helper_identity_invalid'],
    [{ helperVersion: '2' }, 'helper_identity_invalid']
  ]) {
    const { driver } = createDriver({
      async probeHelper(request) {
        return {
          available: true,
          helperId: request.helperId,
          helperVersion: request.helperVersion,
          identityVerified: true,
          privilege: 'preauthorized',
          primitive: request.primitive,
          volumeIdentity: 'volume-a',
          workspaceVolumeIdentity: 'volume-a',
          ...probeResult
        }
      }
    })
    const backend = createPlatformSnapshotBackends({ driver })[0]
    assert.deepEqual(await backend.probe(probeInput(spec)), {
      status: 'unsupported',
      atomicCapture: false,
      reasonCode
    })
  }

  const { calls, driver } = createDriver()
  const backend = createPlatformSnapshotBackends({ driver })[0]
  assert.equal((await backend.probe(probeInput(spec, { platform: 'linux' }))).status, 'unsupported')
  assert.equal((await backend.probe(probeInput(spec, { filesystem: 'ext4' }))).status, 'unsupported')
  assert.deepEqual(calls, [])
})

test('integrates with the atomic registry and rejects non-atomic helper claims', async () => {
  const { driver } = createDriver()
  const registry = new SnapshotBackendRegistry({
    backends: createPlatformSnapshotBackends({ driver })
  })
  const result = await registry.capture({
    platform: 'darwin',
    arch: 'arm64',
    filesystem: 'apfs',
    workspaceId: 'workspace-a',
    workspaceRoot: '/main-owned/workspace-a',
    leaseId: 'lease-a',
    writerEpoch: 7,
    watcherHealthy: true
  })
  assert.equal(result.consistency, 'managed_snapshot')
  await result.release()

  for (const primitive of ['recursive-copy', 'reflink', 'watcher']) {
    const { driver: weakDriver } = createDriver({
      async probeHelper(request) {
        return {
          available: true,
          helperId: request.helperId,
          helperVersion: request.helperVersion,
          identityVerified: true,
          privilege: 'preauthorized',
          primitive,
          volumeIdentity: 'volume-a',
          workspaceVolumeIdentity: 'volume-a'
        }
      }
    })
    const weakRegistry = new SnapshotBackendRegistry({
      backends: createPlatformSnapshotBackends({ driver: weakDriver })
    })
    assert.equal((await weakRegistry.capture({
      platform: 'darwin',
      arch: 'arm64',
      filesystem: 'apfs',
      workspaceId: 'workspace-a',
      workspaceRoot: '/main-owned/workspace-a',
      leaseId: `lease-${primitive}`,
      writerEpoch: 7,
      watcherHealthy: true
    })).consistency, 'live_unstable')
  }
})
