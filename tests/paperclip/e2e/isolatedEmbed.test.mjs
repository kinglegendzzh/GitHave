import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const electronPath = require('electron')
const manifestPath = path.join(repositoryRoot, 'config/paperclip-world-capabilities.json')
const catalogPath = path.join(repositoryRoot, 'config/paperclip-transport-operations.json')
const registryPath = path.join(repositoryRoot, 'config/paperclip-transport-schemas.json')
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json')
const installerPath = path.join(repositoryRoot, 'src/preload/paperclipWorld.js')
const runtimeModulePath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldRuntime.js')
const injectorPath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldInjector.js')
const routerUrl = pathToFileURL(
  path.join(repositoryRoot, 'src/main/paperclip/PaperclipTransportRouter.js')
).href
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
const iifeRelativePath = 'ui/paperclip-core.iife.js'
const iifePath = path.join(runtimeRoot, iifeRelativePath)
const manifest = require(manifestPath)
const RESULT_PREFIX = 'GITHAVE_PAPERCLIP_ACTUAL_IIFE_E2E:'

async function writePreloadBundle(temporaryRoot) {
  const entryPath = path.join(temporaryRoot, 'preload-entry.cjs')
  const outputPath = path.join(temporaryRoot, 'preload.cjs')
  const source = `
const { contextBridge, ipcRenderer } = require('electron')
const { installPaperclipWorldBootstrap } = require(${JSON.stringify(installerPath)})
const manifest = require(${JSON.stringify(manifestPath)})
let requestCounter = 0
let clickCounter = 0

contextBridge.exposeInMainWorld('electron', Object.freeze({ boundary: 'main-world-only' }))

const controller = installPaperclipWorldBootstrap({
  contextBridge,
  ipcRenderer,
  manifest,
  document,
  now: Date.now,
  createRequestId: () => 'actual-iife-request-' + (++requestCounter),
  createClickNonce: () => 'actual-iife-click-' + (++clickCounter),
  readUserActivation: () => navigator.userActivation.isActive,
  redeemActivationChallenge: () => Promise.resolve(false),
  maxInFlightRequests: 8,
  maxCompletedRequestIds: 2
})
controller.ready.catch(() => undefined)
`
  await fs.promises.writeFile(entryPath, source)
  const esbuild = require('esbuild')
  await esbuild.build({
    entryPoints: [entryPath],
    outfile: outputPath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    define: { __dirname: "''" },
    plugins: [
      {
        name: 'sandbox-unused-node-builtins',
        setup(build) {
          build.onResolve({ filter: /^node:(?:fs|path)$/ }, (args) => ({
            path: args.path,
            namespace: 'sandbox-unused-node-builtins'
          }))
          build.onLoad({ filter: /.*/, namespace: 'sandbox-unused-node-builtins' }, (args) => ({
            contents:
              args.path === 'node:path'
                ? "module.exports = { resolve() { return '' } }"
                : "module.exports = { readFileSync() { throw new Error('disabled') } }",
            loader: 'js'
          }))
        }
      }
    ],
    logLevel: 'silent'
  })
  return outputPath
}

