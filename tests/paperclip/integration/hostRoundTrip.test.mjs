import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'

import {
  canonicalCatalogDigest,
  canonicalRegistryDigest
} from '../../../scripts/paperclip/verify-operation-catalog.mjs'
import { canonicalSourceLockDigest } from '../../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const terminalPath = path.join(repositoryRoot, 'src/renderer/src/utils/terminal.js')
const fileBrowserPath = path.join(repositoryRoot, 'src/renderer/src/views3/FileBrowser.vue')
const reviewPath = path.join(repositoryRoot, 'src/renderer/src/views3/PaperclipReview.vue')
const surfaceManifest = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-surface-capabilities.json'), 'utf8')
)
const catalog = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-operations.json'), 'utf8')
)
const registry = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-schemas.json'), 'utf8')
)
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'), 'utf8')
)

const require = createRequire(import.meta.url)
const { PaperclipWorldSession } = require('../../../src/main/security/PaperclipWorldSession.js')
const { loadCapabilityManifest } = require('../../../src/main/security/paperclipWorldProtocol.js')
const { HostBridge } = await import(
  pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/HostBridge.js')).href
)
const { HostResourceBroker } = await import(
  pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/HostResourceBroker.js')).href
)

const manifest = loadCapabilityManifest()
const NOW = 10_000
const GENERATION = 7
const shellContract = surfaceManifest.globals.find(
  (entry) => entry.globalName === 'githavePaperclipShell'
)
const resourceContract = surfaceManifest.globals.find(
  (entry) => entry.globalName === 'githavePaperclipResources'
)
const shellMethod = (key) => shellContract.methods.find((entry) => entry.key === key)
const resourceMethod = (key) => resourceContract.methods.find((entry) => entry.key === key)

function fullOperationAuthority() {
  return {
    catalog: structuredClone(catalog),
    registry: structuredClone(registry),
    sourceLock: structuredClone(sourceLock),
    runtimeManifest: {
      protocolVersion: catalog.protocolVersion,
      source: structuredClone(sourceLock.source),
      sourceLockDigest: canonicalSourceLockDigest(sourceLock),
      operationCatalog: {
        canonicalSha256: canonicalCatalogDigest(catalog),
        catalogVersion: catalog.catalogVersion,
        coverageEvidenceDigest: sourceLock.operationCatalog.coverageEvidenceDigest,
        path: sourceLock.operationCatalog.path
      },
      operationSchemaRegistry: {
        canonicalSha256: canonicalRegistryDigest(registry),
        catalogVersion: registry.catalogVersion,
        path: sourceLock.operationSchemaRegistry.path,
        schemaVersion: registry.schemaVersion
      }
    }
  }
}

function publicOperationAuthority() {
  return {
    catalog: {
      canonicalSha256: canonicalCatalogDigest(catalog),
      catalogVersion: catalog.catalogVersion,
      operations: catalog.operations.map((operation) => ({
        operationId: operation.operationId,
        capabilityMethod: operation.capabilityMethod,
        requestSchemaId: operation.requestSchemaId,
        responseSchemaId: operation.responseSchemaId,
        eventSchemaId: operation.eventSchemaId,
        stream: operation.stream,
        maxRequestBytes: operation.maxRequestBytes,
        maxResponseBytes: operation.maxResponseBytes,
        maxFrameBytes: operation.maxFrameBytes,
        timeoutMs: operation.timeoutMs,
        initialCreditBytes: operation.initialCreditBytes
      })),
      protocolVersion: catalog.protocolVersion,
      sourceLockDigest: canonicalSourceLockDigest(sourceLock),
      sourceTree: catalog.sourceTree
    },
    registry: {
      canonicalSha256: canonicalRegistryDigest(registry),
      document: structuredClone(registry)
    }
  }
}

class FakePort extends EventEmitter {
  sent = []
  closed = false

  close() {
    this.closed = true
  }

  postMessage(packet) {
    this.sent.push(structuredClone(packet))
  }

  start() {}
}

class FakeDocument {
  constructor() {
    this.hidden = false
    this.visibilityState = 'visible'
    this.focused = true
    this.listeners = new Map()
  }

  addEventListener(type, listener, options = {}) {
    const phase = options === true || options?.capture === true ? 'capture' : 'bubble'
    const entries = this.listeners.get(type) || { capture: [], bubble: [] }
    entries[phase].push(listener)
    this.listeners.set(type, entries)
  }

