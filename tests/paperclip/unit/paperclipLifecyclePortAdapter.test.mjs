import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ADAPTER_PATH = fileURLToPath(new URL(
  '../../../src/main/paperclip/PaperclipLifecyclePortAdapter.js',
  import.meta.url
))

function hasCode(code) {
  return (error) => error?.code === code
}

function fakeScheduler(start = 10_000) {
  let clock = start
  let nextId = 0
  const tasks = new Map()
  return {
    cancelTimeout(id) {
      tasks.delete(id)
    },
    now: () => clock,
    pendingCount: () => tasks.size,
    scheduleTimeout(callback, delayMs) {
      const id = ++nextId
      tasks.set(id, { callback, dueAt: clock + delayMs })
      return id
    },
    advance(milliseconds) {
      clock += milliseconds
      while (true) {
        const ready = [...tasks.entries()]
          .filter(([, task]) => task.dueAt <= clock)
          .sort((left, right) => left[1].dueAt - right[1].dueAt || left[0] - right[0])
        if (ready.length === 0) break
        const [id, task] = ready[0]
        tasks.delete(id)
        task.callback()
      }
    }
  }
}

class FakeRuntime {
  constructor(generation = 7) {
    this.calls = []
    this.generation = generation
    this.instances = new Set()
    this.sent = []
  }

  async waitForReady() {
    this.calls.push(['waitForReady'])
    return { generation: this.generation }
  }

  registerInstance(instanceId) {
    this.calls.push(['registerInstance', instanceId])
    if (this.instances.has(instanceId)) {
      const error = new Error('duplicate instance')
      error.code = 'INVALID_MESSAGE'
      throw error
    }
    this.instances.add(instanceId)
  }

  send(body) {
    this.calls.push(['send', structuredClone(body)])
    this.sent.push(structuredClone(body))
  }

  async disposeInstance(instanceId) {
    this.calls.push(['disposeInstance', instanceId])
    this.instances.delete(instanceId)
  }
}

function location(view, revision, entityIds = {}) {
  return { entityIds, revision, view }
}

function mountInput(instanceId = 'instance-a', revision = 1) {
  return {
    initialLocation: location('tasks', revision, { companyId: 'company-a' }),
    instanceId,
    portalId: `${instanceId}-portal`,
    revision,
    rootId: `${instanceId}-root`,
    theme: 'system'
  }
}

function receipt(command, generation, overrides = {}) {
  const action = command.eventType.split('.')[1]
  return {
    eventType: 'lifecycle.receipt.v1',
    generation,
    instanceId: command.instanceId,
    payload: {
      action,
      code: 'OK',
      commandEventId: command.eventId,
      revision: command.payload.revision,
      status: 'ok'
    },
    ...overrides
  }
}

