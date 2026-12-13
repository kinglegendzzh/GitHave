import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const surfaceManifest = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-surface-capabilities.json'), 'utf8')
)

const shellContract = surfaceManifest.globals.find(
  (entry) => entry.globalName === 'githavePaperclipShell'
)
const methodByKey = new Map(shellContract.methods.map((entry) => [entry.key, entry]))

function mountInput(overrides = {}) {
  return {
    initialLocation: {
      entityIds: { companyId: 'company-a' },
      revision: 1,
      view: 'tasks'
    },
    instanceId: 'instance-a',
    portalId: 'paperclip-portal-a',
    revision: 1,
    rootId: 'paperclip-root-a',
    theme: 'dark',
    ...overrides
  }
}

function terminalIntent(overrides = {}) {
  return {
    entityIds: {
      companyId: 'company-a',
      issueId: 'issue-a',
      projectId: 'project-a',
      runId: 'run-a',
      workspaceId: 'workspace-a'
    },
    eventId: 'event-a',
    generation: 1,
    instanceId: 'instance-a',
    intent: 'terminal.pending',
    revision: 2,
    launchGrantId: 'launch-grant-a',
    activationControlId: 'terminal-control-a',
    ...overrides
  }
}

function nonTerminalIntent(intent, overrides = {}) {
  return {
    entityIds: {
      companyId: 'company-a',
      fileId: 'file-a',
      issueId: 'issue-a',
      projectId: 'project-a',
      snapshotRequestId: 'snapshot-a',
      workspaceId: 'workspace-a'
    },
    eventId: `event-${intent}`,
    generation: 1,
    instanceId: 'instance-a',
    intent,
    revision: 2,
    launchGrantId: `launch-grant-${intent}`,
    ...overrides
  }
}

function activationChallenge(overrides = {}) {
  return {
    activationControlId: 'terminal-control-a',
    challengeId: 'challenge-a',
    generation: 1,
    instanceId: 'instance-a',
    method: 'host.openTerminal',
    protocolVersion: 1,
    requestPayload: {
      companyId: 'company-a',
      projectId: 'project-a',
      issueId: 'issue-a',
      workspaceId: 'workspace-a'
    },
    ...overrides
  }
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

  removeEventListener(type, listener, options = {}) {
    const phase = options === true || options?.capture === true ? 'capture' : 'bubble'
    const entries = this.listeners.get(type)
    if (!entries) return
    entries[phase] = entries[phase].filter((entry) => entry !== listener)
  }
}