function mainFixtureSource({ htmlPath, preloadPath }) {
  return `
const assert = require('node:assert/strict')
const { app, BrowserWindow, MessageChannelMain } = require('electron')
const { createPaperclipWorldRuntime } = require(${JSON.stringify(runtimeModulePath)})
const { PaperclipWorldInjector } = require(${JSON.stringify(injectorPath)})
const manifest = require(${JSON.stringify(manifestPath)})
const operationCatalog = require(${JSON.stringify(catalogPath)})
const operationSchemaRegistry = require(${JSON.stringify(registryPath)})
const sourceLock = require(${JSON.stringify(sourceLockPath)})

const operationAuthority = Object.freeze({
  catalog: operationCatalog,
  registry: operationSchemaRegistry,
  sourceLock,
  runtimeManifest: {
    protocolVersion: operationCatalog.protocolVersion,
    source: sourceLock.source,
    sourceLockDigest: manifest.operationCatalog.sourceLockDigest,
    operationCatalog: {
      canonicalSha256: sourceLock.operationCatalog.canonicalSha256,
      catalogVersion: operationCatalog.catalogVersion,
      coverageEvidenceDigest: sourceLock.operationCatalog.coverageEvidenceDigest,
      path: sourceLock.operationCatalog.path
    },
    operationSchemaRegistry: {
      canonicalSha256: sourceLock.operationSchemaRegistry.canonicalSha256,
      catalogVersion: operationSchemaRegistry.catalogVersion,
      path: sourceLock.operationSchemaRegistry.path,
      schemaVersion: operationSchemaRegistry.schemaVersion
    }
  }
})
const operationAuthorityDescriptor = Object.freeze({
  catalog: {
    canonicalSha256: manifest.operationCatalog.canonicalSha256,
    catalogVersion: operationCatalog.catalogVersion,
    operations: operationCatalog.operations.map((operation) => ({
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
    protocolVersion: operationCatalog.protocolVersion,
    sourceLockDigest: manifest.operationCatalog.sourceLockDigest,
    sourceTree: operationCatalog.sourceTree
  },
  registry: {
    canonicalSha256: manifest.operationSchemaRegistry.canonicalSha256,
    document: operationSchemaRegistry
  }
})
const artifact = Object.freeze({
  resourceRoot: ${JSON.stringify(runtimeRoot)},
  relativeFile: ${JSON.stringify(iifeRelativePath)},
  sha256: manifest.bundle.sha256,
  sourceUrl: 'githave-paperclip://core/' + manifest.bundle.sha256
})

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-gpu')
let currentStage = 'startup'

function stage(value) {
  currentStage = value
  process.stderr.write('STAGE_PROGRESS:' + value + '\\n')
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitUntil(predicate, label, timeoutMs = 6000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await predicate()
    if (value) return value
    await wait(25)
  }
  throw new Error('wait-timeout:' + label)
}

function createWindow() {
  const browserWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: ${JSON.stringify(preloadPath)},
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  browserWindow.webContents.on('preload-error', (_event, preloadFile, error) => {
    process.stderr.write('PRELOAD_ERROR:' + preloadFile + ':' + String(error) + '\\n')
  })
  browserWindow.webContents.on('console-message', (details) => {
    if (details.level === 'warning' || details.level === 'error') {
      process.stderr.write(
        'RENDERER_CONSOLE:' + details.level + ':' + details.sourceId + ':' +
        details.lineNumber + ':' + details.message + '\\n'
      )
    }
  })
  return browserWindow
}

function executeIsolated(browserWindow, code) {
  return browserWindow.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code }])
}

function createHarness(browserWindow, initialInstanceIds, capacity = 3) {
  const dispatches = []
  const observedInbound = []
  const receipts = []
  const accepted = []
  const disposed = { live: 0, plugin: 0, terminal: 0 }
  let router
  let runtime
  let sessionCounter = 0
  let createdIssueCounter = 0
  const fixtureTimestamp = '2026-08-24T00:00:00.000Z'
  const issueRecords = [
    {
      companyId: 'company-a',
      createdAt: fixtureTimestamp,
      description: 'Prove the official embedded task flow.',
      id: 'issue-a',
      identifier: 'ALPHA-1',
      priority: 'medium',
      projectId: 'project-a',
      status: 'todo',
      title: 'First task',
      updatedAt: fixtureTimestamp
    },
    {
      companyId: 'company-a',
      createdAt: fixtureTimestamp,
      description: 'A completed fixture task.',
      id: 'issue-b',
      identifier: 'ALPHA-2',
      priority: 'low',
      projectId: 'project-a',
      status: 'done',
      title: 'Second task',
      updatedAt: fixtureTimestamp
    }
  ]

  const assertAccepted = (packet, method) => {
    assert.equal(packet.kind, 'request')
    assert.equal(packet.method, method)
    assert.equal(manifest.operations.includes(packet.payload.operationId), true)
    accepted.push({
      input: packet.payload.input,
      method,
      operationId: packet.payload.operationId
    })
  }

  const waitForAbort = (signal, key) => new Promise((_resolve, reject) => {
    const finish = () => {
      disposed[key] += 1
      reject(signal.reason || new Error('closed'))
    }
    if (signal.aborted) finish()
    else signal.addEventListener('abort', finish, { once: true })
  })

  const adapters = {
    requestTransport: {
      request(packet, context) {
        assertAccepted(packet, 'transport.request')
        const { operationId, input } = packet.payload
        if (
          operationId === 'paperclip.embedded.issues.list.v2' &&
          input.companyId === 'deadline-company'
        ) {
          return waitForAbort(context.signal, 'terminal')
        }
        if (operationId === 'paperclip.embedded.companies.list.v2') {
          return [
            { id: 'company-a', issuePrefix: 'ALPHA', name: 'Alpha', status: 'active' },
            { id: 'company-b', issuePrefix: 'BETA', name: 'Beta', status: 'active' }
          ]
        }
        if (operationId === 'paperclip.embedded.issues.list.v2') {
          return issueRecords.map((issue) => ({ ...issue }))
        }
        if (operationId === 'paperclip.embedded.issues.get.v2') {
          const issue = issueRecords.find(
            ({ id, identifier }) => id === input.id || identifier === input.id
          )
          if (!issue) throw new Error('unknown-fixture-issue:' + input.id)
          return { ...issue }
        }
        if (operationId === 'paperclip.embedded.issues.create.v2') {
          const id = 'issue-created-' + (++createdIssueCounter)
          const issue = {
            companyId: input.companyId,
            createdAt: fixtureTimestamp,
            description: input.description || '',
            id,
            identifier: 'ALPHA-' + (issueRecords.length + 1),
            priority: input.priority || 'medium',
            ...(input.projectId ? { projectId: input.projectId } : {}),
            status: input.status || 'todo',
            title: input.title,
            updatedAt: fixtureTimestamp
          }
          issueRecords.unshift(issue)
          return { ...issue }
        }
        if (operationId === 'paperclip.embedded.issues.update.v2') {
          const issue = issueRecords.find(({ id }) => id === input.id)
          if (!issue) throw new Error('unknown-fixture-issue:' + input.id)
          Object.assign(issue, input, { updatedAt: fixtureTimestamp })
          return { ...issue }
        }
        if (operationId === 'paperclip.embedded.issues.comments.list.v2') {
          return []
        }
        if (operationId === 'paperclip.embedded.issues.comments.add.v2') {
          return {
            authorType: 'user',
            body: input.body,
            companyId: 'company-a',
            createdAt: fixtureTimestamp,
            id: 'comment-a',
            issueId: input.id,
            updatedAt: fixtureTimestamp
          }
        }
        if (operationId === 'paperclip.embedded.projects.list.v2') {
          return [{
            companyId: 'company-a',
            description: 'The default GitHave project.',
            id: 'project-a',
            name: 'GitHave',
            status: 'active',
            urlKey: 'githave'
          }]
        }
        if (operationId === 'paperclip.embedded.agents.list.v2') {
          return [{
            adapterType: 'codex_local',
            companyId: 'company-a',
            id: 'agent-a',
            name: 'Codex',
            role: 'Engineer',
            status: 'active',
            urlKey: 'codex'
          }]
        }
        if (operationId === 'paperclip.embedded.skills.list.v2') {
          return [{ id: 'skill-a', label: 'Repository work' }]
        }
        if (operationId === 'paperclip.embedded.approvals.list.v2') {
          return [{
            companyId: 'company-a',
            id: 'approval-a',
            status: 'pending',
            type: 'task'
          }]
        }
        throw new Error('unexpected-request-operation:' + operationId)
      }
    },
    byteStreams: {
      open(packet, context) {
        assertAccepted(packet, 'transport.openByteStream')
        return waitForAbort(context.signal, 'terminal')
      },
      grantCredit() {}
    },
    liveSubscriptions: {
      subscribe(packet) {
        assertAccepted(packet, 'transport.subscribeLive')
        return {
          response: { accepted: true },
          dispose() { disposed.live += 1 }
        }
      }
    },
    pluginEventStreams: {
      subscribe(packet) {
        assertAccepted(packet, 'transport.subscribePlugin')
        if (packet.payload.input.pluginId === 'unknown-plugin') {
          const error = new Error('unknown plugin')
          error.code = 'UNKNOWN_METHOD'
          throw error
        }
        return {
          response: { accepted: true },
          dispose() { disposed.plugin += 1 }
        }
      }
    },
    terminalStreams: {
      open(packet, context) {
        assertAccepted(packet, 'transport.openTerminal')
        return waitForAbort(context.signal, 'terminal')
      },
      grantCredit() {},
      receiveFrame() {}
    }
  }

  const ready = (async () => {
    const { PaperclipTransportRouter } = await import(${JSON.stringify(routerUrl)})
    router = new PaperclipTransportRouter({
      manifest,
      operationAuthority,
      ...adapters,
      maxActiveCorrelations: capacity,
      sendPacket: (packet) => runtime.send(packet)
    })
    runtime = createPaperclipWorldRuntime({
      browserWindow,
      createMessageChannel: () => {
        const channel = new MessageChannelMain()
        channel.port1.on('message', (event) => {
          const packet = event && event.data
          observedInbound.push({
            eventType: packet && packet.eventType,
            instanceId: packet && packet.instanceId,
            kind: packet && packet.kind,
            method: packet && packet.method,
            sequence: packet && packet.sequence
          })
        })
        return channel
      },
      createSessionId: () => 'actual-iife-session-' + (++sessionCounter),
      injector: new PaperclipWorldInjector({ manifest }),
      manifest,
      operationAuthority,
      operationAuthorityDescriptor,
      artifact,
      initialInstanceIds,
      maxInFlightRequests: 8,
      maxCompletedRequestIds: 2,
      dispatchPacket: async (packet, context) => {
        dispatches.push({
          kind: packet.kind,
          sequence: packet.sequence,
          instanceId: packet.instanceId,
          eventType: packet.eventType || null
        })
        if (packet.kind === 'event' && packet.eventType === 'lifecycle.receipt.v1') {
          receipts.push(packet)
          return
        }
        await router.dispatchPacket(packet, context)
      },
      dispatchRequest: async (packet, context) => {
        dispatches.push({
          kind: packet.kind,
          sequence: packet.sequence,
          instanceId: packet.instanceId,
          method: packet.method,
          requestId: packet.requestId
        })
        if (packet.method === 'runtime.status') return { status: 'ready' }
        return await router.dispatchRequest(packet, context)
      }
    })
    runtime.attach()
  })()

  return {
    accepted,
    dispatches,
    disposed,
    issueRecords,
    observedInbound,
    receipts,
    async start() {
      await ready
      await browserWindow.loadFile(${JSON.stringify(htmlPath)})
      await browserWindow.webContents.executeJavaScriptInIsolatedWorld(1001, [{
        code: \`
          globalThis.addEventListener('error', (event) => {
            console.error('ISOLATED_ERROR_STACK:' + (event.error?.stack ?? event.message))
          })
        \`
      }])
      await runtime.waitForReady(1)
    },
    get router() { return router },
    get runtime() { return runtime }
  }
}

async function sendLifecycle(harness, body) {
  harness.runtime.send(body)
  return await waitUntil(
    () => Promise.resolve(
      harness.receipts.find((packet) => packet.payload.commandEventId === body.eventId)
    ),
    'receipt:' + body.eventId
  )
}

function mountEvent(
  instanceId,
  rootId,
  portalId,
  revision = 1,
  eventId = 'mount-' + instanceId
) {
  return {
    kind: 'event',
    eventId,
    eventType: 'lifecycle.mount.command.v1',
    instanceId,
    payload: {
      rootId,
      portalId,
      theme: 'light',
      revision,
      initialLocation: {
        view: 'tasks',
        entityIds: { companyId: 'company-a', projectId: 'project-a' },
        revision
      }
    }
  }
}

async function runUnknownInstanceCase() {
  stage('unknown-instance-create')
  const browserWindow = createWindow()
  const harness = createHarness(browserWindow, ['known-instance'])
  stage('unknown-instance-start')
  await harness.start()
  stage('unknown-instance-reject')
  const started = await executeIsolated(browserWindow, \`
    globalThis.__unknownInstanceProbe = 'pending'
    void paperclipHost.transport.request('unknown-instance', {
      operationId: 'paperclip.embedded.companies.list.v2', input: {}
    }).then(
      () => { globalThis.__unknownInstanceProbe = 'unexpected-success' },
      () => { globalThis.__unknownInstanceProbe = 'rejected' }
    )
    'started'
  \`)
  await waitUntil(
    () => Promise.resolve(harness.observedInbound.some((packet) =>
      packet.kind === 'request' && packet.instanceId === 'unknown-instance'
    )),
    'unknown-instance-observed'
  )
  await wait(25)
  assert.equal(started, 'started')
  assert.deepEqual(
    harness.observedInbound.map(({ eventType, instanceId, kind, sequence }) => ({
      eventType,
      instanceId,
      kind,
      sequence
    })),
    [
      {
        eventType: 'runtime.bootstrap.receipt.v1',
        instanceId: 'known-instance',
        kind: 'event',
        sequence: 1
      },
      {
        eventType: undefined,
        instanceId: 'unknown-instance',
        kind: 'request',
        sequence: 2
      }
    ]
  )
  assert.equal(harness.runtime.snapshot().session.state, 'READY')
  assert.equal(harness.runtime.snapshot().session.nextExpectedInboundSequence, 2)
  assert.equal(harness.runtime.snapshot().session.pendingRequestCount, 0)
  assert.equal(harness.dispatches.length, 0)
  await harness.runtime.dispose('unknown-instance-proof-complete')
  assert.equal(harness.runtime.snapshot().session.state, 'CLOSED')
  await harness.router.dispose('unknown-complete')
  browserWindow.destroy()
  return {
    dispatchCount: harness.dispatches.length,
    nextExpectedInboundSequence: 2,
    observedInstanceId: 'unknown-instance'
  }
}

async function runActualIifeCase() {
  stage('actual-create')
  const browserWindow = createWindow()
  const harness = createHarness(browserWindow, ['instance-a', 'instance-b'], 4)
  const measurements = {
    firstContentMs: null,
    routeSwitchMs: {},
    rssBeforeBytes: process.memoryUsage().rss
  }
  stage('actual-start')
  await harness.start()

  stage('world-boundary-probe')
  const worlds = {
    main: await browserWindow.webContents.executeJavaScript(\`({
      electron: typeof window.electron,
      paperclipHost: typeof window.paperclipHost,
      core: typeof window.GitHavePaperclipCore
    })\`),
    isolated: await executeIsolated(browserWindow, \`({
      electron: typeof window.electron,
      paperclipHost: typeof window.paperclipHost,
      core: typeof GitHavePaperclipCore
    })\`)
  }
  assert.deepEqual(worlds.main, { electron: 'object', paperclipHost: 'undefined', core: 'undefined' })
  assert.deepEqual(worlds.isolated, { electron: 'undefined', paperclipHost: 'object', core: 'object' })

  stage('a1-b2-a3')
  const sequenceResults = await executeIsolated(browserWindow, \`(async () => {
    const call = (instanceId) => paperclipHost.transport.request(instanceId, {
      operationId: 'paperclip.embedded.companies.list.v2', input: {}
    })
    return [await call('instance-a'), await call('instance-b'), await call('instance-a')]
  })()\`)
  assert.equal(sequenceResults.length, 3)
  assert.deepEqual(
    harness.dispatches.slice(0, 3).map(({ instanceId, sequence }) => [instanceId, sequence]),
    [['instance-a', 2], ['instance-b', 3], ['instance-a', 4]]
  )
  const sequenceSnapshot = harness.runtime.snapshot().session
  assert.equal(sequenceSnapshot.nextExpectedInboundSequence, 5)
  assert.equal(sequenceSnapshot.nextOutboundSequence, 4)
  assert.equal(sequenceSnapshot.completedRequestCount, 2)
  assert.equal(sequenceSnapshot.completedRequestIds.length, 2)

  stage('mount-single-root')
  const firstContentStartedAt = Date.now()
  const mountA = await sendLifecycle(harness, mountEvent('instance-a', 'root-a', 'portal-a'))
  const concurrentMountB = await sendLifecycle(
    harness,
    mountEvent('instance-b', 'root-b', 'portal-b')
  )
  assert.equal(mountA.payload.status, 'ok', JSON.stringify(mountA.payload))
  assert.equal(concurrentMountB.payload.status, 'error', JSON.stringify(concurrentMountB.payload))
  assert.equal(concurrentMountB.payload.code, 'MOUNT_FAILED')
  assert.deepEqual(
    await browserWindow.webContents.executeJavaScript(
      "[document.getElementById('root-b').childElementCount, document.getElementById('portal-b').childElementCount]"
    ),
    [0, 0]
  )

  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      \`document.getElementById('root-a').childElementCount > 0\`
    ),
    'single-mounted-root'
  )
  await wait(500)
  const mountedSurface = await browserWindow.webContents.executeJavaScript(\`(() => {
    const root = document.getElementById('root-a')
    return {
      buttons: [...root.querySelectorAll('button')].slice(0, 20).map((button) => button.textContent.trim()),
      childCount: root.childElementCount,
      links: [...root.querySelectorAll('a')].slice(0, 20).map((link) => ({
        href: link.getAttribute('href'),
        text: link.textContent.trim()
      })),
      html: root.innerHTML.slice(0, 8000),
      text: root.textContent.trim().slice(0, 2000)
    }
  })()\`)
  process.stderr.write('MOUNTED_SURFACE:' + JSON.stringify(mountedSurface) + '\\n')
  process.stderr.write('MOUNTED_OPERATIONS:' + JSON.stringify(harness.accepted) + '\\n')
  const directIssueProbe = await executeIsolated(browserWindow, \`
    paperclipHost.transport.request('instance-a', {
      operationId: 'paperclip.embedded.issues.list.v2',
      input: {
        companyId: 'company-a',
        includeRoutineExecutions: 'true',
        limit: '100',
        offset: '0',
        projectId: 'project-a',
        sortDir: 'desc',
        sortField: 'updated',
        view: 'compact'
      }
    })
  \`)
  process.stderr.write('DIRECT_ISSUE_PROBE:' + JSON.stringify(directIssueProbe) + '\\n')
  assert.deepEqual(directIssueProbe.map(({ id, title }) => ({ id, title })), [
    { id: 'issue-a', title: 'First task' },
    { id: 'issue-b', title: 'Second task' }
  ])
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      \`document.getElementById('root-a').textContent.includes('First task')\`
    ),
    'official-task-list'
  )
  measurements.firstContentMs = Date.now() - firstContentStartedAt
  assert.equal(mountedSurface.text.includes('Tasks'), true)
  assert.equal(
    await browserWindow.webContents.executeJavaScript(
      \`document.getElementById('root-a').textContent.includes('Second task')\`
    ),
    true
  )
  assert.equal(mountedSurface.links.some(({ href }) => href === '/ALPHA/issues'), true)
  assert.equal(mountedSurface.links.some(({ href }) => href === '/ALPHA/projects'), true)
  assert.equal(mountedSurface.links.some(({ href }) => href === '/ALPHA/agents/all'), true)
  assert.equal(mountedSurface.links.some(({ href }) => href === '/ALPHA/approvals/pending'), true)
  const mountedCorrelationBaseline = harness.router.snapshot().activeCorrelations
  assert.equal(mountedCorrelationBaseline, 1)

  const navigateCoreView = async ({ href, operationId, stageName, visibleText }) => {
    stage('navigate-' + stageName)
    const routeStartedAt = Date.now()
    const selector = '#root-a a[href="' + href + '"]'
    await browserWindow.webContents.executeJavaScript(
      "(() => { const link = document.querySelector(" + JSON.stringify(selector) + "); " +
      "if (!link) throw new Error('core-view-link-missing'); link.click(); })()"
    )
    await waitUntil(
      async () => await browserWindow.webContents.executeJavaScript(
        "[...document.querySelectorAll('#root-a a[aria-current]')].some((link) => link.getAttribute('href') === " + JSON.stringify(href) + ")"
      ),
      stageName + '-route-current'
    )
    await waitUntil(
      () => Promise.resolve(
        harness.accepted.some((entry) => entry.operationId === operationId)
      ),
      stageName + '-operation'
    )
    process.stderr.write('CORE_VIEW_DIAGNOSTICS:' + JSON.stringify({
      stageName,
      accepted: harness.accepted.slice(-8),
      view: await browserWindow.webContents.executeJavaScript("(() => { const root = document.getElementById('root-a'); return { current: [...root.querySelectorAll('a[aria-current]')].map((link) => link.getAttribute('href')), text: root.textContent.slice(0, 2400), unsupported: root.querySelectorAll('[data-paperclip-unsupported-route]').length }; })()")
    }) + '\\n')
    await waitUntil(
      async () => await browserWindow.webContents.executeJavaScript(
        "document.getElementById('root-a').textContent.includes(" + JSON.stringify(visibleText) + ")"
      ),
      stageName + '-visible'
    )
    measurements.routeSwitchMs[stageName] = Date.now() - routeStartedAt
  }

  await navigateCoreView({
    href: '/ALPHA/projects',
    operationId: 'paperclip.embedded.projects.list.v2',
    stageName: 'projects',
    visibleText: '1 project'
  })
  await navigateCoreView({
    href: '/ALPHA/agents/all',
    operationId: 'paperclip.embedded.agents.list.v2',
    stageName: 'agents',
    visibleText: 'Codex'
  })
  await navigateCoreView({
    href: '/ALPHA/approvals/pending',
    operationId: 'paperclip.embedded.approvals.list.v2',
    stageName: 'approvals',
    visibleText: 'task'
  })
  await navigateCoreView({
    href: '/ALPHA/issues',
    operationId: 'paperclip.embedded.issues.list.v2',
    stageName: 'tasks-return',
    visibleText: 'First task'
  })

  stage('locale-hot-switch')
  const localeZhStartedAt = Date.now()
  const localeZhReceipt = await sendLifecycle(harness, {
    kind: 'event',
    eventId: 'locale-zh-instance-a',
    eventType: 'lifecycle.locale.command.v1',
    instanceId: 'instance-a',
    payload: { locale: 'zh-CN', revision: 3 }
  })
  assert.equal(localeZhReceipt.payload.status, 'ok')
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      "document.getElementById('root-a').textContent.includes('任务')"
    ),
    'locale-zh-visible'
  )
  measurements.localeZhMs = Date.now() - localeZhStartedAt

  const localeEnStartedAt = Date.now()
  const localeEnReceipt = await sendLifecycle(harness, {
    kind: 'event',
    eventId: 'locale-en-instance-a',
    eventType: 'lifecycle.locale.command.v1',
    instanceId: 'instance-a',
    payload: { locale: 'en', revision: 4 }
  })
  assert.equal(localeEnReceipt.payload.status, 'ok')
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      "document.getElementById('root-a').textContent.includes('Tasks')"
    ),
    'locale-en-visible'
  )
  measurements.localeEnMs = Date.now() - localeEnStartedAt

  const serializedRoots = await browserWindow.webContents.executeJavaScript(\`({
    roots: ['root-a', 'root-b'].map((id) => ({
      id,
      childCount: document.getElementById(id).childElementCount,
      theme: document.getElementById(id).getAttribute('data-paperclip-theme')
    })),
    portals: ['portal-a', 'portal-b'].map((id) => document.getElementById(id).getAttribute('data-paperclip-theme'))
  })\`)
  assert.deepEqual(serializedRoots.roots.map(({ theme }) => theme), ['light', 'light'])
  assert.deepEqual(serializedRoots.portals, ['light', 'light'])
  assert.equal(serializedRoots.roots[0].childCount > 0, true)
  assert.equal(serializedRoots.roots[1].childCount, 0)

  stage('create-task-dialog')
  await browserWindow.webContents.executeJavaScript(\`
    const button = [...document.querySelectorAll('#root-a button')]
      .find((entry) => entry.textContent.trim().toLowerCase() === 'new task')
    if (!button) throw new Error('new-task-button-missing')
    button.click()
  \`)
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      \`document.querySelector('#portal-a [data-paperclip-core-issue-dialog="true"]') !== null\`
    ),
    'new-task-dialog'
  )
  assert.equal(
    await browserWindow.webContents.executeJavaScript(
      "document.getElementById('portal-a').getAttribute('data-paperclip-theme')"
    ),
    'light'
  )
  const createFormDiagnostics = await browserWindow.webContents.executeJavaScript(\`
    const dialog = document.querySelector('#portal-a [data-paperclip-core-issue-dialog="true"]')
    const input = dialog.querySelector('input')
    const textarea = dialog.querySelector('textarea')
    const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    const setTextarea = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setInput.call(input, 'Created through official Core')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    setTextarea.call(textarea, 'Created through the locked embedded operation catalog.')
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    textarea.dispatchEvent(new Event('change', { bubbles: true }))
    const actions = [...dialog.querySelectorAll('button')]
    const snapshot = {
      actions: actions.map((button) => ({
        disabled: button.disabled,
        text: button.textContent.trim(),
        type: button.type
      })),
      inputValue: input.value,
      textareaValue: textarea.value
    }
    snapshot
  \`)
  process.stderr.write('CREATE_FORM_DIAGNOSTICS:' + JSON.stringify(createFormDiagnostics) + '\\n')
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(\`
      [...document.querySelectorAll('#portal-a button')].some(
        (button) => button.textContent.trim().toLowerCase() === 'create task' && !button.disabled
      )
    \`),
    'create-task-action-enabled'
  )
  await wait(25)
  await browserWindow.webContents.executeJavaScript(\`
    const createAction = [...document.querySelectorAll('#portal-a button')].find(
      (button) => button.textContent.trim().toLowerCase() === 'create task'
    )
    if (!createAction) throw new Error('create-task-action-missing')
    createAction.click()
  \`)
  await wait(250)
  process.stderr.write('CREATE_OPERATION_DIAGNOSTICS:' + JSON.stringify({
    accepted: harness.accepted.slice(-8),
    issueRecords: harness.issueRecords,
    portalText: await browserWindow.webContents.executeJavaScript(
      "document.getElementById('portal-a').textContent.slice(0, 1200)"
    ),
    rootText: await browserWindow.webContents.executeJavaScript(
      "document.getElementById('root-a').textContent.slice(0, 1200)"
    )
  }) + '\\n')
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      \`document.getElementById('root-a').textContent.includes('Created through official Core')\`
    ),
    'created-task-visible'
  )
  await wait(1000)
  const createDialogAutoClosed = await browserWindow.webContents.executeJavaScript(
    \`document.querySelector('#portal-a [data-paperclip-core-issue-dialog="true"]') === null\`
  )
  assert.equal(createDialogAutoClosed, true)

  stage('open-task-detail')
  const acceptedBeforeDetail = harness.accepted.length
  await browserWindow.webContents.executeJavaScript(\`
    const link = document.querySelector('#root-a a[href="/ALPHA/issues/ALPHA-1"]')
    if (!link) throw new Error('first-task-link-missing')
    link.click()
  \`)
  await wait(250)
  process.stderr.write('DETAIL_OPERATION_DIAGNOSTICS:' + JSON.stringify({
    accepted: harness.accepted.slice(acceptedBeforeDetail),
    body: await browserWindow.webContents.executeJavaScript(\`(() => ({
      text: document.body.textContent.slice(0, 2400),
      unsupported: document.querySelectorAll('[data-paperclip-unsupported-route]').length
    }))()\`),
    location: await browserWindow.webContents.executeJavaScript(\`({
      hash: window.location.hash,
      pathname: window.location.pathname,
      search: window.location.search
    })\`),
    portal: await browserWindow.webContents.executeJavaScript(\`(() => {
      const portal = document.getElementById('portal-a')
      return {
        childCount: portal.childElementCount,
        html: portal.innerHTML.slice(0, 2400),
        text: portal.textContent.slice(0, 1600)
      }
    })()\`),
    surface: await browserWindow.webContents.executeJavaScript(\`(() => {
      const root = document.getElementById('root-a')
      return {
        currentLinks: [...root.querySelectorAll('a[aria-current]')].map((link) => ({
          current: link.getAttribute('aria-current'),
          href: link.getAttribute('href')
        })),
        detailCount: root.querySelectorAll('[data-paperclip-core-detail]').length,
        html: root.innerHTML.slice(0, 5000),
        text: root.textContent.slice(0, 1600)
      }
    })()\`)
  }) + '\\n')
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      \`document.querySelector('#root-a [data-paperclip-core-detail="issue"]') !== null\`
    ),
    'official-task-detail'
  )
  assert.equal(
    await browserWindow.webContents.executeJavaScript(
      "document.querySelector('#root-a [data-paperclip-core-detail=issue]').textContent.includes('First task')"
    ),
    true
  )

  stage('actual-portpacket-mutations')
  const mutationResults = await executeIsolated(browserWindow, \`(async () => {
    const update = await paperclipHost.transport.request('instance-a', {
      operationId: 'paperclip.embedded.issues.update.v2',
      input: { id: 'issue-a', status: 'in_progress', title: 'First task updated' }
    })
    const comment = await paperclipHost.transport.request('instance-a', {
      operationId: 'paperclip.embedded.issues.comments.add.v2',
      input: { id: 'issue-a', body: 'Actual PortPacket comment' }
    })
    const comments = await paperclipHost.transport.request('instance-a', {
      operationId: 'paperclip.embedded.issues.comments.list.v2',
      input: { id: 'issue-a' }
    })
    return { update, comment, comments }
  })()\`)
  assert.equal(mutationResults.update.status, 'in_progress')
  assert.equal(mutationResults.update.title, 'First task updated')
  assert.equal(mutationResults.comment.body, 'Actual PortPacket comment')
  assert.deepEqual(mutationResults.comments, [])

  stage('theme-update')
  const themeReceipt = await sendLifecycle(harness, {
    kind: 'event',
    eventId: 'theme-instance-a',
    eventType: 'lifecycle.theme.command.v1',
    instanceId: 'instance-a',
    payload: { theme: 'dark', revision: 5 }
  })
  assert.equal(themeReceipt.payload.status, 'ok')
  assert.deepEqual(
    await browserWindow.webContents.executeJavaScript(\`[
      document.getElementById('root-a').getAttribute('data-paperclip-theme'),
      document.getElementById('portal-a').getAttribute('data-paperclip-theme')
    ]\`),
    ['dark', 'dark']
  )

  stage('bounded-registry-open')
  const openedHandles = await executeIsolated(browserWindow, \`
    globalThis.__boundedHandles = [
      paperclipHost.transport.subscribeLive('instance-a', {
        operationId: 'paperclip.embedded.live.subscribe.v2', input: { companyId: 'company-a' }
      }),
      paperclipHost.transport.subscribePlugin('instance-b', {
        operationId: 'paperclip.embedded.plugins.subscribe.v2',
        input: { pluginId: 'allowed-plugin', streamId: 'plugin-stream' }
      }),
      paperclipHost.transport.openTerminal('instance-a', {
        operationId: 'paperclip.embedded.terminal.open.v2', input: { setupSessionId: 'setup-a' }
      })
    ]
    'handles-opened'
  \`)
  assert.equal(openedHandles, 'handles-opened')
  await waitUntil(
    () => Promise.resolve(
      harness.router.snapshot().activeCorrelations === mountedCorrelationBaseline + 3
    ),
    'registry-full'
  )
  stage('bounded-registry-rejection')
  const fullError = await executeIsolated(browserWindow, \`
    paperclipHost.transport.request('instance-a', {
      operationId: 'paperclip.embedded.companies.list.v2', input: {}
    }).then(
      () => ({ status: 'unexpected-success' }),
      (error) => ({
        status: 'rejected',
        name: error && error.name || null,
        message: error && error.message || null,
        code: error && error.code || null
      })
    )
  \`)
  assert.deepEqual(fullError, {
    status: 'rejected',
    name: 'Error',
    message: 'The message is invalid.',
    code: null
  })
  stage('bounded-registry-release-one')
  await executeIsolated(browserWindow, \`globalThis.__boundedHandles[0].close()\`)
  await waitUntil(
    () => Promise.resolve(
      harness.router.snapshot().activeCorrelations === mountedCorrelationBaseline + 2
    ),
    'registry-release-one'
  )
  stage('bounded-registry-after-release-request')
  const afterRelease = await executeIsolated(browserWindow, \`
    paperclipHost.transport.request('instance-a', {
      operationId: 'paperclip.embedded.companies.list.v2', input: {}
    })
  \`)
  assert.equal(afterRelease.length, 2)
  stage('bounded-registry-release-all')
  await executeIsolated(browserWindow, \`
    globalThis.__boundedHandles[1].close()
    globalThis.__boundedHandles[2].close()
    delete globalThis.__boundedHandles
  \`)
  await waitUntil(
    () => Promise.resolve(
      harness.router.snapshot().activeCorrelations === mountedCorrelationBaseline
    ),
    'registry-close-release'
  )

  stage('unknown-plugin-deny')
  const unknownPluginError = await executeIsolated(browserWindow, \`(async () => {
    const subscription = paperclipHost.transport.subscribePlugin('instance-a', {
      operationId: 'paperclip.embedded.plugins.subscribe.v2',
      input: { pluginId: 'unknown-plugin', streamId: 'unknown-stream' }
    })
    return await subscription.next().then(
      () => ({ status: 'unexpected-success' }),
      (error) => ({
        status: 'rejected',
        name: error && error.name,
        message: error && error.message,
        code: error && error.code || null
      })
    )
  })()\`)
  assert.deepEqual(unknownPluginError, {
    status: 'rejected',
    name: 'Error',
    message: 'The message is invalid.',
    code: null
  })
  await waitUntil(
    () => Promise.resolve(
      harness.router.snapshot().activeCorrelations === mountedCorrelationBaseline
    ),
    'unknown-plugin-release'
  )

  stage('deadline-release')
  const deadlineController = new AbortController()
  const deadlinePacket = {
    protocolVersion: 1,
    generation: 1,
    sequence: 999,
    kind: 'request',
    requestId: 'direct-deadline-request',
    instanceId: 'instance-a',
    method: 'transport.request',
    payload: {
      operationId: 'paperclip.embedded.issues.list.v2',
      input: { companyId: 'deadline-company' }
    },
    deadlineMs: Date.now() + 10
  }
  const deadlinePromise = harness.router.dispatchRequest(deadlinePacket, {
    generation: 1,
    instanceId: 'instance-a',
    sessionId: 'direct-deadline-session',
    signal: deadlineController.signal
  })
  await waitUntil(
    () => Promise.resolve(
      harness.router.snapshot().activeCorrelations === mountedCorrelationBaseline + 1
    ),
    'deadline-correlation-open'
  )
  const deadlineError = new Error('deadline')
  deadlineError.code = 'DEADLINE_EXCEEDED'
  deadlineController.abort(deadlineError)
  await assert.rejects(deadlinePromise, (error) => error.code === 'DEADLINE_EXCEEDED')
  assert.equal(harness.router.snapshot().activeCorrelations, mountedCorrelationBaseline)

  stage('csp-deny')
  const csp = await browserWindow.webContents.executeJavaScript(\`new Promise((resolve) => {
    let violation = null
    const onViolation = (event) => { violation = event.violatedDirective }
    document.addEventListener('securitypolicyviolation', onViolation, { once: true })
    const script = document.createElement('script')
    script.src = 'data:text/javascript,window.__paperclipDynamicScriptExecuted=true'
    document.body.appendChild(script)
    setTimeout(() => resolve({
      executed: window.__paperclipDynamicScriptExecuted === true,
      violation
    }), 100)
  })\`)
  assert.equal(csp.executed, false)
  assert.equal(typeof csp.violation, 'string')

  stage('dispose-first-root')
  const disposeA = await sendLifecycle(harness, {
    kind: 'event',
    eventId: 'dispose-instance-a',
    eventType: 'lifecycle.dispose.command.v1',
    instanceId: 'instance-a',
    payload: { revision: 6 }
  })
  assert.equal(disposeA.payload.status, 'ok')
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      "document.getElementById('root-a').childElementCount === 0 && document.getElementById('portal-a').childElementCount === 0"
    ),
    'first-root-disposed-dom'
  )
  await waitUntil(
    () => Promise.resolve(harness.router.snapshot().activeCorrelations === 0),
    'first-root-disposed-correlations'
  )

  stage('remount-second-root')
  const mountB = await sendLifecycle(
    harness,
    mountEvent('instance-b', 'root-b', 'portal-b', 2, 'remount-instance-b')
  )
  assert.equal(mountB.payload.status, 'ok', JSON.stringify(mountB.payload))
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      "document.getElementById('root-b').childElementCount > 0"
    ),
    'second-root-mounted-dom'
  )
  assert.deepEqual(
    await browserWindow.webContents.executeJavaScript(\`[
      document.getElementById('root-b').getAttribute('data-paperclip-theme'),
      document.getElementById('portal-b').getAttribute('data-paperclip-theme')
    ]\`),
    ['light', 'light']
  )

  stage('dispose-second-root')
  const disposeB = await sendLifecycle(harness, {
    kind: 'event',
    eventId: 'dispose-instance-b',
    eventType: 'lifecycle.dispose.command.v1',
    instanceId: 'instance-b',
    payload: { revision: 3 }
  })
  assert.equal(disposeB.payload.status, 'ok')
  await waitUntil(
    async () => await browserWindow.webContents.executeJavaScript(
      "document.getElementById('root-a').childElementCount === 0 && document.getElementById('root-b').childElementCount === 0 && document.getElementById('portal-a').childElementCount === 0 && document.getElementById('portal-b').childElementCount === 0"
    ),
    'disposed-dom'
  )
  const disposedDom = await browserWindow.webContents.executeJavaScript(\`(() => {
    const root = document.getElementById('root-a')
    root.dispatchEvent(new Event('dragenter', { bubbles: true }))
    return {
      active: root.getAttribute('data-paperclip-drag-active'),
      className: root.className,
      theme: root.getAttribute('data-paperclip-theme')
    }
  })()\`)
  assert.deepEqual(disposedDom, { active: null, className: '', theme: null })
  assert.equal(harness.router.snapshot().activeCorrelations, 0)

  await harness.runtime.dispose('actual-iife-complete')
  await harness.router.dispose('actual-iife-complete')
  assert.equal(harness.runtime.snapshot().session.pendingRequestCount, 0)
  assert.equal(browserWindow.webContents.listenerCount('did-finish-load'), 0)
  measurements.rssAfterBytes = process.memoryUsage().rss
  measurements.rssDeltaBytes = measurements.rssAfterBytes - measurements.rssBeforeBytes
  measurements.activeCorrelationsAfterDispose = harness.router.snapshot().activeCorrelations
  measurements.pendingRequestsAfterDispose = harness.runtime.snapshot().session.pendingRequestCount
  measurements.didFinishLoadListenersAfterDispose = browserWindow.webContents.listenerCount('did-finish-load')

  return {
    acceptedMethods: [...new Set(harness.accepted.map(({ method }) => method))].sort(),
    createDialogAutoClosed,
    csp,
    disposed: harness.disposed,
    disposedDom,
    measurements,
    sequence: harness.dispatches.slice(0, 3).map(({ instanceId, sequence }) => ({ instanceId, sequence })),
    serializedRoots,
    worlds
  }
}

async function main() {
  await app.whenReady()
  const actual = await runActualIifeCase()
  const unknown = await runUnknownInstanceCase()
  for (const browserWindow of BrowserWindow.getAllWindows()) browserWindow.destroy()
  return { ok: true, actual, unknown }
}

main().then(
  (result) => {
    process.stdout.write(${JSON.stringify(RESULT_PREFIX)} + JSON.stringify(result) + '\\n')
    app.quit()
  },
  (error) => {
    process.stderr.write(
      'STAGE:' + currentStage + '\\n' +
      (error && error.stack ? error.stack : String(error)) + '\\n'
    )
    process.stdout.write(
      ${JSON.stringify(RESULT_PREFIX)} + JSON.stringify({
        ok: false,
        stage: currentStage,
        message: error && error.message
      }) + '\\n'
    )
    process.exit(1)
  }
)
`
}