  removeEventListener(type, listener, options = {}) {
    const phase = options === true || options?.capture === true ? 'capture' : 'bubble'
    const entries = this.listeners.get(type)
    if (!entries) return
    entries[phase] = entries[phase].filter((entry) => entry !== listener)
  }

  dispatch(type, event, targetListener = () => undefined) {
    const entries = this.listeners.get(type) || { capture: [], bubble: [] }
    for (const listener of entries.capture) listener(event)
    const result = targetListener(event)
    for (const listener of entries.bubble) listener(event)
    return result
  }

  hasFocus() {
    return this.focused
  }
}

function clickEvent(controlId, overrides = {}) {
  const target = { id: controlId, tagName: 'BUTTON' }
  return {
    button: 0,
    composedPath: () => [target, { id: 'tab-a' }],
    detail: 1,
    isTrusted: true,
    target,
    ...overrides
  }
}

function createPreloadHarness(invoke) {
  const document = new FakeDocument()
  const exposures = []
  const invocations = []
  const ipcRenderer = new EventEmitter()
  let clickNonce = 0
  const userActivation = { isActive: true }
  ipcRenderer.removeAllListeners = ipcRenderer.removeAllListeners.bind(ipcRenderer)
  ipcRenderer.removeListener = ipcRenderer.removeListener.bind(ipcRenderer)
  ipcRenderer.once = ipcRenderer.once.bind(ipcRenderer)
  ipcRenderer.send = () => undefined
  ipcRenderer.sendSync = () => undefined
  ipcRenderer.postMessage = () => undefined
  ipcRenderer.invoke = async (channel, input) => {
    invocations.push({ channel, input: structuredClone(input) })
    return invoke(channel, structuredClone(input), ipcRenderer)
  }

  const contextBridge = {
    exposeInIsolatedWorld() {
      throw new Error('Main World preload must not expose Paperclip resources in world 1001')
    },
    exposeInMainWorld(globalName, api) {
      exposures.push({ api, globalName })
    }
  }
  const mockStats = {
    isDirectory: () => false,
    isFile: () => true,
    size: 11 * 1024 * 1024
  }
  const mockFs = {
    promises: {
      readFile: async () => Buffer.from('fixture'),
      stat: async () => mockStats
    },
    readFileSync: fs.readFileSync,
    statSync: () => mockStats
  }
  const mockPath = {
    basename: path.basename,
    dirname: path.dirname,
    extname: path.extname,
    isAbsolute: path.isAbsolute,
    join: path.join,
    normalize: path.normalize,
    relative: path.relative,
    resolve: path.resolve,
    sep: path.sep
  }
  const electron = {
    contextBridge,
    ipcRenderer,
    shell: {},
    webUtils: { getPathForFile: () => '/fixture/file' }
  }
  const context = vm.createContext({
    Buffer,
    URL,
    clearInterval,
    clearTimeout,
    console: { debug() {}, error() {}, info() {}, log() {}, warn() {} },
    document,
    navigator: { userActivation },
    process: { env: {}, platform: 'darwin' },
    setInterval,
    setTimeout
  })
  vm.runInContext(
    'globalThis.structuredClone = (value) => JSON.parse(JSON.stringify(value))',
    context
  )
  const moduleCache = new Map()

  function resolveLocalModule(specifier, parentPath) {
    const unresolved = path.resolve(path.dirname(parentPath), specifier)
    for (const candidate of [unresolved, `${unresolved}.js`, `${unresolved}.json`]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
    }
    throw new Error(`unresolved preload module: ${specifier}`)
  }

  function loadModule(filePath) {
    if (filePath.endsWith('.json')) {
      return vm.runInContext(
        `JSON.parse(${JSON.stringify(fs.readFileSync(filePath, 'utf8'))})`,
        context
      )
    }
    if (moduleCache.has(filePath)) return moduleCache.get(filePath).exports
    const module = { exports: {} }
    moduleCache.set(filePath, module)
    const source = fs.readFileSync(filePath, 'utf8')
    const localRequire = (specifier) => {
      if (specifier === 'electron') return electron
      if (specifier === 'fs' || specifier === 'node:fs') return mockFs
      if (specifier === 'os' || specifier === 'node:os') {
        return { homedir: () => '/fixture/home', tmpdir: () => '/fixture/tmp' }
      }
      if (specifier === 'path' || specifier === 'node:path') return mockPath
      if (specifier === 'node:crypto') {
        return { randomUUID: () => `click-nonce-${++clickNonce}` }
      }
      if (specifier.startsWith('.')) return loadModule(resolveLocalModule(specifier, filePath))
      throw new Error(`unexpected preload dependency: ${specifier}`)
    }
    const wrapper = vm.runInContext(
      `(function (require, module, exports, __filename, __dirname) {\n${source}\n})`,
      context,
      { filename: filePath }
    )
    wrapper(localRequire, module, module.exports, filePath, path.dirname(filePath))
    return module.exports
  }

  loadModule(preloadPath)
  const byName = new Map(exposures.map((entry) => [entry.globalName, entry.api]))
  assert.ok(byName.has('githavePaperclipShell'))
  assert.ok(byName.has('githavePaperclipResources'))
  return {
    document,
    invocations,
    ipcRenderer,
    resources: byName.get('githavePaperclipResources'),
    shell: byName.get('githavePaperclipShell'),
    userActivation
  }
}

