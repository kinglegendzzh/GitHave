'use strict'

const { SNAPSHOT_BACKEND_METHODS } = require('./reviewSnapshotContract')

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

function backendError(code, message) {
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
  const expected = [...keys].sort()
  return actual.length === expected.length &&
    actual.every((key) => typeof key === 'string') &&
    actual.slice().sort().every((key, index) => key === expected[index])
}

function isId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

function live(reasonCode) {
  return Object.freeze({ consistency: 'live_unstable', reasonCode })
}

function validProbe(value) {
  return hasExactKeys(value, ['status', 'atomicCapture', 'reasonCode']) &&
    ['supported', 'unsupported', 'unknown'].includes(value.status) &&
    typeof value.atomicCapture === 'boolean' &&
    isId(value.reasonCode)
}

function validCapture(value) {
  return hasExactKeys(value, [
    'handleId',
    'immutableRoot',
    'sourceIdentity',
    'snapshotIdentity',
    'captureBoundary'
  ]) &&
    isId(value.handleId) &&
    typeof value.immutableRoot === 'string' && value.immutableRoot.length > 0 &&
    typeof value.sourceIdentity === 'string' && value.sourceIdentity.length > 0 &&
    typeof value.snapshotIdentity === 'string' && value.snapshotIdentity.length > 0 &&
    typeof value.captureBoundary === 'string' && value.captureBoundary.length > 0
}

function validVerification(value) {
  return hasExactKeys(value, ['status', 'sourceIdentity', 'snapshotIdentity']) &&
    ['verified_atomic', 'invalid', 'unknown'].includes(value.status) &&
    typeof value.sourceIdentity === 'string' && value.sourceIdentity.length > 0 &&
    typeof value.snapshotIdentity === 'string' && value.snapshotIdentity.length > 0
}

class SnapshotBackendRegistry {
  #backends
  #probeCache = new Map()

  constructor(input) {
    if (!hasExactKeys(input, ['backends']) || !Array.isArray(input.backends)) {
      throw backendError('SNAPSHOT_BACKEND_CONTRACT_INVALID', 'Snapshot backend registry input is invalid')
    }
    const ids = new Set()
    this.#backends = input.backends.map((backend) => {
      const expectedKeys = ['id', 'version', ...SNAPSHOT_BACKEND_METHODS]
      if (!hasExactKeys(backend, expectedKeys) ||
          !isId(backend.id) ||
          typeof backend.version !== 'string' ||
          backend.version.length === 0 ||
          backend.version.length > 64 ||
          SNAPSHOT_BACKEND_METHODS.some((method) => typeof backend[method] !== 'function') ||
          ids.has(backend.id)) {
        throw backendError(
          'SNAPSHOT_BACKEND_CONTRACT_INVALID',
          'Snapshot backend contract is invalid'
        )
      }
      ids.add(backend.id)
      return backend
    })
  }

  backendIds() {
    return this.#backends.map((backend) => backend.id)
  }

  async capture(input) {
    if (!hasExactKeys(input, [
      'platform',
      'arch',
      'filesystem',
      'workspaceId',
      'workspaceRoot',
      'leaseId',
      'writerEpoch',
      'watcherHealthy'
    ]) ||
      !isId(input.platform) ||
      !isId(input.arch) ||
      !isId(input.filesystem) ||
      !isId(input.workspaceId) ||
      !isId(input.leaseId) ||
      typeof input.workspaceRoot !== 'string' || input.workspaceRoot.length === 0 ||
      !Number.isSafeInteger(input.writerEpoch) || input.writerEpoch < 0 ||
      typeof input.watcherHealthy !== 'boolean') {
      throw backendError('SNAPSHOT_BACKEND_INPUT_INVALID', 'Snapshot backend input is invalid')
    }
    if (!input.watcherHealthy) return live('watcher_unhealthy')
    if (this.#backends.length === 0) return live('snapshot_backend_unavailable')

    let lastReason = 'snapshot_backend_unavailable'
    for (const backend of this.#backends) {
      const probe = await this.#probe(backend, input)
      if (!validProbe(probe)) {
        lastReason = 'snapshot_probe_invalid'
        continue
      }
      if (probe.status !== 'supported' || probe.atomicCapture !== true) {
        lastReason = probe.reasonCode
        continue
      }

      let candidate
      try {
        candidate = await backend.capture(Object.freeze({
          workspaceRoot: input.workspaceRoot,
          leaseId: input.leaseId,
          writerEpoch: input.writerEpoch
        }))
      } catch {
        lastReason = 'snapshot_capture_failed'
        continue
      }
      if (!validCapture(candidate)) {
        if (isRecord(candidate) && isId(candidate.handleId)) {
          await this.#releaseFailed(backend, candidate.handleId)
        }
        lastReason = 'snapshot_capture_failed'
        continue
      }

      let verification
      try {
        verification = await backend.verifyIdentity(candidate.handleId)
      } catch {
        verification = null
      }
      if (!validVerification(verification) ||
          verification.status !== 'verified_atomic' ||
          verification.sourceIdentity !== candidate.sourceIdentity ||
          verification.snapshotIdentity !== candidate.snapshotIdentity) {
        await this.#releaseFailed(backend, candidate.handleId)
        lastReason = 'snapshot_identity_invalid'
        continue
      }

      let released = false
      return Object.freeze({
        backendId: backend.id,
        backendVersion: backend.version,
        captureBoundary: candidate.captureBoundary,
        consistency: 'managed_snapshot',
        handleId: candidate.handleId,
        immutableRoot: candidate.immutableRoot,
        release: async () => {
          if (released) return false
          released = true
          try {
            await backend.release(candidate.handleId)
            return true
          } catch {
            return false
          }
        },
        snapshotIdentity: candidate.snapshotIdentity,
        sourceIdentity: candidate.sourceIdentity,
        verificationResult: 'verified_atomic'
      })
    }
    return live(lastReason)
  }

  async #probe(backend, input) {
    const cacheKey = JSON.stringify([
      backend.id,
      backend.version,
      input.platform,
      input.arch,
      input.filesystem
    ])
    if (this.#probeCache.has(cacheKey)) return this.#probeCache.get(cacheKey)
    let result
    try {
      result = await backend.probe(Object.freeze({
        platform: input.platform,
        arch: input.arch,
        filesystem: input.filesystem,
        workspaceId: input.workspaceId
      }))
    } catch {
      result = Object.freeze({
        status: 'unknown',
        atomicCapture: false,
        reasonCode: 'snapshot_probe_failed'
      })
    }
    this.#probeCache.set(cacheKey, result)
    return result
  }

  async #releaseFailed(backend, handleId) {
    try {
      await backend.release(handleId)
    } catch {
      // A failed cleanup never upgrades an invalid candidate.
    }
  }
}

module.exports = { SnapshotBackendRegistry }
