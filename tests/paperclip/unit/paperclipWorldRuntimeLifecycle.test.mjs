import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const runtimePath = require.resolve('../../../src/main/security/PaperclipWorldRuntime.js')
const sessionPath = require.resolve('../../../src/main/security/PaperclipWorldSession.js')
const protocolPath = require.resolve('../../../src/main/security/paperclipWorldProtocol.js')

function loadRuntimeWithLifecycleFakes() {
  const savedSession = require.cache[sessionPath]
  const savedProtocol = require.cache[protocolPath]
  const savedRuntime = require.cache[runtimePath]
  const sessions = []

  class ProtocolError extends Error {
    constructor(code, options = {}) {
      super(code)
      this.code = code
      this.teardown = options.teardown === true
    }
  }

  class FakeSession {
    constructor(options) {
      this.dispatchPacket = options.dispatchPacket
      this.generation = options.generation
      this.closed = false
      sessions.push(this)
    }

    bootstrap() {}
    registerInstance() {
      if (this.closed) throw new ProtocolError('PORT_CLOSED')
    }
    markReady() {}
    getOperationAuthorityDescriptor() {
      return Object.freeze({})
    }
    snapshot() {
      return Object.freeze({ generation: this.generation, state: this.closed ? 'CLOSED' : 'READY' })
    }
    send() {
      if (this.closed) throw new ProtocolError('PORT_CLOSED')
    }
    async emitPacket(packet) {
      try {
        return await this.dispatchPacket(packet, Object.freeze({
          generation: this.generation,
          instanceId: packet.instanceId,
          sessionId: `session-${this.generation}`
        }))
      } catch (error) {
        if (error?.teardown === true) await this.dispose('dispatcher-failed')
        throw error
      }
    }
    disposeInstance() {
      return this.closed
        ? Promise.reject(new ProtocolError('PORT_CLOSED'))
        : Promise.resolve()
    }
    async dispose() {
      this.closed = true
    }
  }

  require.cache[sessionPath] = {
    exports: {
      PaperclipWorldSession: FakeSession,
      SESSION_STATES: Object.freeze({ CLOSED: 'CLOSED' })
    }
  }
  require.cache[protocolPath] = {
    exports: {
      ProtocolError,
      verifyOperationAuthority() {
        return Object.freeze({
          catalogDigest: 'catalog',
          operationIds: Object.freeze([]),
          registryDigest: 'registry',
          sourceLockDigest: 'source-lock'
        })
      }
    }
  }
  delete require.cache[runtimePath]
  const loaded = require(runtimePath)

  return {
    ...loaded,
    ProtocolError,
    restore() {
      if (savedSession) require.cache[sessionPath] = savedSession
      else delete require.cache[sessionPath]
      if (savedProtocol) require.cache[protocolPath] = savedProtocol
      else delete require.cache[protocolPath]
      if (savedRuntime) require.cache[runtimePath] = savedRuntime
      else delete require.cache[runtimePath]
    },
    sessions
  }
}

function createWindowFixture() {
  const webContents = new EventEmitter()
  webContents.id = 2
  const postedMessages = []
  webContents.postMessage = (...args) => postedMessages.push(args)

  const browserWindow = new EventEmitter()
  browserWindow.id = 1
  let destroyed = false
  Object.defineProperty(browserWindow, 'webContents', {
    get() {
      if (destroyed) throw new TypeError('Object has been destroyed')
      return webContents
    }
  })

  return {
    browserWindow,
    destroyGetter() {
      destroyed = true
    },
    postedMessages,
    webContents
  }
}

function createRuntime(
  createPaperclipWorldRuntime,
  browserWindow,
  injector = { inject: async () => undefined },
  overrides = {}
) {
  return createPaperclipWorldRuntime({
    artifact: {},
    browserWindow,
    createMessageChannel: () => ({ port1: {}, port2: {} }),
    createSessionId: (() => {
      let id = 0
      return () => `session-${++id}`
    })(),
    bootstrapReceiptTimeoutMs: overrides.bootstrapReceiptTimeoutMs ?? 25,
    dispatchPacket: overrides.dispatchPacket ?? (async () => undefined),
    dispatchRequest: async () => undefined,
    initialInstanceIds: ['githave-paperclip-bootstrap'],
    injector,
    manifest: {
      bootstrapChannel: 'paperclip-world:bootstrap',
      globalName: 'paperclipHost',
      protocolVersion: 1,
      worldId: 1001
    },
    operationAuthority: {},
    operationAuthorityDescriptor: {}
  })
}

