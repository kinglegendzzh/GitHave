const SIDE_EFFECTS = new Set(['mutating', 'read_only'])
const MAX_TIMEOUT_MS = 2_147_483_647

export class MutatingOperationBarrierError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'MutatingOperationBarrierError'
    this.code = code
  }
}

function fail(code, message) {
  throw new MutatingOperationBarrierError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function validateCatalog(catalog) {
  if (!isPlainObject(catalog) || !Array.isArray(catalog.operations)) {
    fail('INVALID_OPERATION_CATALOG', 'Operation catalog must contain an operations array')
  }
  const seen = new Set()
  const coverage = catalog.operations.map((operation) => {
    if (
      !isPlainObject(operation) ||
      typeof operation.operationId !== 'string' ||
      operation.operationId.length === 0 ||
      typeof operation.capabilityMethod !== 'string' ||
      operation.capabilityMethod.length === 0 ||
      typeof operation.sourceAnchorId !== 'string' ||
      operation.sourceAnchorId.length === 0 ||
      !SIDE_EFFECTS.has(operation.sideEffect) ||
      seen.has(operation.operationId)
    ) {
      fail('INVALID_OPERATION_CATALOG', 'Operation catalog coverage is invalid')
    }
    seen.add(operation.operationId)
    return Object.freeze({
      capabilityMethod: operation.capabilityMethod,
      operationId: operation.operationId,
      sideEffect: operation.sideEffect,
      sourceAnchorId: operation.sourceAnchorId
    })
  })
  if (coverage.length === 0) {
    fail('INVALID_OPERATION_CATALOG', 'Operation catalog must not be empty')
  }
  return Object.freeze(coverage)
}

function validateSidecarGate(sidecarGate) {
  if (
    !isPlainObject(sidecarGate) ||
    typeof sidecarGate.close !== 'function' ||
    typeof sidecarGate.waitForDrain !== 'function'
  ) {
    fail('INVALID_SIDECAR_MUTATION_GATE', 'Sidecar mutation gate seam is incomplete')
  }
  return sidecarGate
}

function validateQuiesceInput(input) {
  if (
    !isPlainObject(input) ||
    typeof input.attemptId !== 'string' ||
    input.attemptId.length === 0 ||
    !Number.isSafeInteger(input.epoch) ||
    input.epoch < 1 ||
    !Number.isSafeInteger(input.timeoutMs) ||
    input.timeoutMs < 1 ||
    input.timeoutMs > MAX_TIMEOUT_MS
  ) {
    fail('INVALID_MUTATION_BARRIER', 'Mutation quiesce identity or timeout is invalid')
  }
  return Object.freeze({
    attemptId: input.attemptId,
    barrierId: `mutating-operation-epoch:${input.epoch}`,
    epoch: input.epoch
  })
}

function sameIdentity(left, right) {
  return left?.attemptId === right.attemptId && left?.epoch === right.epoch
}

function timeoutPromise(timeoutMs) {
  let timer
  const promise = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new MutatingOperationBarrierError(
          'MUTATION_DRAIN_TIMEOUT',
          'Timed out waiting for Main and Sidecar mutations to drain'
        )
      )
    }, timeoutMs)
  })
  return Object.freeze({
    cancel() {
      clearTimeout(timer)
    },
    promise
  })
}

export function createMutatingOperationBarrier({ operationCatalog, sidecarGate } = {}) {
  const coverage = validateCatalog(operationCatalog)
  const sidecar = validateSidecarGate(sidecarGate)
  const operations = new Map(coverage.map((operation) => [operation.operationId, operation]))
  const mutatingOperationIds = Object.freeze(
    coverage
      .filter((operation) => operation.sideEffect === 'mutating')
      .map((operation) => operation.operationId)
  )
  let activeMainMutations = 0
  let identity = null
  let quiescePromise = null
  let state = 'open'
  const mainDrainWaiters = new Set()

  function resolveMainDrain() {
    if (activeMainMutations !== 0) return
    for (const resolve of mainDrainWaiters) resolve()
    mainDrainWaiters.clear()
  }

  function waitForMainDrain() {
    if (activeMainMutations === 0) return Promise.resolve()
    return new Promise((resolve) => mainDrainWaiters.add(resolve))
  }

  async function runMain(operationId, handler) {
    if (typeof handler !== 'function') {
      fail('INVALID_MUTATION_HANDLER', 'Main operation handler must be a function')
    }
    const operation = operations.get(operationId)
    if (operation === undefined) fail('UNKNOWN_OPERATION', 'Unknown operation ID')
    if (operation.sideEffect === 'mutating' && state !== 'open') {
      fail('MUTATION_GATE_CLOSED', 'Mutating operation gate is closed')
    }
    if (operation.sideEffect !== 'mutating') return handler()

    activeMainMutations += 1
    try {
      return await handler()
    } finally {
      activeMainMutations -= 1
      resolveMainDrain()
    }
  }

  async function quiesce(input) {
    const requestedIdentity = validateQuiesceInput(input)
    if (identity !== null) {
      if (!sameIdentity(identity, requestedIdentity)) {
        fail('MUTATION_BARRIER_MISMATCH', 'Mutation quiesce identity does not match')
      }
      return quiescePromise
    }

    identity = requestedIdentity
    state = 'draining'
    quiescePromise = (async () => {
      try {
        sidecar.close(identity)
      } catch (error) {
        state = 'failed_closed'
        throw new MutatingOperationBarrierError(
          'SIDECAR_MUTATION_GATE_FAILED',
          `Sidecar mutation gate close failed: ${error?.message ?? 'unknown error'}`
        )
      }

      const timeout = timeoutPromise(input.timeoutMs)
      try {
        await Promise.race([
          Promise.all([waitForMainDrain(), sidecar.waitForDrain(identity)]),
          timeout.promise
        ])
        state = 'drained'
        return Object.freeze({
          activeMainMutations,
          attemptId: identity.attemptId,
          epoch: identity.epoch,
          state
        })
      } catch (error) {
        state = 'failed_closed'
        if (error?.code === 'MUTATION_DRAIN_TIMEOUT') throw error
        throw new MutatingOperationBarrierError(
          'SIDECAR_MUTATION_GATE_FAILED',
          `Sidecar mutation drain failed: ${error?.message ?? 'unknown error'}`
        )
      } finally {
        timeout.cancel()
      }
    })()
    return quiescePromise
  }

  return Object.freeze({
    mutatingOperationIds,
    operationCoverage() {
      return coverage
    },
    quiesce,
    runMain,
    snapshot() {
      return Object.freeze({
        activeMainMutations,
        attemptId: identity?.attemptId ?? null,
        epoch: identity?.epoch ?? null,
        state
      })
    }
  })
}