function createFixture() {
  const document = new FakeDocument()
  const exposures = []
  const isolatedExposures = []
  const invocations = []
  let nonce = 0
  const userActivation = { isActive: true }
  const ipcRenderer = new EventEmitter()
  ipcRenderer.removeAllListeners = ipcRenderer.removeAllListeners.bind(ipcRenderer)
  ipcRenderer.removeListener = ipcRenderer.removeListener.bind(ipcRenderer)
  ipcRenderer.once = ipcRenderer.once.bind(ipcRenderer)
  ipcRenderer.send = () => undefined
  ipcRenderer.sendSync = () => undefined
  ipcRenderer.postMessage = () => undefined
  ipcRenderer.invoke = async (channel, input) => {
    invocations.push({ channel, input: structuredClone(input) })
    if (channel === 'githave-paperclip-activation:redeem') return true
    if (channel === methodByKey.get('mount').channel) {
      return {
        generation: 1,
        instanceId: input.instanceId,
        mounted: true,
        revision: input.revision
      }
    }
    if (channel === methodByKey.get('navigate').channel) {
      return { instanceId: input.instanceId, navigated: true, revision: input.revision }
    }
    if (channel === methodByKey.get('setTheme').channel) {
      return { applied: true, instanceId: input.instanceId, revision: input.revision }
    }
    if (channel === methodByKey.get('dispose').channel) {
      return {
        disposed: true,
        instanceId: input.instanceId,
        released: true,
        revision: input.revision
      }
    }
    if (channel === methodByKey.get('ackHostIntent').channel) return { acknowledged: true }
    if (channel === methodByKey.get('redeemLaunchGrant').channel) {
      const resourceKind = {
        'terminal.pending': 'terminal',
        'file.readonly': 'file',
        'review.open': 'review'
      }[input.expectedIntent]
      return {
        resourceKind,
        resourceSessionId: resourceKind === 'terminal'
          ? 'resource-session-a'
          : `resource-session-${resourceKind}`
      }
    }
    throw new Error(`unexpected IPC invoke: ${channel}`)
  }

  const contextBridge = {
    exposeInIsolatedWorld(worldId, globalName, api) {
      isolatedExposures.push({ api, globalName, worldId })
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
    setTimeout,
    structuredClone
  })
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
        return { randomUUID: () => `click-nonce-${++nonce}` }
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
  const shellExposure = exposures.find((entry) => entry.globalName === 'githavePaperclipShell')
  assert.ok(shellExposure, 'missing githavePaperclipShell preload exposure')
  return {
    api: shellExposure.api,
    document,
    exposures,
    invocations,
    ipcRenderer,
    isolatedExposures,
    userActivation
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

function primeTerminalIntent(fixture, overrides = {}) {
  const intent = terminalIntent(overrides.intent)
  const challenge = activationChallenge(overrides.challenge)
  fixture.ipcRenderer.emit('githave-paperclip-activation:nonce', {}, challenge)
  fixture.ipcRenderer.emit(methodByKey.get('onHostIntent').channel, {}, intent)
  return { challenge, intent }
}

test('exposes one frozen shell API with exact keys and no isolated-world mirror', () => {
  const fixture = createFixture()
  assert.equal(Object.isFrozen(fixture.api), true)
  assert.deepEqual(
    Object.keys(fixture.api),
    shellContract.methods.map((entry) => entry.key)
  )
  assert.equal(fixture.exposures.filter((entry) => entry.globalName === 'electron').length, 1)
  assert.deepEqual(
    fixture.isolatedExposures.filter(({ globalName }) => globalName === 'githavePaperclipShell'),
    []
  )
  assert.equal(Object.hasOwn(fixture.api, 'invoke'), false)
  assert.equal(Object.hasOwn(fixture.api, 'port'), false)
})

test('binds lifecycle and ack calls to fixed channels and rejects open authority fields', async () => {
  const fixture = createFixture()
  const mounted = await fixture.api.mount(mountInput())
  assert.deepEqual(mounted, {
    generation: 1,
    instanceId: 'instance-a',
    mounted: true,
    revision: 1
  })
  assert.equal(fixture.invocations[0].channel, methodByKey.get('mount').channel)

  await fixture.api.navigate({
    instanceId: 'instance-a',
    location: { entityIds: { projectId: 'project-a' }, revision: 2, view: 'project' },
    revision: 2
  })
  await fixture.api.setTheme({ instanceId: 'instance-a', revision: 3, theme: 'light' })
  await fixture.api.dispose({ instanceId: 'instance-a', revision: 4 })
  await fixture.api.ackHostIntent({
    eventId: 'event-a',
    generation: 1,
    instanceId: 'instance-a',
    resultCode: 'handled'
  })
  assert.deepEqual(
    fixture.invocations.slice(1).map(({ channel }) => channel),
    [
      methodByKey.get('navigate').channel,
      methodByKey.get('setTheme').channel,
      methodByKey.get('dispose').channel,
      methodByKey.get('ackHostIntent').channel
    ]
  )

  for (const invalid of [
    mountInput({ route: '/tasks?company=a#x' }),
    mountInput({ url: 'https://example.invalid' }),
    mountInput({ path: '/tmp/secret' }),
    mountInput({ command: 'open /tmp/secret' }),
    mountInput({ channel: 'arbitrary' }),
    mountInput({ method: 'transport.request' })
  ]) {
    await assert.rejects(fixture.api.mount(invalid), /INVALID_PAPERCLIP_SURFACE/)
  }
  assert.equal(fixture.invocations.length, 5)
})

test('sanitizes Host intents, returns an exact disposer, and hides private activation data', () => {
  const fixture = createFixture()
  const received = []
  const dispose = fixture.api.onHostIntent((value) => received.push(value))
  assert.equal(typeof dispose, 'function')
  const { intent } = primeTerminalIntent(fixture)
  assert.equal(received.length, 1)
  assert.deepEqual(received[0], intent)
  assert.equal(Object.isFrozen(received[0]), true)
  assert.equal(JSON.stringify(received[0]).includes('challenge-a'), false)
  assert.equal(JSON.stringify(received[0]).includes('click-nonce'), false)

  fixture.ipcRenderer.emit(
    methodByKey.get('onHostIntent').channel,
    {},
    {
      ...intent,
      nonce: 'public-nonce'
    }
  )
  fixture.ipcRenderer.emit(
    methodByKey.get('onHostIntent').channel,
    {},
    {
      ...intent,
      entityIds: { ...intent.entityIds, path: '/tmp/secret' }
    }
  )
  assert.equal(received.length, 1)
  dispose()
  fixture.ipcRenderer.emit(methodByKey.get('onHostIntent').channel, {}, intent)
  assert.equal(received.length, 1)
})

test('redeems terminal grants only in the exact trusted click event turn', async () => {
  const fixture = createFixture()
  fixture.api.onHostIntent(() => undefined)
  const { challenge, intent } = primeTerminalIntent(fixture)
  const publicInput = {
    launchGrantId: intent.launchGrantId,
    expectedIntent: intent.intent
  }

  await assert.rejects(fixture.api.redeemLaunchGrant(publicInput), /USER_ACTIVATION_REQUIRED/)
  assert.equal(fixture.invocations.length, 0)

  const redemption = fixture.document.dispatch(
    'click',
    clickEvent(intent.activationControlId),
    () => fixture.api.redeemLaunchGrant(publicInput)
  )
  assert.deepEqual(await redemption, {
    resourceKind: 'terminal',
    resourceSessionId: 'resource-session-a'
  })
  assert.deepEqual(
    fixture.invocations.map(({ channel }) => channel),
    ['githave-paperclip-activation:redeem', methodByKey.get('redeemLaunchGrant').channel]
  )
  assert.deepEqual(fixture.invocations[0].input, {
    activationControlId: challenge.activationControlId,
    challengeId: challenge.challengeId,
    clickNonce: 'click-nonce-1',
    generation: challenge.generation,
    instanceId: challenge.instanceId,
    method: challenge.method,
    requestPayload: challenge.requestPayload,
    sessionId: intent.launchGrantId
  })
  assert.deepEqual(fixture.invocations[1].input, publicInput)

  await assert.rejects(fixture.api.redeemLaunchGrant(publicInput), /USER_ACTIVATION_REQUIRED/)
})

test('redeems File and Review grants without Terminal private activation IPC', async () => {
  for (const [intentName, resourceKind] of [
    ['file.readonly', 'file'],
    ['review.open', 'review']
  ]) {
    const fixture = createFixture()
    const received = []
    fixture.api.onHostIntent((intent) => received.push(intent))
    const intent = nonTerminalIntent(intentName)
    fixture.ipcRenderer.emit(methodByKey.get('onHostIntent').channel, {}, intent)
    assert.deepEqual(received, [intent])

    const publicInput = {
      launchGrantId: intent.launchGrantId,
      expectedIntent: intent.intent
    }
    assert.deepEqual(await fixture.api.redeemLaunchGrant(publicInput), {
      resourceKind,
      resourceSessionId: `resource-session-${resourceKind}`
    })
    assert.deepEqual(fixture.invocations, [{
      channel: methodByKey.get('redeemLaunchGrant').channel,
      input: publicInput
    }])
    assert.equal(JSON.stringify(fixture.invocations).includes('challengeId'), false)
    assert.equal(JSON.stringify(fixture.invocations).includes('clickNonce'), false)
  }
})

test('accepts browser button keyboard clicks but rejects synthetic, hidden, inactive, and wrong controls', async () => {
  const keyboard = createFixture()
  keyboard.api.onHostIntent(() => undefined)
  const keyboardBinding = primeTerminalIntent(keyboard)
  const keyboardResult = keyboard.document.dispatch(
    'click',
    clickEvent(keyboardBinding.intent.activationControlId, { detail: 0 }),
    () =>
      keyboard.api.redeemLaunchGrant({
        launchGrantId: keyboardBinding.intent.launchGrantId,
        expectedIntent: keyboardBinding.intent.intent
      })
  )
  assert.equal((await keyboardResult).resourceKind, 'terminal')

  for (const setup of [
    (fixture, intent) => clickEvent(intent.activationControlId, { isTrusted: false }),
    (fixture, intent) => clickEvent(`${intent.activationControlId}-other`),
    (fixture, intent) => {
      fixture.userActivation.isActive = false
      return clickEvent(intent.activationControlId)
    },
    (fixture, intent) => {
      fixture.document.hidden = true
      fixture.document.visibilityState = 'hidden'
      return clickEvent(intent.activationControlId)
    }
  ]) {
    const fixture = createFixture()
    fixture.api.onHostIntent(() => undefined)
    const { intent } = primeTerminalIntent(fixture)
    const result = fixture.document.dispatch('click', setup(fixture, intent), () =>
      fixture.api.redeemLaunchGrant({
        launchGrantId: intent.launchGrantId,
        expectedIntent: intent.intent
      })
    )
    await assert.rejects(result, /USER_ACTIVATION_REQUIRED/)
    assert.equal(fixture.invocations.length, 0)
  }

  const keyOnly = createFixture()
  keyOnly.api.onHostIntent(() => undefined)
  const { intent } = primeTerminalIntent(keyOnly)
  keyOnly.document.dispatch('keydown', {
    isTrusted: true,
    key: 'Enter',
    target: { id: intent.activationControlId, tagName: 'BUTTON' }
  })
  await assert.rejects(
    keyOnly.api.redeemLaunchGrant({
      launchGrantId: intent.launchGrantId,
      expectedIntent: intent.intent
    }),
    /USER_ACTIVATION_REQUIRED/
  )
  await assert.rejects(
    keyOnly.api.redeemLaunchGrant({
      launchGrantId: intent.launchGrantId,
      expectedIntent: intent.intent,
      clickNonce: 'public-nonce'
    }),
    /INVALID_PAPERCLIP_SURFACE/
  )
  assert.equal(keyOnly.invocations.length, 0)
})
