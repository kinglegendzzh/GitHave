const ACTIONS = Object.freeze({
  dispose: Object.freeze({ eventType: 'lifecycle.dispose.command.v1', resultKey: 'disposed' }),
  mount: Object.freeze({ eventType: 'lifecycle.mount.command.v1', resultKey: 'mounted' }),
  navigate: Object.freeze({ eventType: 'lifecycle.navigate.command.v1', resultKey: 'navigated' }),
  locale: Object.freeze({ eventType: 'lifecycle.locale.command.v1', resultKey: 'applied' }),
  theme: Object.freeze({ eventType: 'lifecycle.theme.command.v1', resultKey: 'applied' })
})

const RECEIPT_CODES = new Set([
  'INVALID_LIFECYCLE',
  'MOUNT_FAILED',
  'OK',
  'STALE_REVISION',
  'UNKNOWN_INSTANCE'
])

export class PaperclipLifecyclePortAdapterError extends Error {
  constructor(code) {
    super(code)
    this.name = 'PaperclipLifecyclePortAdapterError'
    this.code = code
  }
}

function fail(code = 'INVALID_LIFECYCLE') {
  throw new PaperclipLifecyclePortAdapterError(code)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasExactKeys(value, expected) {
  if (!isPlainObject(value)) return false
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) return false
  const sorted = [...actual].sort()
  const wanted = [...expected].sort()
  return sorted.length === wanted.length && sorted.every((key, index) => key === wanted[index])
}

function isIdentifier(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
  )
}

function isRevision(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function normalizeError(error, fallback = 'INVALID_LIFECYCLE') {
  if (error instanceof PaperclipLifecyclePortAdapterError) return error
  const code = typeof error?.code === 'string' ? error.code : fallback
  if (
    [
      'DEADLINE_EXCEEDED',
      'INVALID_LIFECYCLE',
      'PORT_CLOSED',
      'STALE_REVISION',
      'UNKNOWN_INSTANCE'
    ].includes(code)
  ) {
    return new PaperclipLifecyclePortAdapterError(code)
  }
  return new PaperclipLifecyclePortAdapterError(fallback)
}

function cloneJson(value) {
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    fail()
  }
}

function recordLifecycleObservation(stage, entry, pendingCommandCount, code = '') {
  const snapshot = Object.freeze({
    action: entry?.action ?? '',
    code,
    generation: entry?.generation ?? 0,
    pendingCommandCount,
    revision: entry?.revision ?? 0,
    stage
  })
  console.info('[PaperclipLifecycleDiagnostics]', JSON.stringify(snapshot))
}

function commandPayload(action, input) {
  if (!isPlainObject(input) || !isIdentifier(input.instanceId) || !isRevision(input.revision)) {
    fail()
  }
  let expected
  if (action === 'mount') {
    expected = ['initialLocation', 'instanceId', 'portalId', 'revision', 'rootId', 'theme']
  } else if (action === 'navigate') {
    expected = ['instanceId', 'location', 'revision']
  } else if (action === 'locale') {
    expected = ['instanceId', 'locale', 'revision']
  } else if (action === 'theme') {
    expected = ['instanceId', 'revision', 'theme']
  } else {
    expected = ['instanceId', 'revision']
  }
  if (!hasExactKeys(input, expected)) fail()
  const payload = cloneJson(input)
  delete payload.instanceId
  return payload
}

export class PaperclipLifecyclePortAdapter {
  #cancelTimeout
  #commandTimeoutMs
  #completed = { queue: [], set: new Set() }
  #createCommandId
  #driver
  #generation = null
  #instances = new Set()
  #maxCompletedCommandIds
  #maxPendingCommands
  #now
  #pending = new Map()
  #runtime
  #scheduleTimeout
  #state = 'NEW'

