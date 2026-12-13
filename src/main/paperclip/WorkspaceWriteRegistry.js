'use strict'

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const MAX_TIMEOUT_MS = 300_000

function registryError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function requireExactRecord(value, keys, code) {
  if (!isRecord(value)) throw registryError(code, 'Workspace write registry input is invalid')
  const actual = Reflect.ownKeys(value)
  if (
    actual.some((key) => typeof key !== 'string') ||
    actual.length !== keys.length ||
    actual.slice().sort().some((key, index) => key !== keys[index])
  ) {
    throw registryError(code, 'Workspace write registry input is invalid')
  }
}

function requireId(value, code) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    throw registryError(code, 'Workspace write registry identity is invalid')
  }
}

function requireBinding(input, extraKeys = []) {
  const keys = ['epoch', 'ownerId', 'workspaceId', ...extraKeys].sort()
  requireExactRecord(input, keys, 'WORKSPACE_WRITE_INPUT_INVALID')
  requireId(input.workspaceId, 'WORKSPACE_WRITE_INPUT_INVALID')
  requireId(input.ownerId, 'WORKSPACE_WRITE_INPUT_INVALID')
  if (!Number.isSafeInteger(input.epoch) || input.epoch < 0) {
    throw registryError('WORKSPACE_WRITE_INPUT_INVALID', 'Workspace write registry epoch is invalid')
  }
}

class WorkspaceWriteRegistry {
  #workspaces = new Map()
  #setTimeout
  #clearTimeout

  constructor(options = {}) {
    if (!isRecord(options)) {
      throw registryError('WORKSPACE_WRITE_INPUT_INVALID', 'Workspace write registry options are invalid')
    }
    const optionKeys = Reflect.ownKeys(options)
    if (optionKeys.some((key) => !['clearTimeout', 'setTimeout'].includes(key))) {
      throw registryError('WORKSPACE_WRITE_INPUT_INVALID', 'Workspace write registry options are invalid')
    }
    this.#setTimeout = options.setTimeout || setTimeout
    this.#clearTimeout = options.clearTimeout || clearTimeout
    if (typeof this.#setTimeout !== 'function' || typeof this.#clearTimeout !== 'function') {
      throw registryError('WORKSPACE_WRITE_INPUT_INVALID', 'Workspace write registry timer is invalid')
    }
  }

  bindWorkspace(input) {
    requireBinding(input)
    const current = this.#workspaces.get(input.workspaceId)
    if (current) {
      if (current.ownerId === input.ownerId && current.epoch === input.epoch) {
        return this.#inspectState(current)
      }
      if (current.writers.size > 0 || current.barrier !== null) {
        throw registryError('WORKSPACE_BINDING_BUSY', 'Workspace write binding is busy')
      }
    }
    const state = {
      barrier: null,
      epoch: input.epoch,
      ownerId: input.ownerId,
      unmanagedMutationSequence: 0,
      workspaceId: input.workspaceId,
      writers: new Map()
    }
    this.#workspaces.set(input.workspaceId, state)
    return this.#inspectState(state)
  }

  registerWriter(input) {
    requireBinding(input, ['processTreeId', 'writerId'])
    requireId(input.writerId, 'WORKSPACE_WRITE_INPUT_INVALID')
    requireId(input.processTreeId, 'WORKSPACE_WRITE_INPUT_INVALID')
    const state = this.#requireState(input)
    if (state.barrier !== null) {
      throw registryError('WORKSPACE_WRITE_BLOCKED', 'Workspace writes are temporarily blocked')
    }
    if (state.writers.has(input.writerId)) {
      throw registryError('WORKSPACE_WRITER_DUPLICATE', 'Workspace writer is already registered')
    }
    const record = {
      processTreeId: input.processTreeId,
      released: false,
      writerId: input.writerId
    }
    state.writers.set(record.writerId, record)
    return Object.freeze({
      epoch: state.epoch,
      processTreeId: record.processTreeId,
      release: () => this.#releaseWriter(state, record),
      workspaceId: state.workspaceId,
      writerId: record.writerId
    })
  }