function bootstrapReceipt(overrides = {}) {
  return {
    protocolVersion: 1,
    generation: 1,
    sequence: 1,
    kind: 'event',
    eventId: 'bootstrap-ready-1',
    eventType: 'runtime.bootstrap.receipt.v1',
    instanceId: 'githave-paperclip-bootstrap',
    payload: { status: 'ready' },
    ...overrides
  }
}

test('waits for the exact bootstrap receipt before injecting the fixed IIFE', async () => {
  const loaded = loadRuntimeWithLifecycleFakes()
  try {
    const fixture = createWindowFixture()
    let injectionCalls = 0
    const runtime = createRuntime(
      loaded.createPaperclipWorldRuntime,
      fixture.browserWindow,
      { inject: async () => { injectionCalls += 1 } }
    )
    runtime.attach()

    fixture.webContents.emit('did-finish-load')
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(injectionCalls, 0)
    assert.equal(fixture.postedMessages.length, 1)
    assert.equal(fixture.postedMessages[0][1].bootstrapInstanceId, 'githave-paperclip-bootstrap')

    await loaded.sessions[0].emitPacket(bootstrapReceipt())
    assert.equal((await runtime.waitForReady()).generation, 1)
    assert.equal(injectionCalls, 1)
    await runtime.dispose('test-complete')
  } finally {
    loaded.restore()
  }
})

test('reports bounded generation stages around bootstrap receipt and IIFE injection', async () => {
  const loaded = loadRuntimeWithLifecycleFakes()
  const originalInfo = console.info
  const observations = []
  console.info = (...args) => observations.push(args)
  try {
    const fixture = createWindowFixture()
    const runtime = createRuntime(loaded.createPaperclipWorldRuntime, fixture.browserWindow)
    runtime.attach()

    fixture.webContents.emit('did-finish-load')
    await new Promise((resolve) => setImmediate(resolve))
    await loaded.sessions[0].emitPacket(bootstrapReceipt())
    await runtime.waitForReady()

    const snapshots = observations
      .filter(([label]) => label === '[PaperclipWorldRuntimeDiagnostics]')
      .map(([, value]) => JSON.parse(value))
    assert.deepEqual(
      snapshots.map(({ stage }) => stage),
      [
        'generation-start',
        'bootstrap-posted',
        'bootstrap-receipt',
        'injection-start',
        'injection-complete',
        'generation-ready'
      ]
    )
    assert.deepEqual(
      snapshots.map((snapshot) => Object.keys(snapshot).sort()),
      snapshots.map(() => ['code', 'generation', 'stage'])
    )
    assert.equal(snapshots.every(({ code, generation }) => code === '' && generation === 1), true)
    await runtime.dispose('test-complete')
  } finally {
    console.info = originalInfo
    loaded.restore()
  }
})

test('fails a generation on missing or duplicate bootstrap receipts', async () => {
  const loaded = loadRuntimeWithLifecycleFakes()
  try {
    const missingFixture = createWindowFixture()
    let missingInjectionCalls = 0
    const missingRuntime = createRuntime(
      loaded.createPaperclipWorldRuntime,
      missingFixture.browserWindow,
      { inject: async () => { missingInjectionCalls += 1 } },
      { bootstrapReceiptTimeoutMs: 10 }
    )
    missingRuntime.attach()
    missingFixture.webContents.emit('did-finish-load')
    await assert.rejects(missingRuntime.waitForReady(), (error) => error?.code === 'DEADLINE_EXCEEDED')
    assert.equal(missingInjectionCalls, 0)
    assert.equal(loaded.sessions[0].closed, true)
    await missingRuntime.dispose('test-complete')

    const duplicateFixture = createWindowFixture()
    const duplicateRuntime = createRuntime(
      loaded.createPaperclipWorldRuntime,
      duplicateFixture.browserWindow
    )
    duplicateRuntime.attach()
    duplicateFixture.webContents.emit('did-finish-load')
    await new Promise((resolve) => setImmediate(resolve))
    await loaded.sessions[1].emitPacket(bootstrapReceipt())
    await duplicateRuntime.waitForReady()
    await assert.rejects(
      loaded.sessions[1].emitPacket(bootstrapReceipt({ sequence: 2, eventId: 'duplicate' })),
      (error) => error?.code === 'INVALID_MESSAGE' && error?.teardown === true
    )
    assert.equal(loaded.sessions[1].closed, true)
    await duplicateRuntime.dispose('test-complete')
  } finally {
    loaded.restore()
  }
})

