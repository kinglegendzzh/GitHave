'use strict'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const INPUT_KEYS = Object.freeze([
  'arch',
  'epoch',
  'filesystem',
  'ownerId',
  'platform',
  'timeoutMs',
  'watcherHealthy',
  'workspaceId',
  'workspaceRoot'
].sort())

function leaseError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, keys) {
  if (!isRecord(value)) return false
  const actual = Reflect.ownKeys(value)
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string') &&
    actual.slice().sort().every((key, index) => key === keys[index])
}

function isId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

function live(reasonCode) {
  return Object.freeze({ consistency: 'live_unstable', reasonCode })
}

function orphaned() {
  return Object.freeze({
    accessMode: 'read_only',
    consistency: 'live_unstable',
    reasonCode: 'writer_recovery_unconfirmed',
    workspaceState: 'orphaned'
  })
}

function requireDependency(value, methods) {
  return value !== null && typeof value === 'object' &&
    methods.every((method) => typeof value[method] === 'function')
}

function validateInput(input) {
  if (!hasExactKeys(input, INPUT_KEYS) ||
      !isId(input.workspaceId) ||
      !isId(input.ownerId) ||
      !isId(input.platform) ||
      !isId(input.arch) ||
      !isId(input.filesystem) ||
      !Number.isSafeInteger(input.epoch) || input.epoch < 0 ||
      !Number.isSafeInteger(input.timeoutMs) || input.timeoutMs < 1 ||
      typeof input.watcherHealthy !== 'boolean' ||
      typeof input.workspaceRoot !== 'string' || input.workspaceRoot.length === 0) {
    throw leaseError('WORKSPACE_SNAPSHOT_INPUT_INVALID', 'Workspace snapshot input is invalid')
  }
}

class WorkspaceSnapshotLease {
  #processController
  #snapshotBackendRegistry
  #writeRegistry
  #leaseSequence = 0

  constructor(input) {
    if (!hasExactKeys(input, ['processController', 'snapshotBackendRegistry', 'writeRegistry']) ||
        !requireDependency(input.processController, ['terminateAndWait']) ||
        !requireDependency(input.snapshotBackendRegistry, ['capture']) ||
        !requireDependency(input.writeRegistry, ['acquireBarrier'])) {
      throw leaseError(
        'WORKSPACE_SNAPSHOT_CONTRACT_INVALID',
        'Workspace snapshot dependencies are invalid'
      )
    }
    this.#processController = input.processController
    this.#snapshotBackendRegistry = input.snapshotBackendRegistry
    this.#writeRegistry = input.writeRegistry
  }

  async acquire(input) {
    validateInput(input)
    const binding = Object.freeze({
      epoch: input.epoch,
      ownerId: input.ownerId,
      workspaceId: input.workspaceId
    })
    let barrier
    try {
      barrier = await this.#writeRegistry.acquireBarrier({
        ...binding,
        timeoutMs: input.timeoutMs
      })
    } catch (error) {
      if (error?.code !== 'WORKSPACE_WRITER_DRAIN_TIMEOUT') throw error
      let recovery
      try {
        recovery = await this.#processController.terminateAndWait(binding)
      } catch {
        return orphaned()
      }
      if (!isRecord(recovery) || recovery.confirmed !== true) return orphaned()
      return live('writer_drain_timeout')
    }

    let snapshot
    try {
      this.#leaseSequence += 1
      snapshot = await this.#snapshotBackendRegistry.capture({
        arch: input.arch,
        filesystem: input.filesystem,
        leaseId: `snapshot-lease-${this.#leaseSequence}`,
        platform: input.platform,
        watcherHealthy: input.watcherHealthy,
        workspaceId: input.workspaceId,
        workspaceRoot: input.workspaceRoot,
        writerEpoch: input.epoch
      })
    } catch {
      barrier.release()
      return live('snapshot_capture_failed')
    }

    if (!isRecord(snapshot) || snapshot.consistency !== 'managed_snapshot') {
      barrier.release()
      return isRecord(snapshot) && snapshot.consistency === 'live_unstable'
        ? snapshot
        : live('snapshot_capture_failed')
    }

    if (barrier.inspect().unmanagedMutation) {
      await snapshot.release()
      barrier.release()
      return live('unmanaged_writer_detected')
    }

    let released = false
    return Object.freeze({
      ...snapshot,
      inspect: () => Object.freeze({
        active: !released,
        unmanagedMutation: barrier.inspect().unmanagedMutation
      }),
      release: async () => {
        if (released) return false
        released = true
        let snapshotReleased = false
        try {
          snapshotReleased = await snapshot.release()
        } finally {
          barrier.release()
        }
        return snapshotReleased
      }
    })
  }
}

module.exports = { WorkspaceSnapshotLease }