function entityIds(extra = {}) {
  return {
    companyId: 'company-a',
    projectId: 'project-a',
    issueId: 'issue-a',
    workspaceId: 'workspace-a',
    ...extra
  }
}

function privateBinding(ids) {
  return {
    ...ids,
    workspaceRevision: 5,
    authorityPath: '/private/worktree',
    terminalAuthority: { cwd: '/private/worktree', executable: '/bin/zsh' },
    fileAuthority: { root: '/private/worktree', fileId: ids.fileId },
    snapshotAuthority: {
      snapshotId: 'snapshot-private-a',
      snapshotRequestId: ids.snapshotRequestId
    }
  }
}

function verifiedReviewDocument() {
  const digest = 'a'.repeat(64)
  return {
    schemaVersion: 1,
    reviewId: 'review-a',
    consistency: 'managed_snapshot',
    workspaceRevision: 5,
    snapshot: {
      snapshotId: 'snapshot-a',
      contentDigest: digest,
      workspaceRevision: 5,
      backendId: 'snapshot-backend-a',
      backendVersion: '1.0.0',
      sourceIdentity: 'source-a',
      snapshotIdentity: 'snapshot-identity-a',
      captureBoundary: 'atomic-boundary-a',
      verificationResult: 'verified_atomic'
    },
    diffDocument: {
      schemaVersion: 1,
      contentDigest: digest,
      provenance: { baseObjectId: null, headObjectId: 'head-a' },
      files: []
    },
    verificationPolicy: {
      policyId: 'policy-a',
      policyVersion: 1,
      policyDigest: 'b'.repeat(64),
      requirements: [
        {
          requirementId: 'requirement-a',
          commandId: 'command-a',
          trustedProducerId: 'producer-a'
        }
      ]
    },
    evidence: [
      {
        evidenceId: 'evidence-a',
        commandId: 'command-a',
        producer: {
          producerId: 'producer-a',
          version: '1.0.0',
          executableDigest: 'c'.repeat(64)
        },
        result: 'passed',
        subjectSnapshotId: 'snapshot-a',
        subjectContentDigest: digest,
        subjectWorkspaceRevision: 5,
        binding: 'bound',
        observedAt: '2026-08-17T00:00:00.000Z'
      }
    ],
    verificationStatus: 'verified_snapshot',
    observedAt: '2026-08-17T00:00:00.000Z'
  }
}

function ownerFor(instanceId) {
  return {
    webContentsId: 41,
    frameRoutingId: 17,
    tabId: instanceId === 'instance-b' ? 'tab-b' : 'tab-a',
    instanceId,
    generation: GENERATION
  }
}

