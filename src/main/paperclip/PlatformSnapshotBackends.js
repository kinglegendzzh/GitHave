'use strict'

const PLATFORM_SNAPSHOT_BACKEND_SPECS = Object.freeze([
  Object.freeze({
    id: 'darwin-apfs',
    version: '1',
    platform: 'darwin',
    filesystems: Object.freeze(['apfs']),
    primitive: 'apfs-volume-snapshot',
    helperId: 'githave-apfs-snapshot-helper',
    helperVersion: '1'
  }),
  Object.freeze({
    id: 'win32-vss',
    version: '1',
    platform: 'win32',
    filesystems: Object.freeze(['ntfs', 'refs']),
    primitive: 'vss-read-only-snapshot',
    helperId: 'githave-vss-snapshot-helper',
    helperVersion: '1'
  }),
  Object.freeze({
    id: 'linux-btrfs',
    version: '1',
    platform: 'linux',
    filesystems: Object.freeze(['btrfs']),
    primitive: 'btrfs-read-only-snapshot',
    helperId: 'githave-btrfs-snapshot-helper',
    helperVersion: '1'
  }),
  Object.freeze({
    id: 'linux-zfs',
    version: '1',
    platform: 'linux',
    filesystems: Object.freeze(['zfs']),
    primitive: 'zfs-read-only-snapshot',
    helperId: 'githave-zfs-snapshot-helper',
    helperVersion: '1'
  }),
  Object.freeze({
    id: 'linux-lvm',
    version: '1',
    platform: 'linux',
    filesystems: Object.freeze(['lvm2']),
    primitive: 'lvm-read-only-snapshot',
    helperId: 'githave-lvm-snapshot-helper',
    helperVersion: '1'
  })
])

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

function adapterError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function exactKeys(value, keys) {
  if (!isRecord(value)) return false
  const actual = Reflect.ownKeys(value)
  const expected = [...keys].sort()
  return actual.length === expected.length &&
    actual.every((key) => typeof key === 'string') &&
    actual.slice().sort().every((key, index) => key === expected[index])
}

function unsupported(reasonCode) {
  return Object.freeze({ status: 'unsupported', atomicCapture: false, reasonCode })
}

function createPlatformSnapshotBackends(input) {
  if (!exactKeys(input, ['driver']) ||
      !exactKeys(input.driver, ['probeHelper', 'invokeHelper']) ||
      typeof input.driver.probeHelper !== 'function' ||
      typeof input.driver.invokeHelper !== 'function') {
    throw adapterError('PLATFORM_SNAPSHOT_DRIVER_INVALID', 'Platform snapshot driver is invalid')
  }
  const driver = input.driver
  return Object.freeze(PLATFORM_SNAPSHOT_BACKEND_SPECS.map((spec) => {
    let probeApproved = false
    const handles = new Set()

    const backend = {
      id: spec.id,
      version: spec.version,
      async probe(value) {
        probeApproved = false
        if (!exactKeys(value, ['platform', 'arch', 'filesystem', 'workspaceId']) ||
            ![value.platform, value.arch, value.filesystem, value.workspaceId].every((entry) =>
              typeof entry === 'string' && ID_PATTERN.test(entry))) {
          return unsupported('probe_input_invalid')
        }
        if (value.platform !== spec.platform) return unsupported('platform_unsupported')
        if (!spec.filesystems.includes(value.filesystem)) return unsupported('filesystem_unsupported')

        let result
        try {
          result = await driver.probeHelper(Object.freeze({
            arch: value.arch,
            filesystem: value.filesystem,
            helperId: spec.helperId,
            helperVersion: spec.helperVersion,
            platform: value.platform,
            primitive: spec.primitive,
            workspaceId: value.workspaceId
          }))
        } catch {
          return unsupported('helper_probe_failed')
        }
        if (!exactKeys(result, [
          'available',
          'helperId',
          'helperVersion',
          'identityVerified',
          'privilege',
          'primitive',
          'volumeIdentity',
          'workspaceVolumeIdentity'
        ])) return unsupported('helper_probe_invalid')
        if (result.available !== true) return unsupported('helper_unavailable')
        if (result.identityVerified !== true ||
            result.helperId !== spec.helperId ||
            result.helperVersion !== spec.helperVersion) {
          return unsupported('helper_identity_invalid')
        }
        if (!['not_required', 'preauthorized'].includes(result.privilege)) {
          return unsupported('privilege_not_preapproved')
        }
        if (typeof result.volumeIdentity !== 'string' ||
            result.volumeIdentity.length === 0 ||
            result.volumeIdentity !== result.workspaceVolumeIdentity) {
          return unsupported('workspace_volume_mismatch')
        }
        if (result.primitive !== spec.primitive) return unsupported('atomic_primitive_mismatch')
        probeApproved = true
        return Object.freeze({ status: 'supported', atomicCapture: true, reasonCode: 'supported' })
      },
      async capture(value) {
        if (!probeApproved) {
          throw adapterError('PLATFORM_SNAPSHOT_NOT_PROBED', 'Platform snapshot probe is not approved')
        }
        if (!exactKeys(value, ['workspaceRoot', 'leaseId', 'writerEpoch']) ||
            typeof value.workspaceRoot !== 'string' || value.workspaceRoot.length === 0 ||
            typeof value.leaseId !== 'string' || !ID_PATTERN.test(value.leaseId) ||
            !Number.isSafeInteger(value.writerEpoch) || value.writerEpoch < 0) {
          throw adapterError('PLATFORM_SNAPSHOT_INPUT_INVALID', 'Platform snapshot input is invalid')
        }
        const result = await driver.invokeHelper(Object.freeze({
          argv: Object.freeze([
            'capture',
            '--workspace-root',
            value.workspaceRoot,
            '--lease-id',
            value.leaseId,
            '--writer-epoch',
            String(value.writerEpoch),
            '--read-only'
          ]),
          helperId: spec.helperId,
          helperVersion: spec.helperVersion,
          operation: 'capture',
          shell: false
        }))
        if (isRecord(result) && typeof result.handleId === 'string') handles.add(result.handleId)
        return result
      },
      async verifyIdentity(handleId) {
        if (typeof handleId !== 'string' || !handles.has(handleId)) {
          return Object.freeze({
            status: 'unknown',
            sourceIdentity: 'unavailable',
            snapshotIdentity: 'unavailable'
          })
        }
        return driver.invokeHelper(Object.freeze({
          argv: Object.freeze(['verify-identity', '--handle-id', handleId]),
          helperId: spec.helperId,
          helperVersion: spec.helperVersion,
          operation: 'verifyIdentity',
          shell: false
        }))
      },
      async release(handleId) {
        if (typeof handleId !== 'string' || !handles.has(handleId)) return
        handles.delete(handleId)
        await driver.invokeHelper(Object.freeze({
          argv: Object.freeze(['release', '--handle-id', handleId]),
          helperId: spec.helperId,
          helperVersion: spec.helperVersion,
          operation: 'release',
          shell: false
        }))
      }
    }
    return Object.freeze(backend)
  }))
}

module.exports = Object.freeze({
  PLATFORM_SNAPSHOT_BACKEND_SPECS,
  createPlatformSnapshotBackends
})