test('waitForReady rejects a generation whose injection failed before a waiter registered', async () => {
  const loaded = loadRuntimeWithLifecycleFakes()
  try {
    const fixture = createWindowFixture()
    const injectionFailure = new loaded.ProtocolError('BUNDLE_INTEGRITY_FAILED')
    const runtime = createRuntime(
      loaded.createPaperclipWorldRuntime,
      fixture.browserWindow,
      { inject: async () => Promise.reject(injectionFailure) }
    )
    runtime.attach()

    fixture.webContents.emit('did-finish-load')
    await new Promise((resolve) => setImmediate(resolve))
    await loaded.sessions[0].emitPacket(bootstrapReceipt())
    await new Promise((resolve) => setImmediate(resolve))

    const result = await Promise.race([
      runtime.waitForReady().then(
        () => ({ status: 'resolved' }),
        (error) => ({ error, status: 'rejected' })
      ),
      new Promise((resolve) => setTimeout(() => resolve({ status: 'timed-out' }), 25))
    ])
    assert.equal(result.status, 'rejected')
    assert.equal(result.error?.code, 'BUNDLE_INTEGRITY_FAILED')
    await runtime.dispose('test-complete')
  } finally {
    loaded.restore()
  }
})

test('spinner loading without a document navigation preserves the ready generation', async () => {
  const loaded = loadRuntimeWithLifecycleFakes()
  try {
    const fixture = createWindowFixture()
    const runtime = createRuntime(loaded.createPaperclipWorldRuntime, fixture.browserWindow)
    runtime.attach()

    fixture.webContents.emit('did-finish-load')
    await new Promise((resolve) => setImmediate(resolve))
    await loaded.sessions[0].emitPacket(bootstrapReceipt())
    assert.equal((await runtime.waitForReady()).generation, 1)

    fixture.webContents.emit('did-start-loading')
    await new Promise((resolve) => setImmediate(resolve))

    assert.equal(loaded.sessions[0].closed, false)
    assert.equal((await runtime.waitForReady()).generation, 1)
    await runtime.dispose('test-complete')
  } finally {
    loaded.restore()
  }
})

test('waitForReady never returns a disposed full-document navigation session as ready', async () => {
  const loaded = loadRuntimeWithLifecycleFakes()
  const originalInfo = console.info
  const observations = []
  console.info = (...args) => observations.push(args)
  try {
    const fixture = createWindowFixture()
    const runtime = createRuntime(loaded.createPaperclipWorldRuntime, fixture.browserWindow)
    runtime.attach()

    fixture.webContents.emit('did-finish-load')
    await new Promise((resolve) => setImmediate(resolve))
    await loaded.sessions[0].emitPacket(bootstrapReceipt())
    assert.equal((await runtime.waitForReady()).generation, 1)
    fixture.webContents.emit('did-start-navigation', {
      isMainFrame: true,
      isSameDocument: false
    })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(loaded.sessions[0].closed, true)

    const pendingReady = runtime.waitForReady()
    const settledBeforeNextGeneration = await Promise.race([
      pendingReady.then(() => true),
      new Promise((resolve) => setImmediate(() => resolve(false)))
    ])
    assert.equal(
      settledBeforeNextGeneration,
      false,
      'a closed current generation must wait for the next did-finish-load generation'
    )

    const pendingSnapshots = observations
      .filter(([label]) => label === '[PaperclipWorldRuntimeDiagnostics]')
      .map(([, value]) => JSON.parse(value))
    assert.equal(
      pendingSnapshots.some(
        ({ activeGeneration, hasCurrentSession, stage, targetGeneration }) =>
          stage === 'ready-wait' &&
          activeGeneration === 1 &&
          hasCurrentSession === false &&
          targetGeneration === 1
      ),
      true
    )
    assert.equal(
      pendingSnapshots.some(
        ({ activeGeneration, hasCurrentSession, reason, stage }) =>
          stage === 'session-disposed' &&
          activeGeneration === 1 &&
          hasCurrentSession === false &&
          reason === 'reload'
      ),
      true
    )

    fixture.webContents.emit('did-finish-load')
    await new Promise((resolve) => setImmediate(resolve))
    await loaded.sessions[1].emitPacket(bootstrapReceipt({ generation: 2 }))
    assert.equal((await pendingReady).generation, 2)
    assert.equal(loaded.sessions.length, 2)
    await runtime.dispose('test-complete')
  } finally {
    console.info = originalInfo
    loaded.restore()
  }
})

test('window close does not reacquire webContents after Electron destroys it', async () => {
  const loaded = loadRuntimeWithLifecycleFakes()
  try {
    const fixture = createWindowFixture()
    const runtime = createRuntime(loaded.createPaperclipWorldRuntime, fixture.browserWindow)
    runtime.attach()
    fixture.destroyGetter()

    assert.doesNotThrow(() => fixture.browserWindow.emit('closed'))
    await runtime.dispose('test-complete')
  } finally {
    loaded.restore()
  }
})