function createIntegrationHarness() {
  let clock = NOW
  let idCounter = 0
  let intentCounter = 0
  let eventCounter = 0
  let currentOwner = ownerFor('instance-a')
  const terminalCalls = []
  const terminalListeners = new Map()
  const publicEvents = []
  const acknowledgements = []
  const bindingQueries = []
  const privateChallenges = []

  const broker = new HostResourceBroker({
    createId: () => `opaque-${++idCounter}`,
    now: () => clock,
    resolveWorkspaceBinding: async (ids) => {
      bindingQueries.push(structuredClone(ids))
      return privateBinding(ids)
    },
    terminalProvider: {
      async open(binding) {
        terminalCalls.push({ method: 'open', binding })
        return { handleId: `terminal-${terminalCalls.length}` }
      },
      async write(handle, data) {
        terminalCalls.push({ method: 'write', handle, data })
        return Buffer.byteLength(data, 'utf8')
      },
      async resize(handle, cols, rows) {
        terminalCalls.push({ method: 'resize', handle, cols, rows })
        return true
      },
      subscribe(handle, listener) {
        terminalListeners.set(handle.handleId, listener)
        return () => terminalListeners.delete(handle.handleId)
      },
      async close(handle) {
        terminalCalls.push({ method: 'close', handle })
        terminalListeners.delete(handle.handleId)
      }
    },
    fileProvider: {
      async list() {
        return {
          entries: [
            {
              authority: { absolutePath: '/private/worktree/src/index.js' },
              displayName: 'index.js',
              displayRelativeName: 'src/index.js',
              kind: 'file',
              mimeType: 'text/javascript',
              size: 1
            }
          ],
          nextCursor: null
        }
      },
      async read(_binding, authority) {
        assert.equal(authority.absolutePath, '/private/worktree/src/index.js')
        return { bytesBase64: 'YQ==', eof: true, contentDigest: 'd'.repeat(64) }
      }
    },
    reviewProvider: {
      async get() {
        return verifiedReviewDocument()
      }
    }
  })

  let preload
  const invoke = async (channel, input, ipcRenderer) => {
    if (channel === shellMethod('ackHostIntent').channel) {
      acknowledgements.push(input)
      return { acknowledged: true }
    }
    if (channel === 'githave-paperclip-activation:redeem') {
      return broker.consumeTerminalActivation(input, currentOwner)
    }
    if (channel === shellMethod('redeemLaunchGrant').channel) {
      const result = await broker.redeemGrant(input, currentOwner)
      if (result.resourceKind === 'terminal') {
        await broker.onTerminalEvent(
          { resourceSessionId: result.resourceSessionId },
          currentOwner,
          (event) => ipcRenderer.emit(resourceMethod('onTerminalEvent').channel, {}, event)
        )
      }
      return result
    }
    const brokerMethod = {
      [resourceMethod('writeTerminal').channel]: 'writeTerminal',
      [resourceMethod('resizeTerminal').channel]: 'resizeTerminal',
      [resourceMethod('listFiles').channel]: 'listFiles',
      [resourceMethod('readFileChunk').channel]: 'readFileChunk',
      [resourceMethod('getReviewDocument').channel]: 'getReviewDocument',
      [resourceMethod('closeSession').channel]: 'closeSession'
    }[channel]
    if (brokerMethod !== undefined) return broker[brokerMethod](input, currentOwner)
    throw new Error(`unexpected integration IPC: ${channel}`)
  }
  preload = createPreloadHarness(invoke)

  const bridge = new HostBridge({
    resolveWorkspaceBinding: async (ids) => privateBinding(ids),
    createIntentId: async () => `intent-${++intentCounter}`,
    issueLaunchGrant: async ({ intent, owner, entityIds: ids, workspaceBinding }) => {
      const trustedOwner = ownerFor(owner.instanceId)
      const activationControlId = `terminal-control-${owner.instanceId}-${intentCounter}`
      const challengeId = `challenge-${owner.instanceId}-${intentCounter}`
      const launchGrantId = broker.issueGrant({
        intent,
        owner: trustedOwner,
        entityIds: ids,
        workspaceBinding,
        expiresAt: clock + 5_000,
        activation: intent === 'terminal.pending' ? { activationControlId, challengeId } : null
      })
      if (intent === 'terminal.pending') {
        const challenge = {
          activationControlId,
          challengeId,
          generation: owner.generation,
          instanceId: owner.instanceId,
          method: 'host.openTerminal',
          protocolVersion: 1,
          requestPayload: entityIds()
        }
        privateChallenges.push(challenge)
        preload.ipcRenderer.emit('githave-paperclip-activation:nonce', {}, challenge)
      }
      return launchGrantId
    },
    emitHostIntent: async (intent, owner) => {
      const activation = privateChallenges.at(-1)
      const event = {
        entityIds: intent.entityIds,
        eventId: `event-${++eventCounter}`,
        generation: owner.generation,
        instanceId: owner.instanceId,
        intent: intent.intent,
        revision: 5,
        launchGrantId: intent.launchGrantId,
        ...(intent.intent === 'terminal.pending'
          ? { activationControlId: activation.activationControlId }
          : {})
      }
      preload.ipcRenderer.emit(shellMethod('onHostIntent').channel, {}, event)
    }
  })

  const port = new FakePort()
  const session = new PaperclipWorldSession({
    port,
    webContentsId: 41,
    ownerWindowId: 9,
    sessionId: 'world-session-7',
    generation: GENERATION,
    manifest,
    operationAuthority: fullOperationAuthority(),
    operationAuthorityDescriptor: publicOperationAuthority(),
    now: () => clock,
    scheduleTimeout: () => 1,
    cancelTimeout: () => undefined,
    createRequestId: () => 'unused-main-request',
    dispatchRequest: async (packet) => {
      await bridge.handle({
        method: packet.method,
        payload: packet.payload,
        owner: {
          webContentsId: 41,
          tabId: ownerFor(packet.instanceId).tabId,
          instanceId: packet.instanceId,
          generation: GENERATION
        }
      })
      return { accepted: true }
    },
    dispatchPacket: async () => undefined,
    maxInFlightRequests: 4,
    maxCompletedRequestIds: 8
  })
  session.bootstrap()
  session.registerInstance('instance-a')
  session.registerInstance('instance-b')
  session.markReady()

  return {
    acknowledgements,
    advance(milliseconds) {
      clock += milliseconds
    },
    bindingQueries,
    broker,
    currentOwner() {
      return currentOwner
    },
    port,
    preload,
    privateChallenges,
    publicEvents,
    session,
    setOwner(instanceId) {
      currentOwner = ownerFor(instanceId)
    },
    terminalCalls,
    terminalListeners
  }
}