async function runElectron(mainPath) {
  if (process.platform === 'darwin' && process.env.CODEX_SANDBOX === 'seatbelt') {
    const error = new Error(
      'Electron E2E cannot launch from the Codex macOS seatbelt sandbox; rerun this exact command with unsandboxed execution'
    )
    error.code = 'ELECTRON_E2E_REQUIRES_UNSANDBOXED_MACOS'
    throw error
  }
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  return await new Promise((resolve, reject) => {
    const child = spawn(electronPath, [mainPath], {
      cwd: path.dirname(mainPath),
      env: environment,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    const timeout = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`Electron actual-IIFE E2E exceeded 45 seconds\nstdout:\n${stdout}\nstderr:\n${stderr}`))
    }, 45_000)
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8')
      if (stdout.includes(`${RESULT_PREFIX}{"ok":false`)) child.kill('SIGKILL')
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timeout)
      resolve({ code, signal, stdout, stderr })
    })
  })
}

test(
  'mounts the actual locked Paperclip IIFE only in isolated world 1001',
  { timeout: 60_000 },
  async () => {
    const actualBytes = await fs.promises.readFile(iifePath)
    assert.equal(actualBytes.byteLength, manifest.bundle.size)
    assert.equal(crypto.createHash('sha256').update(actualBytes).digest('hex'), manifest.bundle.sha256)
    assert.equal(require('electron/package.json').version, '35.1.4')

    const temporaryRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'githave-paperclip-actual-iife-')
    )
    try {
      const htmlPath = path.join(temporaryRoot, 'index.html')
      await fs.promises.writeFile(
        htmlPath,
        '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'none\'; style-src \'unsafe-inline\'; img-src \'none\'; connect-src \'none\'"></head><body><main id="root-a"></main><aside id="portal-a"></aside><main id="root-b"></main><aside id="portal-b"></aside></body></html>'
      )
      const preloadPath = await writePreloadBundle(temporaryRoot)
      const mainPath = path.join(temporaryRoot, 'main.cjs')
      await fs.promises.writeFile(mainPath, mainFixtureSource({ htmlPath, preloadPath }))

      const execution = await runElectron(mainPath)
      const resultLine = execution.stdout
        .split(/\r?\n/)
        .find((line) => line.startsWith(RESULT_PREFIX))
      assert.ok(resultLine, `missing result line\nstdout:\n${execution.stdout}\nstderr:\n${execution.stderr}`)
      const result = JSON.parse(resultLine.slice(RESULT_PREFIX.length))
      assert.equal(
        execution.code,
        0,
        `Electron exited ${execution.code}/${execution.signal}\nstdout:\n${execution.stdout}\nstderr:\n${execution.stderr}`
      )
      assert.equal(result.ok, true, JSON.stringify(result))
      const measurements = result.actual.measurements
      assert.equal(Number.isSafeInteger(measurements.firstContentMs), true)
      assert.equal(measurements.firstContentMs > 0 && measurements.firstContentMs <= 5000, true)
      for (const route of ['projects', 'agents', 'approvals', 'tasks-return']) {
        assert.equal(Number.isSafeInteger(measurements.routeSwitchMs[route]), true, route)
        assert.equal(
          measurements.routeSwitchMs[route] > 0 && measurements.routeSwitchMs[route] <= 5000,
          true,
          route
        )
      }
      for (const localeMetric of ['localeZhMs', 'localeEnMs']) {
        assert.equal(Number.isSafeInteger(measurements[localeMetric]), true, localeMetric)
        assert.equal(measurements[localeMetric] >= 0 && measurements[localeMetric] <= 5000, true)
      }
      assert.equal(Number.isSafeInteger(measurements.rssBeforeBytes), true)
      assert.equal(Number.isSafeInteger(measurements.rssAfterBytes), true)
      assert.equal(Number.isSafeInteger(measurements.rssDeltaBytes), true)
      assert.equal(measurements.activeCorrelationsAfterDispose, 0)
      assert.equal(measurements.pendingRequestsAfterDispose, 0)
      assert.equal(measurements.didFinishLoadListenersAfterDispose, 0)
      process.stdout.write(`GITHAVE_PAPERCLIP_ACTUAL_IIFE_METRICS:${JSON.stringify(measurements)}\n`)
      assert.deepEqual(result.actual.acceptedMethods, [
        'transport.openTerminal',
        'transport.request',
        'transport.subscribeLive',
        'transport.subscribePlugin'
      ])
      assert.deepEqual(result.actual.sequence, [
        { instanceId: 'instance-a', sequence: 2 },
        { instanceId: 'instance-b', sequence: 3 },
        { instanceId: 'instance-a', sequence: 4 }
      ])
      assert.deepEqual(result.unknown, {
        dispatchCount: 0,
        nextExpectedInboundSequence: 2,
        observedInstanceId: 'unknown-instance'
      })
    } finally {
      await fs.promises.rm(temporaryRoot, { recursive: true, force: true })
    }
  }
)