test('bounds lifecycle commands and resolves only exact verified receipts', async () => {
  assert.equal(
    existsSync(ADAPTER_PATH),
    true,
    'PaperclipLifecyclePortAdapter production module must exist'
  )

  const source = readFileSync(ADAPTER_PATH, 'utf8')
  assert.doesNotMatch(
    source,
    /\.postMessage\b|\.port\b|\.channel\b|\.route\b|\.sequence\b|allocateSequence|MessageChannel|MessagePort|routeId/
  )
  assert.match(
    source,
    /console\.info\s*\(\s*['"]\[PaperclipLifecycleDiagnostics\]['"]\s*,\s*JSON\.stringify\(snapshot\)\s*\)/
  )
  for (const stage of ['command-sent', 'receipt-accepted', 'receipt-rejected', 'command-timeout']) {
    assert.match(source, new RegExp(`recordLifecycleObservation\\(\\s*['"]${stage}['"]`))
  }

  const {
    PaperclipLifecyclePortAdapter,
    PaperclipLifecyclePortAdapterError
  } = await import(pathToFileURL(ADAPTER_PATH).href)
  assert.equal(typeof PaperclipLifecyclePortAdapter, 'function')
  assert.equal(typeof PaperclipLifecyclePortAdapterError, 'function')

  function createFixture(overrides = {}) {
    const scheduler = overrides.scheduler || fakeScheduler()
    const runtime = overrides.runtime || new FakeRuntime(overrides.generation || 7)
    let nextId = 0
    const forcedIds = []
    const adapter = new PaperclipLifecyclePortAdapter({
      cancelTimeout: scheduler.cancelTimeout,
      commandTimeoutMs: 50,
      createCommandId: () => forcedIds.shift() || `command-${++nextId}`,
      maxCompletedCommandIds: 3,
      maxPendingCommands: 2,
      now: scheduler.now,
      runtime,
      scheduleTimeout: scheduler.scheduleTimeout
    })
    return { adapter, forcedIds, runtime, scheduler }
  }

  {
    const { adapter, runtime } = createFixture()
    const driver = adapter.driver()
    assert.deepEqual(Object.keys(driver).sort(), [
      'dispose',
      'ensureInjected',
      'mount',
      'navigate',
      'release',
      'setLocale',
      'setTheme'
    ])
    assert.equal(Object.isFrozen(driver), true)
    assert.equal(driver, adapter.driver())
    assert.deepEqual(await driver.ensureInjected({ verified: true }), { generation: 7 })

    const mounted = driver.mount(mountInput())
    assert.deepEqual(runtime.sent[0], {
      kind: 'event',
      eventId: 'command-1',
      eventType: 'lifecycle.mount.command.v1',
      instanceId: 'instance-a',
      payload: {
        initialLocation: location('tasks', 1, { companyId: 'company-a' }),
        portalId: 'instance-a-portal',
        revision: 1,
        rootId: 'instance-a-root',
        theme: 'system'
      }
    })
    assert.equal(adapter.dispatchReceipt(receipt(runtime.sent[0], 7)), true)
    const mountedResult = await mounted
    assert.deepEqual(mountedResult, { mounted: true })
    assert.equal(Object.isFrozen(mountedResult), true)

    const navigated = driver.navigate({
      instanceId: 'instance-a',
      location: location('project', 2, { projectId: 'project-a' }),
      revision: 2
    })
    assert.equal(adapter.dispatchReceipt(receipt(runtime.sent[1], 7)), true)
    assert.deepEqual(await navigated, { navigated: true })

    const themed = driver.setTheme({ instanceId: 'instance-a', revision: 3, theme: 'dark' })
    assert.equal(adapter.dispatchReceipt(receipt(runtime.sent[2], 7)), true)
    assert.deepEqual(await themed, { applied: true })

    const localized = driver.setLocale({ instanceId: 'instance-a', locale: 'zh-CN', revision: 4 })
    assert.equal(adapter.dispatchReceipt(receipt(runtime.sent[3], 7)), true)
    assert.deepEqual(await localized, { applied: true })

    const disposed = driver.dispose({ instanceId: 'instance-a', revision: 5 })
    assert.equal(adapter.dispatchReceipt(receipt(runtime.sent[4], 7)), true)
    assert.deepEqual(await disposed, { disposed: true })
    assert.deepEqual(
      runtime.calls.filter(([name]) => name === 'registerInstance' || name === 'disposeInstance'),
      [
        ['registerInstance', 'instance-a'],
        ['disposeInstance', 'instance-a']
      ]
    )
    assert.equal(await driver.release(), undefined)
    assert.deepEqual(adapter.snapshot(), {
      completedCommandIds: ['command-3', 'command-4', 'command-5'],
      generation: 7,
      instanceIds: [],
      pendingCommandCount: 0,
      state: 'READY'
    })
    assert.equal(
      runtime.sent.some((entry) =>
        /"(?:channel|port|route|routeId|sequence)"\s*:/i.test(JSON.stringify(entry))
      ),
      false
    )
  }

  {
    const { adapter, forcedIds, runtime } = createFixture({ generation: 9 })
    const driver = adapter.driver()
    await driver.ensureInjected({ verified: true })
    const first = driver.mount(mountInput('instance-a'))
    const firstCommand = runtime.sent[0]
    adapter.dispatchReceipt(receipt(firstCommand, 9))
    await first
    assert.throws(
      () => adapter.dispatchReceipt(receipt(firstCommand, 9)),
      (error) => error instanceof PaperclipLifecyclePortAdapterError && error.code === 'INVALID_LIFECYCLE'
    )

    forcedIds.push(firstCommand.eventId)
    await assert.rejects(driver.mount(mountInput('instance-duplicate')), hasCode('INVALID_LIFECYCLE'))
    assert.equal(runtime.instances.has('instance-duplicate'), false)

    const second = driver.mount(mountInput('instance-b'))
    const third = driver.mount(mountInput('instance-c'))
    await assert.rejects(driver.mount(mountInput('instance-d')), hasCode('INVALID_LIFECYCLE'))
    assert.equal(adapter.snapshot().pendingCommandCount, 2)

    assert.throws(
      () => adapter.dispatchReceipt(receipt(runtime.sent[1], 9, { instanceId: 'instance-wrong' })),
      hasCode('INVALID_LIFECYCLE')
    )
    await assert.rejects(second, hasCode('INVALID_LIFECYCLE'))
    assert.equal(adapter.dispatchReceipt(receipt(runtime.sent[2], 9)), true)
    await third
    assert.equal(adapter.snapshot().pendingCommandCount, 0)
  }

  for (const mutate of [
    (value) => { value.generation += 1 },
    (value) => { value.payload.action = 'navigate' },
    (value) => { value.payload.revision += 1 },
    (value) => {
      value.payload.code = 'MOUNT_FAILED'
      value.payload.status = 'ok'
    }
  ]) {
    const { adapter, runtime } = createFixture()
    const driver = adapter.driver()
    await driver.ensureInjected({ verified: true })
    const pending = driver.mount(mountInput())
    const invalid = receipt(runtime.sent[0], 7)
    mutate(invalid)
    assert.throws(() => adapter.dispatchReceipt(invalid), hasCode('INVALID_LIFECYCLE'))
    await assert.rejects(pending, hasCode('INVALID_LIFECYCLE'))
  }

  {
    const scheduler = fakeScheduler()
    const runtime = new FakeRuntime(11)
    const { adapter } = createFixture({ runtime, scheduler })
    const driver = adapter.driver()
    await driver.ensureInjected({ verified: true })

    const expiring = driver.mount(mountInput('instance-timeout'))
    const expired = assert.rejects(expiring, hasCode('DEADLINE_EXCEEDED'))
    scheduler.advance(50)
    await expired
    assert.equal(scheduler.pendingCount(), 0)
    assert.equal(runtime.instances.has('instance-timeout'), false)

    const reloading = driver.mount(mountInput('instance-reload'))
    const reloaded = assert.rejects(reloading, hasCode('PORT_CLOSED'))
    runtime.generation = 12
    assert.deepEqual(await driver.ensureInjected({ verified: true }), { generation: 12 })
    await reloaded
    assert.equal(runtime.instances.has('instance-reload'), false)

    const closing = driver.mount(mountInput('instance-close'))
    const closed = assert.rejects(closing, hasCode('PORT_CLOSED'))
    await adapter.dispose('fixture-complete')
    await closed
    assert.equal(runtime.instances.has('instance-close'), false)
    assert.equal(adapter.snapshot().state, 'CLOSED')
    await assert.rejects(driver.mount(mountInput('instance-after-close')), hasCode('PORT_CLOSED'))
  }
})