function source(port, generation = GENERATION, sessionId = 'world-session-7') {
  return { port, webContentsId: 41, ownerWindowId: 9, sessionId, generation }
}

function hostPacket(sequence, instanceId, method, payload) {
  return {
    protocolVersion: 1,
    generation: GENERATION,
    sequence,
    kind: 'request',
    requestId: `${instanceId}-${sequence}`,
    instanceId,
    method,
    payload,
    deadlineMs: NOW + 1_000
  }
}

async function loadTerminal() {
  const source = fs.readFileSync(terminalPath, 'utf8')
  return (
    await import(
      `data:text/javascript;base64,${Buffer.from(source).toString('base64')}#${crypto.randomUUID()}`
    )
  ).default
}

test('runs accepted A1 then B2 then A3 through Host Bridge and sanitized preload events', async () => {
  const harness = createIntegrationHarness()
  const received = []
  const dispose = harness.preload.shell.onHostIntent((event) => {
    received.push(event)
    void harness.preload.shell.ackHostIntent({
      eventId: event.eventId,
      generation: event.generation,
      instanceId: event.instanceId,
      resultCode: 'handled'
    })
  })

  await harness.session.receive(
    hostPacket(1, 'instance-a', 'host.openTerminal', entityIds()),
    source(harness.port)
  )
  await harness.session.receive(
    hostPacket(2, 'instance-b', 'host.openFile', entityIds({ fileId: 'file-root-a' })),
    source(harness.port)
  )
  await harness.session.receive(
    hostPacket(
      3,
      'instance-a',
      'host.openReview',
      entityIds({
        snapshotRequestId: 'snapshot-request-a'
      })
    ),
    source(harness.port)
  )
  await Promise.resolve()

  assert.deepEqual(
    harness.port.sent.map((packet) => [packet.instanceId, packet.sequence, packet.status]),
    [
      ['instance-a', 1, 'ok'],
      ['instance-b', 2, 'ok'],
      ['instance-a', 3, 'ok']
    ]
  )
  assert.deepEqual(
    received.map((event) => [event.instanceId, event.intent]),
    [
      ['instance-a', 'terminal.pending'],
      ['instance-b', 'file.readonly'],
      ['instance-a', 'review.open']
    ]
  )
  assert.equal(harness.acknowledgements.length, 3)
  assert.deepEqual(Object.keys(received[0]).sort(), [
    'activationControlId',
    'entityIds',
    'eventId',
    'generation',
    'instanceId',
    'intent',
    'launchGrantId',
    'revision'
  ])
  assert.doesNotMatch(
    JSON.stringify(received),
    /challengeId|clickNonce|authority|absolutePath|\/private|cwd|shell|command|token|channel/
  )
  assert.equal(
    harness.preload.invocations.every(
      (entry) =>
        !/authority|absolutePath|\/private|cwd|shell|command|token|generic|channel/i.test(
          JSON.stringify(entry.input)
        )
    ),
    true
  )
  dispose()
  harness.preload.ipcRenderer.emit(shellMethod('onHostIntent').channel, {}, received[1])
  assert.equal(received.length, 3)
  await harness.session.dispose('integration-complete')
})