  acquireBarrier(input) {
    requireBinding(input, ['timeoutMs'])
    if (
      !Number.isSafeInteger(input.timeoutMs) ||
      input.timeoutMs < 1 ||
      input.timeoutMs > MAX_TIMEOUT_MS
    ) {
      throw registryError('WORKSPACE_WRITE_INPUT_INVALID', 'Workspace writer timeout is invalid')
    }
    const state = this.#requireState(input)
    if (state.barrier !== null) {
      throw registryError('WORKSPACE_WRITE_BLOCKED', 'Workspace write barrier is already active')
    }
    let resolveBarrier
    let rejectBarrier
    const promise = new Promise((resolve, reject) => {
      resolveBarrier = resolve
      rejectBarrier = reject
    })
    const barrier = {
      baselineUnmanagedMutationSequence: state.unmanagedMutationSequence,
      reject: rejectBarrier,
      resolve: resolveBarrier,
      state: 'snapshot_pending',
      timer: null
    }
    state.barrier = barrier
    barrier.timer = this.#setTimeout(() => {
      if (state.barrier !== barrier || barrier.state !== 'snapshot_pending') return
      state.barrier = null
      barrier.state = 'timed_out'
      barrier.reject(
        registryError('WORKSPACE_WRITER_DRAIN_TIMEOUT', 'Workspace writer drain timed out')
      )
    }, input.timeoutMs)
    this.#resolveBarrierIfDrained(state, barrier)
    return promise
  }

  notifyUnmanagedMutation(input) {
    requireBinding(input)
    const state = this.#requireState(input)
    state.unmanagedMutationSequence += 1
    return Object.freeze({
      accepted: true,
      unmanagedMutationSequence: state.unmanagedMutationSequence
    })
  }

  inspect(input) {
    requireBinding(input)
    return this.#inspectState(this.#requireState(input))
  }

  #requireState(input) {
    const state = this.#workspaces.get(input.workspaceId)
    if (!state) {
      throw registryError('WORKSPACE_WRITE_UNBOUND', 'Workspace write binding is unavailable')
    }
    if (state.ownerId !== input.ownerId) {
      throw registryError('WORKSPACE_WRITE_OWNER_MISMATCH', 'Workspace write owner does not match')
    }
    if (state.epoch !== input.epoch) {
      throw registryError('WORKSPACE_WRITE_EPOCH_MISMATCH', 'Workspace write epoch does not match')
    }
    return state
  }

  #inspectState(state) {
    return Object.freeze({
      activeWriterCount: state.writers.size,
      barrierState: state.barrier?.state || 'open',
      epoch: state.epoch,
      unmanagedMutationSequence: state.unmanagedMutationSequence,
      workspaceId: state.workspaceId
    })
  }

  #releaseWriter(state, record) {
    if (record.released || state.writers.get(record.writerId) !== record) return false
    record.released = true
    state.writers.delete(record.writerId)
    if (state.barrier) this.#resolveBarrierIfDrained(state, state.barrier)
    return true
  }

  #resolveBarrierIfDrained(state, barrier) {
    if (
      state.barrier !== barrier ||
      barrier.state !== 'snapshot_pending' ||
      state.writers.size !== 0
    ) {
      return
    }
    this.#clearTimeout(barrier.timer)
    barrier.timer = null
    barrier.state = 'held'
    const lease = Object.freeze({
      epoch: state.epoch,
      inspect: () => Object.freeze({
        epoch: state.epoch,
        state: barrier.state,
        unmanagedMutation:
          state.unmanagedMutationSequence > barrier.baselineUnmanagedMutationSequence,
        workspaceId: state.workspaceId
      }),
      release: () => {
        if (state.barrier !== barrier || barrier.state !== 'held') return false
        state.barrier = null
        barrier.state = 'released'
        return true
      },
      workspaceId: state.workspaceId
    })
    barrier.resolve(lease)
  }
}

module.exports = { WorkspaceWriteRegistry }