  constructor(options) {
    if (!isPlainObject(options)) fail()
    const {
      cancelTimeout,
      commandTimeoutMs,
      createCommandId,
      maxCompletedCommandIds,
      maxPendingCommands,
      now,
      runtime,
      scheduleTimeout
    } = options
    if (
      !runtime ||
      typeof runtime.waitForReady !== 'function' ||
      typeof runtime.send !== 'function' ||
      typeof runtime.registerInstance !== 'function' ||
      typeof runtime.disposeInstance !== 'function' ||
      typeof createCommandId !== 'function' ||
      typeof now !== 'function' ||
      typeof scheduleTimeout !== 'function' ||
      typeof cancelTimeout !== 'function' ||
      !Number.isSafeInteger(commandTimeoutMs) ||
      commandTimeoutMs < 1 ||
      !Number.isSafeInteger(maxPendingCommands) ||
      maxPendingCommands < 1 ||
      !Number.isSafeInteger(maxCompletedCommandIds) ||
      maxCompletedCommandIds < 1
    ) {
      fail()
    }
    this.#runtime = runtime
    this.#createCommandId = createCommandId
    this.#now = now
    this.#scheduleTimeout = scheduleTimeout
    this.#cancelTimeout = cancelTimeout
    this.#commandTimeoutMs = commandTimeoutMs
    this.#maxPendingCommands = maxPendingCommands
    this.#maxCompletedCommandIds = maxCompletedCommandIds

    this.#driver = Object.freeze({
      dispose: Object.freeze((input) => this.#invokeCommand('dispose', input)),
      ensureInjected: Object.freeze((runtimeManifest) => {
        void runtimeManifest
        return this.#ensureReady()
      }),
      mount: Object.freeze((input) => this.#invokeCommand('mount', input)),
      navigate: Object.freeze((input) => this.#invokeCommand('navigate', input)),
      release: Object.freeze(() => this.#release()),
      setLocale: Object.freeze((input) => this.#invokeCommand('locale', input)),
      setTheme: Object.freeze((input) => this.#invokeCommand('theme', input))
    })
  }

  driver() {
    return this.#driver
  }

  async #ensureReady() {
    this.#assertOpen()
    const ready = await this.#runtime.waitForReady()
    if (!isPlainObject(ready) || !Number.isSafeInteger(ready.generation) || ready.generation < 1) {
      fail()
    }
    if (this.#generation !== null && this.#generation !== ready.generation) {
      await this.#resetForGeneration()
    }
    this.#generation = ready.generation
    this.#state = 'READY'
    return Object.freeze({ generation: ready.generation })
  }

  #invokeCommand(action, input) {
    try {
      return this.#beginCommand(action, input)
    } catch (error) {
      return Promise.reject(normalizeError(error))
    }
  }

  #beginCommand(action, input) {
    this.#assertReady()
    if (!Object.hasOwn(ACTIONS, action)) fail()
    if (this.#pending.size >= this.#maxPendingCommands) fail()

    const payload = commandPayload(action, input)
    const instanceId = input.instanceId
    if (action === 'mount') {
      if (this.#instances.has(instanceId)) fail()
    } else if (!this.#instances.has(instanceId)) {
      fail('UNKNOWN_INSTANCE')
    }

    const commandId = this.#createCommandId()
    if (
      !isIdentifier(commandId) ||
      this.#pending.has(commandId) ||
      this.#completed.set.has(commandId)
    ) {
      fail()
    }

    if (action === 'mount') {
      try {
        this.#runtime.registerInstance(instanceId)
        this.#instances.add(instanceId)
      } catch (error) {
        throw normalizeError(error)
      }
    }

    let resolveCommand
    let rejectCommand
    const promise = new Promise((resolve, reject) => {
      resolveCommand = resolve
      rejectCommand = reject
    })
    const entry = {
      action,
      commandId,
      deadlineMs: this.#now() + this.#commandTimeoutMs,
      generation: this.#generation,
      instanceId,
      reject: rejectCommand,
      resolve: resolveCommand,
      revision: input.revision,
      timer: null
    }
    this.#pending.set(commandId, entry)
    try {
      this.#runtime.send({
        kind: 'event',
        eventId: commandId,
        eventType: ACTIONS[action].eventType,
        instanceId,
        payload
      })
      entry.timer = this.#scheduleTimeout(
        () => this.#expire(commandId, entry),
        this.#commandTimeoutMs
      )
      recordLifecycleObservation('command-sent', entry, this.#pending.size)
    } catch (error) {
      this.#pending.delete(commandId)
      this.#clearTimer(entry)
      if (action === 'mount') void this.#removeInstance(instanceId)
      throw normalizeError(error)
    }
    return promise
  }

  dispatchReceipt(value) {
    this.#assertReady()
    if (
      !hasExactKeys(value, ['eventType', 'generation', 'instanceId', 'payload']) ||
      value.eventType !== 'lifecycle.receipt.v1' ||
      !isPlainObject(value.payload) ||
      !hasExactKeys(value.payload, [
        'action',
        'code',
        'commandEventId',
        'revision',
        'status'
      ])
    ) {
      fail()
    }
    const commandId = value.payload.commandEventId
    if (!isIdentifier(commandId)) fail()
    const entry = this.#pending.get(commandId)
    if (!entry) fail()

    const validStatus =
      (value.payload.status === 'ok' && value.payload.code === 'OK') ||
      (value.payload.status === 'error' && value.payload.code !== 'OK')
    if (
      value.generation !== entry.generation ||
      value.generation !== this.#generation ||
      value.instanceId !== entry.instanceId ||
      value.payload.action !== entry.action ||
      value.payload.revision !== entry.revision ||
      !RECEIPT_CODES.has(value.payload.code) ||
      !validStatus
    ) {
      const error = new PaperclipLifecyclePortAdapterError('INVALID_LIFECYCLE')
      recordLifecycleObservation(
        'receipt-rejected',
        entry,
        this.#pending.size,
        'INVALID_LIFECYCLE'
      )
      this.#rejectEntry(entry, error)
      throw error
    }

    recordLifecycleObservation(
      'receipt-accepted',
      entry,
      this.#pending.size,
      value.payload.code
    )
    this.#finishEntry(entry)
    if (value.payload.status === 'error') {
      const error = new PaperclipLifecyclePortAdapterError(value.payload.code)
      if (entry.action === 'mount') void this.#removeInstance(entry.instanceId)
      entry.reject(error)
      return true
    }

    const result = Object.freeze({ [ACTIONS[entry.action].resultKey]: true })
    if (entry.action === 'dispose') {
      Promise.resolve(this.#removeInstance(entry.instanceId)).then(
        () => entry.resolve(result),
        () => entry.reject(new PaperclipLifecyclePortAdapterError('INVALID_LIFECYCLE'))
      )
    } else {
      entry.resolve(result)
    }
    return true
  }

  snapshot() {
    return Object.freeze({
      completedCommandIds: Object.freeze([...this.#completed.queue]),
      generation: this.#generation,
      instanceIds: Object.freeze([...this.#instances].sort()),
      pendingCommandCount: this.#pending.size,
      state: this.#state
    })
  }

  async dispose(reason = 'dispose') {
    void reason
    if (this.#state === 'CLOSED') return
    this.#state = 'CLOSED'
    const error = new PaperclipLifecyclePortAdapterError('PORT_CLOSED')
    for (const entry of [...this.#pending.values()]) this.#rejectEntry(entry, error)
    await this.#disposeInstances()
    this.#completed.queue.length = 0
    this.#completed.set.clear()
    this.#generation = null
  }

  async #release() {
    this.#assertReady()
    if (this.#pending.size !== 0 || this.#instances.size !== 0) fail()
  }

  #assertOpen() {
    if (this.#state === 'CLOSED') fail('PORT_CLOSED')
  }

  #assertReady() {
    this.#assertOpen()
    if (this.#state !== 'READY' || this.#generation === null) fail('PORT_CLOSED')
  }

  #expire(commandId, entry) {
    if (this.#pending.get(commandId) !== entry) return
    const error = new PaperclipLifecyclePortAdapterError('DEADLINE_EXCEEDED')
    recordLifecycleObservation('command-timeout', entry, this.#pending.size, error.code)
    this.#rejectEntry(entry, error)
  }

  #rejectEntry(entry, error) {
    if (this.#pending.get(entry.commandId) !== entry) return
    this.#finishEntry(entry)
    if (entry.action === 'mount') void this.#removeInstance(entry.instanceId)
    entry.reject(error)
  }

  #finishEntry(entry) {
    this.#clearTimer(entry)
    this.#pending.delete(entry.commandId)
    this.#appendCompleted(entry.commandId)
  }

  #clearTimer(entry) {
    if (!entry || entry.timer === null) return
    const timer = entry.timer
    entry.timer = null
    try {
      this.#cancelTimeout(timer)
    } catch {
      // A trusted scheduler cannot preserve terminal command authority.
    }
  }

  #appendCompleted(commandId) {
    if (this.#completed.set.has(commandId)) return
    this.#completed.set.add(commandId)
    this.#completed.queue.push(commandId)
    while (this.#completed.queue.length > this.#maxCompletedCommandIds) {
      this.#completed.set.delete(this.#completed.queue.shift())
    }
  }

  async #removeInstance(instanceId) {
    if (!this.#instances.has(instanceId)) return
    this.#instances.delete(instanceId)
    try {
      await this.#runtime.disposeInstance(instanceId)
    } catch {
      // Local ownership is revoked even if the runtime is already closing.
    }
  }

  async #disposeInstances() {
    const instanceIds = [...this.#instances]
    this.#instances.clear()
    await Promise.allSettled(instanceIds.map((instanceId) => this.#runtime.disposeInstance(instanceId)))
  }

  async #resetForGeneration() {
    const error = new PaperclipLifecyclePortAdapterError('PORT_CLOSED')
    for (const entry of [...this.#pending.values()]) this.#rejectEntry(entry, error)
    await this.#disposeInstances()
    this.#completed.queue.length = 0
    this.#completed.set.clear()
  }
}