test('uses exact trusted click and real managed Terminal, FileBrowser, and Review adapters', async () => {
  const harness = createIntegrationHarness()
  const received = []
  harness.preload.shell.onHostIntent((event) => received.push(event))
  await harness.session.receive(
    hostPacket(1, 'instance-a', 'host.openTerminal', entityIds()),
    source(harness.port)
  )
  await harness.session.receive(
    hostPacket(2, 'instance-b', 'host.openFile', entityIds({ fileId: 'file-root-a' })),
    source(harness.port)
  )
  await harness.session.receive(
    hostPacket(
      3,
      'instance-a',
      'host.openReview',
      entityIds({
        snapshotRequestId: 'snapshot-request-a'
      })
    ),
    source(harness.port)
  )

  const [terminalIntent, fileIntent, reviewIntent] = received
  await assert.rejects(
    harness.preload.shell.redeemLaunchGrant({
      launchGrantId: terminalIntent.launchGrantId,
      expectedIntent: 'terminal.pending'
    }),
    (error) => error?.code === 'USER_ACTIVATION_REQUIRED'
  )
  const terminalSession = await harness.preload.document.dispatch(
    'click',
    clickEvent(terminalIntent.activationControlId),
    () =>
      harness.preload.shell.redeemLaunchGrant({
        launchGrantId: terminalIntent.launchGrantId,
        expectedIntent: 'terminal.pending'
      })
  )
  assert.equal(terminalSession.resourceSessionId, 'opaque-4')
  assert.equal(terminalSession.resourceKind, 'terminal')

  globalThis.window = {
    electron: new Proxy(
      {},
      {
        get(_target, key) {
          throw new Error(`legacy terminal API accessed: ${String(key)}`)
        }
      }
    ),
    githavePaperclipResources: harness.preload.resources
  }
  const FrontendTerminal = await loadTerminal()
  const output = []
  const terminal = new FrontendTerminal()
  assert.deepEqual(
    await terminal.init({
      resourceSessionId: terminalSession.resourceSessionId,
      onData: (value) => output.push(value),
      onClose() {}
    }),
    { success: true, managed: true }
  )
  const providerListener = [...harness.terminalListeners.values()][0]
  providerListener({ type: 'data', data: 'managed-output' })
  assert.deepEqual(output, ['managed-output'])
  assert.equal(terminal.write('echo safe\r'), true)
  assert.equal(terminal.resize(100, 40), true)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    harness.terminalCalls
      .filter((call) => ['write', 'resize'].includes(call.method))
      .map((call) => call.method),
    ['write', 'resize']
  )

  harness.setOwner('instance-b')
  const fileSession = await harness.preload.shell.redeemLaunchGrant({
    launchGrantId: fileIntent.launchGrantId,
    expectedIntent: 'file.readonly'
  })
  const page = await harness.preload.resources.listFiles({
    resourceSessionId: fileSession.resourceSessionId,
    limit: 10
  })
  assert.equal(page.entries.length, 1)
  assert.doesNotMatch(JSON.stringify(page), /absolutePath|authority|\/private|cwd|shell|command/)
  const chunk = await harness.preload.resources.readFileChunk({
    resourceSessionId: fileSession.resourceSessionId,
    fileEntryId: page.entries[0].fileEntryId,
    offset: 0,
    limit: 10
  })
  assert.equal(chunk.bytesBase64, 'YQ==')
  await assert.rejects(
    harness.preload.resources.readFileChunk({
      resourceSessionId: fileSession.resourceSessionId,
      fileEntryId: 'opaque-from-other-session',
      offset: 0,
      limit: 10
    }),
    (error) => error?.code === 'HOST_RESOURCE_FILE_INVALID'
  )

  harness.setOwner('instance-a')
  const reviewSession = await harness.preload.shell.redeemLaunchGrant({
    launchGrantId: reviewIntent.launchGrantId,
    expectedIntent: 'review.open'
  })
  const review = await harness.preload.resources.getReviewDocument({
    resourceSessionId: reviewSession.resourceSessionId
  })
  assert.equal(review.verificationPolicy.requirements.length, 1)
  assert.equal(review.evidence.length, 1)
  assert.equal(review.evidence[0].binding, 'bound')
  assert.equal(review.evidence[0].result, 'passed')
  assert.equal(review.verificationStatus, 'verified_snapshot')

  const fileSource = fs.readFileSync(fileBrowserPath, 'utf8')
  const reviewSource = fs.readFileSync(reviewPath, 'utf8')
  const managedFileSource = fileSource.slice(
    fileSource.indexOf('const managedEntries'),
    fileSource.indexOf('// 响应式数据')
  )
  assert.match(fileSource, /githavePaperclipResources\.listFiles/)
  assert.match(fileSource, /githavePaperclipResources\.readFileChunk/)
  assert.match(reviewSource, /githavePaperclipResources\.getReviewDocument/)
  assert.doesNotMatch(
    `${managedFileSource}\n` +
      reviewSource.slice(reviewSource.indexOf('<script'), reviewSource.indexOf('</script>')),
    /window\.electron|terminalInit|getStaticFileList|executeCommand/
  )

  terminal.destroy()
  await new Promise((resolve) => setImmediate(resolve))
  harness.setOwner('instance-b')
  assert.equal(
    (
      await harness.preload.resources.closeSession({
        resourceSessionId: fileSession.resourceSessionId
      })
    ).closed,
    true
  )
  harness.setOwner('instance-a')
  assert.equal(
    (
      await harness.preload.resources.closeSession({
        resourceSessionId: reviewSession.resourceSessionId
      })
    ).closed,
    true
  )
  await assert.rejects(
    harness.preload.resources.getReviewDocument({
      resourceSessionId: reviewSession.resourceSessionId
    }),
    (error) => error?.code === 'HOST_RESOURCE_SESSION_INVALID'
  )
  await harness.session.dispose('integration-complete')
})

