import crypto from 'node:crypto'
import { compareCodePoints, frozenClone, isPlainObject } from './durableJson.js'

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const MUTATION_ACTIONS = new Set(['install', 'update', 'repair', 'rollback', 'uninstall', 'purge'])

export class ToolMutationLeaseError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ToolMutationLeaseError'
    this.code = code
  }
}

function fail(code, message) {
  throw new ToolMutationLeaseError(code, message)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('TOOLCHAIN_LEASE_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('TOOLCHAIN_LEASE_INVALID', `${label} has unknown or missing fields`)
  }
}

export function createToolMutationLeaseRegistry({ allowedToolIds } = {}) {
  if (
    !Array.isArray(allowedToolIds) ||
    allowedToolIds.length === 0 ||
    new Set(allowedToolIds).size !== allowedToolIds.length ||
    allowedToolIds.some((toolId) => typeof toolId !== 'string' || !ID_PATTERN.test(toolId))
  ) {
    fail('TOOLCHAIN_LEASE_INVALID', 'Lease registry requires closed tool IDs')
  }
  const allowed = new Set(allowedToolIds)
  const states = new Map(
    allowedToolIds.map((toolId) => [toolId, { runs: new Map(), mutation: null }])
  )

  function stateFor(toolId) {
    if (!allowed.has(toolId)) fail('TOOLCHAIN_LEASE_INVALID', 'Unknown lease tool')
    return states.get(toolId)
  }

  function releaseHandle(state, kind, leaseId) {
    let released = false
    return Object.freeze({
      release() {
        if (released) return false
        released = true
        if (kind === 'run') state.runs.delete(leaseId)
        else if (state.mutation?.leaseId === leaseId) state.mutation = null
        return true
      }
    })
  }

  function acquireRunLease(input) {
    exactKeys(input, ['toolId', 'version', 'ownerId'], 'run lease input')
    const state = stateFor(input.toolId)
    if (
      typeof input.version !== 'string' ||
      !SEMVER_PATTERN.test(input.version) ||
      typeof input.ownerId !== 'string' ||
      !ID_PATTERN.test(input.ownerId)
    ) {
      fail('TOOLCHAIN_LEASE_INVALID', 'Run lease identity is invalid')
    }
    if (state.mutation !== null) {
      fail('TOOLCHAIN_IN_USE', 'Tool mutation is already active')
    }
    const leaseId = crypto.randomUUID()
    state.runs.set(leaseId, {
      version: input.version,
      ownerId: input.ownerId
    })
    return releaseHandle(state, 'run', leaseId)
  }

  function acquireMutationLease(input) {
    exactKeys(input, ['toolId', 'action', 'ownerId'], 'mutation lease input')
    const state = stateFor(input.toolId)
    if (
      typeof input.action !== 'string' ||
      !MUTATION_ACTIONS.has(input.action) ||
      typeof input.ownerId !== 'string' ||
      !ID_PATTERN.test(input.ownerId)
    ) {
      fail('TOOLCHAIN_LEASE_INVALID', 'Mutation lease identity is invalid')
    }
    if (state.mutation !== null || state.runs.size > 0) {
      fail('TOOLCHAIN_IN_USE', 'Tool has an active run or mutation')
    }
    const leaseId = crypto.randomUUID()
    state.mutation = { leaseId, action: input.action, ownerId: input.ownerId }
    return releaseHandle(state, 'mutation', leaseId)
  }

  function inspect(toolId) {
    const state = stateFor(toolId)
    return frozenClone({
      runLeaseCount: state.runs.size,
      mutation:
        state.mutation === null
          ? null
          : { action: state.mutation.action, ownerId: state.mutation.ownerId }
    })
  }

  return Object.freeze({ acquireRunLease, acquireMutationLease, inspect })
}