test('rejects grant, challenge, click, session, intent, expiry, owner, and instance replay', async () => {
  const harness = createIntegrationHarness()
  const received = []
  harness.preload.shell.onHostIntent((event) => received.push(event))
  await harness.session.receive(
    hostPacket(1, 'instance-a', 'host.openTerminal', entityIds()),
    source(harness.port)
  )
  await harness.session.receive(
    hostPacket(2, 'instance-b', 'host.openFile', entityIds({ fileId: 'file-root-a' })),
    source(harness.port)
  )
  const [terminalIntent, fileIntent] = received

  await assert.rejects(
    harness.preload.shell.redeemLaunchGrant({
      launchGrantId: fileIntent.launchGrantId,
      expectedIntent: 'review.open'
    }),
    (error) => error?.code === 'HOST_RESOURCE_GRANT_INVALID'
  )
  harness.setOwner('instance-a')
  const synthetic = harness.preload.document.dispatch(
    'click',
    clickEvent(terminalIntent.activationControlId, { isTrusted: false }),
    () =>
      harness.preload.shell.redeemLaunchGrant({
        launchGrantId: terminalIntent.launchGrantId,
        expectedIntent: 'terminal.pending'
      })
  )
  await assert.rejects(synthetic, (error) => error?.code === 'USER_ACTIVATION_REQUIRED')
  const terminalSession = await harness.preload.document.dispatch(
    'click',
    clickEvent(terminalIntent.activationControlId),
    () =>
      harness.preload.shell.redeemLaunchGrant({
        launchGrantId: terminalIntent.launchGrantId,
        expectedIntent: 'terminal.pending'
      })
  )
  await assert.rejects(
    harness.preload.shell.redeemLaunchGrant({
      launchGrantId: terminalIntent.launchGrantId,
      expectedIntent: 'terminal.pending'
    }),
    (error) => error?.code === 'USER_ACTIVATION_REQUIRED'
  )
  assert.equal(
    harness.broker.consumeTerminalActivation(
      harness.preload.invocations.find(
        (entry) => entry.channel === 'githave-paperclip-activation:redeem'
      ).input,
      ownerFor('instance-a')
    ),
    false
  )
  assert.equal(
    (
      await harness.preload.resources.closeSession({
        resourceSessionId: terminalSession.resourceSessionId
      })
    ).closed,
    true
  )
  await assert.rejects(
    harness.preload.resources.writeTerminal({
      resourceSessionId: terminalSession.resourceSessionId,
      data: 'replay'
    }),
    (error) => error?.code === 'HOST_RESOURCE_SESSION_INVALID'
  )

  harness.setOwner('instance-b')
  const firstFileSession = await harness.preload.shell.redeemLaunchGrant({
    launchGrantId: fileIntent.launchGrantId,
    expectedIntent: 'file.readonly'
  })
  const firstFilePage = await harness.preload.resources.listFiles({
    resourceSessionId: firstFileSession.resourceSessionId,
    limit: 10
  })
  await assert.rejects(
    harness.preload.shell.redeemLaunchGrant({
      launchGrantId: fileIntent.launchGrantId,
      expectedIntent: 'file.readonly'
    }),
    (error) => error?.code === 'HOST_RESOURCE_GRANT_INVALID'
  )
  await harness.session.receive(
    hostPacket(3, 'instance-b', 'host.openFile', entityIds({ fileId: 'file-root-b' })),
    source(harness.port)
  )
  const secondFileIntent = received.at(-1)
  const secondFileSession = await harness.preload.shell.redeemLaunchGrant({
    launchGrantId: secondFileIntent.launchGrantId,
    expectedIntent: 'file.readonly'
  })
  await assert.rejects(
    harness.preload.resources.readFileChunk({
      resourceSessionId: secondFileSession.resourceSessionId,
      fileEntryId: firstFilePage.entries[0].fileEntryId,
      offset: 0,
      limit: 10
    }),
    (error) => error?.code === 'HOST_RESOURCE_FILE_INVALID'
  )
  await harness.preload.resources.closeSession({
    resourceSessionId: firstFileSession.resourceSessionId
  })
  await harness.preload.resources.closeSession({
    resourceSessionId: secondFileSession.resourceSessionId
  })

  await harness.session.receive(
    hostPacket(4, 'instance-b', 'host.openFile', entityIds({ fileId: 'file-root-expiry' })),
    source(harness.port)
  )
  const expiringFileIntent = received.at(-1)
  harness.advance(5_001)
  await assert.rejects(
    harness.preload.shell.redeemLaunchGrant({
      launchGrantId: expiringFileIntent.launchGrantId,
      expectedIntent: 'file.readonly'
    }),
    (error) => error?.code === 'HOST_RESOURCE_GRANT_INVALID'
  )

  const freshPort = new FakePort()
  let dispatchCount = 0
  const fresh = new PaperclipWorldSession({
    port: freshPort,
    webContentsId: 41,
    ownerWindowId: 9,
    sessionId: 'fresh-world-session',
    generation: GENERATION,
    manifest,
    operationAuthority: fullOperationAuthority(),
    operationAuthorityDescriptor: publicOperationAuthority(),
    now: () => NOW,
    scheduleTimeout: () => 1,
    cancelTimeout: () => undefined,
    createRequestId: () => 'unused',
    dispatchRequest: async () => {
      dispatchCount += 1
    },
    dispatchPacket: async () => undefined
  })
  fresh.bootstrap()
  fresh.registerInstance('instance-a')
  fresh.markReady()
  await assert.rejects(
    fresh.receive(
      hostPacket(1, 'instance-b', 'host.openFile', entityIds({ fileId: 'file-root-a' })),
      source(freshPort, GENERATION, 'fresh-world-session')
    ),
    (error) => error?.code === 'INSTANCE_MISMATCH'
  )
  assert.equal(dispatchCount, 0)
  await fresh.dispose('fresh-complete')
  await harness.broker.destroyOwner(ownerFor('instance-b'))
  await harness.session.handleLifecycleEvent('reload')
  assert.equal(harness.port.closed, true)
})

test('revokes active resource sessions for tab close, navigation, and destroy teardown', async () => {
  for (const teardown of ['tab-close', 'navigation', 'destroy']) {
    const harness = createIntegrationHarness()
    const received = []
    const disposeIntent = harness.preload.shell.onHostIntent((event) => received.push(event))
    await harness.session.receive(
      hostPacket(1, 'instance-a', 'host.openFile', entityIds({ fileId: `file-${teardown}` })),
      source(harness.port)
    )
    const resourceSession = await harness.preload.shell.redeemLaunchGrant({
      launchGrantId: received[0].launchGrantId,
      expectedIntent: 'file.readonly'
    })
    await harness.preload.resources.listFiles({
      resourceSessionId: resourceSession.resourceSessionId,
      limit: 10
    })

    disposeIntent()
    await harness.broker.destroyOwner(ownerFor('instance-a'))
    await assert.rejects(
      harness.preload.resources.listFiles({
        resourceSessionId: resourceSession.resourceSessionId,
        limit: 10
      }),
      (error) => error?.code === 'HOST_RESOURCE_SESSION_INVALID',
      teardown
    )
    await harness.session.dispose(teardown)
  }
})
