import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const runtimeModulePath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldRuntime.js')
const { createPaperclipWorldRuntime } = require(runtimeModulePath)

assert.equal(typeof createPaperclipWorldRuntime, 'function')

const electronPath = require('electron')
const manifestPath = path.join(repositoryRoot, 'config/paperclip-world-capabilities.json')
const operationCatalogPath = path.join(repositoryRoot, 'config/paperclip-transport-operations.json')
const operationSchemaRegistryPath = path.join(
  repositoryRoot,
  'config/paperclip-transport-schemas.json'
)
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-9.json')
const installerPath = path.join(repositoryRoot, 'src/preload/paperclipWorld.js')
const injectorPath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldInjector.js')
const RESULT_PREFIX = 'GITHAVE_PAPERCLIP_E2E:'

function containsNodeType(value, nodeType) {
  if (Array.isArray(value)) return value.some((entry) => containsNodeType(entry, nodeType))
  if (value === null || typeof value !== 'object') return false
  if (value.type === nodeType) return true
  return Object.values(value).some((entry) => containsNodeType(entry, nodeType))
}

async function writeReactIife(temporaryRoot) {
  const entryPath = path.join(temporaryRoot, 'react-entry.jsx')
  const outputDirectory = path.join(temporaryRoot, 'dist')
  const outputPath = path.join(outputDirectory, 'paperclip-core.iife.js')
  const source = `
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

function App() {
  const [count, setCount] = useState(0)
  const rootElement = document.getElementById('paperclip-root')

  useEffect(() => {
    rootElement.dataset.isolation = JSON.stringify({
      paperclipHost: typeof window.paperclipHost,
      electron: typeof window.electron,
      vueDesktopApi: typeof window.vueDesktopApi,
      process: typeof window.process,
      require: typeof window.require
    })
    ;(async () => {
      for (let index = 0; index < 4; index += 1) {
        const instanceId = index % 2 === 0 ? 'instance-a' : 'instance-b'
        const response = await window.paperclipHost.runtime.status(instanceId, {})
        if (response.status !== 'ready:' + instanceId) {
          throw new Error('unexpected-status')
        }
      }
      rootElement.dataset.ping = 'ready'
    })().catch((error) => {
      rootElement.dataset.error = error && error.code ? error.code : 'fixture-error'
    })
  }, [rootElement])

  async function increment() {
    setCount((value) => value + 1)
    await window.paperclipHost.runtime.status('instance-b', {})
    rootElement.dataset.extraPing = 'ready'
  }

  function startPending() {
    window.paperclipHost.runtime.ensureReady('pending-instance', {
      instanceId: 'pending-instance'
    }).catch(() => undefined)
  }

  async function startStream() {
    try {
      const reader = window.paperclipHost.transport.openByteStream('instance-b', {
        operationId: 'paperclip.embedded.boardchat.open.v2',
        input: {
          companyId: 'company-a',
          issueId: 'issue-a',
          prompt: 'one'
        }
      })
      rootElement.dataset.streamRequested = 'ready'
      const bytes = await reader.read()
      if (!(bytes instanceof Uint8Array) || new TextDecoder().decode(bytes) !== 'one') {
        throw new Error('unexpected-stream-bytes')
      }
      reader.cancel()
      rootElement.dataset.stream = 'ready'
    } catch (error) {
      rootElement.dataset.error = 'stream-fixture-error:' + (
        error && (error.code || error.message) || String(error)
      )
    }
  }

  return React.createElement(
    React.Fragment,
    null,
    React.createElement('button', { id: 'counter', onClick: increment }, String(count)),
    React.createElement('button', { id: 'pending', onClick: startPending }, 'pending'),
    React.createElement('button', { id: 'stream', onClick: startStream }, 'stream')
  )
}

window.addEventListener('error', (event) => {
  document.getElementById('paperclip-root').dataset.error = 'window-error:' + event.message
})
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason
  document.getElementById('paperclip-root').dataset.error = 'unhandled:' + (reason && (reason.code || reason.message) || String(reason))
})
createRoot(document.getElementById('paperclip-root')).render(React.createElement(App))
`
  await fs.promises.writeFile(entryPath, source)
  const { build } = await import('vite')
  await build({
    configFile: false,
    root: temporaryRoot,
    logLevel: 'silent',
    define: {
      'process.env.NODE_ENV': JSON.stringify('production')
    },
    resolve: {
      alias: {
        react: path.join(repositoryRoot, 'node_modules/react/index.js'),
        'react-dom/client': path.join(repositoryRoot, 'node_modules/react-dom/client.js')
      }
    },
    build: {
      emptyOutDir: true,
      minify: false,
      outDir: outputDirectory,
      lib: {
        entry: entryPath,
        name: 'PaperclipFixture',
        formats: ['iife'],
        fileName: () => 'paperclip-core.iife.js'
      },
      rollupOptions: {
        output: { inlineDynamicImports: true }
      }
    }
  })

  const viteOutput = await fs.promises.readFile(outputPath, 'utf8')
  const wrapped = `(function(){const isolatedContract={paperclipHost:typeof window.paperclipHost,vueDesktopApi:typeof window.vueDesktopApi,electron:typeof window.electron,require:typeof require,process:typeof process};document.documentElement.dataset.isolatedContract=JSON.stringify(isolatedContract);if(!window.paperclipHost||window.vueDesktopApi||window.electron||typeof require!=='undefined'||typeof process!=='undefined'){throw new Error('isolated-world-contract')}\n${viteOutput}\n})()`
  const syntaxTree = acorn.parse(wrapped, { ecmaVersion: 'latest', sourceType: 'script' })
  assert.equal(containsNodeType(syntaxTree, 'ImportExpression'), false)
  assert.doesNotMatch(wrapped, /URL\.createObjectURL|new\s+Blob\s*\(/)
  await fs.promises.writeFile(outputPath, wrapped)
  return outputPath
}

async function writePreloadBundle(temporaryRoot) {
  const entryPath = path.join(temporaryRoot, 'preload-entry.cjs')
  const outputPath = path.join(temporaryRoot, 'preload.cjs')
  const source = `
const { contextBridge, ipcRenderer } = require('electron')
const { installPaperclipWorldBootstrap } = require(${JSON.stringify(installerPath)})
const manifest = require(${JSON.stringify(manifestPath)})
let requestId = 0
let clickNonce = 0

ipcRenderer.on(manifest.bootstrapChannel, (_event, descriptor) => {
  const authority = JSON.stringify(descriptor && descriptor.operationAuthority)
  const forbidden = [
    'actorScopes',
    'idBindings',
    'mainTarget',
    'runtimeManifest',
    'sideEffect',
    'sourceAnchorId',
    'sourceLock'
  ]
  document.documentElement.dataset.operationAuthority = forbidden.some((key) =>
    authority.includes('"' + key + '"')
  ) ? 'leaked' : 'public'
})

contextBridge.exposeInMainWorld('vueDesktopApi', Object.freeze({
  invoke(channel) {
    return ipcRenderer.invoke(channel)
  }
}))

const controller = installPaperclipWorldBootstrap({
  contextBridge,
  ipcRenderer,
  manifest,
  document,
  now: Date.now,
  createRequestId: () => 'renderer-request-' + (++requestId),
  createClickNonce: () => 'private-click-' + (++clickNonce),
  readUserActivation: () => navigator.userActivation.isActive,
  redeemActivationChallenge: (input) => ipcRenderer.invoke('githave-paperclip-activation:redeem', input),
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
                : "module.exports = { readFileSync() { throw new Error('disabled-in-sandbox-fixture') } }",
            loader: 'js'
          }))
        }
      }
    ],
    logLevel: 'silent'
  })
  return outputPath
}

async function writeMaliciousPreloads(temporaryRoot) {
  const modes = ['gap', 'replay', 'out-of-order', 'stale', 'envelope']
  const outputs = {}
  for (const mode of modes) {
    const outputPath = path.join(temporaryRoot, `preload-${mode}.cjs`)
    const source = `
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInIsolatedWorld(1001, 'paperclipHost', Object.freeze({}))
ipcRenderer.on('paperclip-world:bootstrap', (event, descriptor) => {
  const port = event.ports[0]
  port.start()
  const request = (sequence, generation = descriptor.generation) => ({
    protocolVersion: 1,
    generation,
    sequence,
    kind: 'request',
    requestId: 'fault-request',
    instanceId: 'instance-a',
    method: 'runtime.status',
    payload: {},
    deadlineMs: Date.now() + 1000
  })
  const eventPacket = (sequence) => ({
    protocolVersion: 1,
    generation: descriptor.generation,
    sequence,
    kind: 'event',
    eventId: 'fault-event-' + sequence,
    eventType: 'lifecycle.receipt.v1',
    instanceId: 'instance-a',
    payload: {
      action: 'theme',
      code: 'OK',
      commandEventId: 'fault-command-' + sequence,
      revision: sequence,
      status: 'ok'
    }
  })
  if (${JSON.stringify(mode)} === 'gap') port.postMessage(request(2))
  if (${JSON.stringify(mode)} === 'replay') {
    port.postMessage(request(1))
    setTimeout(() => port.postMessage(request(1)), 10)
  }
  if (${JSON.stringify(mode)} === 'out-of-order') {
    port.postMessage(eventPacket(1))
    port.postMessage(eventPacket(3))
  }
  if (${JSON.stringify(mode)} === 'stale') port.postMessage(request(1, descriptor.generation - 1))
  if (${JSON.stringify(mode)} === 'envelope') {
    port.postMessage({
      protocolVersion: 1,
      generation: descriptor.generation,
      sequence: 1,
      kind: 'request',
      PortEnvelope: request(1)
    })
  }
})
`
    await fs.promises.writeFile(outputPath, source)
    outputs[mode] = outputPath
  }
  return outputs
}

function mainFixtureSource(paths) {
  return `
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, MessageChannelMain } = require('electron')
const { createPaperclipWorldRuntime } = require(${JSON.stringify(runtimeModulePath)})
const { PaperclipWorldInjector } = require(${JSON.stringify(injectorPath)})
const manifest = require(${JSON.stringify(manifestPath)})
const operationCatalog = require(${JSON.stringify(operationCatalogPath)})
const operationSchemaRegistry = require(${JSON.stringify(operationSchemaRegistryPath)})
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

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-gpu')

const artifactPath = ${JSON.stringify(paths.iifePath)}
const artifactBytes = fs.readFileSync(artifactPath)
const artifactSha256 = crypto.createHash('sha256').update(artifactBytes).digest('hex')
const artifact = Object.freeze({
  resourceRoot: ${JSON.stringify(paths.temporaryRoot)},
  relativeFile: path.relative(${JSON.stringify(paths.temporaryRoot)}, artifactPath),
  sha256: artifactSha256,
  sourceUrl: 'githave-paperclip://core/' + artifactSha256
})
const noopPath = path.join(${JSON.stringify(paths.temporaryRoot)}, 'noop.iife.js')
fs.writeFileSync(noopPath, '(function(){})()')
const noopBytes = fs.readFileSync(noopPath)
const noopSha256 = crypto.createHash('sha256').update(noopBytes).digest('hex')
const noopArtifact = Object.freeze({
  resourceRoot: ${JSON.stringify(paths.temporaryRoot)},
  relativeFile: 'noop.iife.js',
  sha256: noopSha256,
  sourceUrl: 'githave-paperclip://core/' + noopSha256
})

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForMainWorld(window, expression, timeoutMs = 5000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await window.webContents.executeJavaScript(expression)
    if (value) return value
    await wait(25)
  }
  throw new Error('main-world wait timed out')
}

function createWindow(preload) {
  const browserWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  browserWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    process.stderr.write('PRELOAD_ERROR:' + preloadPath + ':' + (error && error.stack ? error.stack : String(error)) + '\\n')
  })
  browserWindow.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) process.stderr.write('RENDERER_CONSOLE:' + message + '\\n')
  })
  return browserWindow
}

async function runValidCase() {
  const browserWindow = createWindow(${JSON.stringify(paths.preloadPath)})
  const dispatches = []
  let pendingAborted = false
  let streamRequestAborted = false
  let streamRequestId = null
  let sessionCounter = 0
  const runtime = createPaperclipWorldRuntime({
    browserWindow,
    createMessageChannel: () => new MessageChannelMain(),
    createSessionId: () => 'valid-session-' + (++sessionCounter),
    injector: new PaperclipWorldInjector({ manifest }),
    manifest,
    operationAuthority,
    operationAuthorityDescriptor,
    artifact,
    initialInstanceIds: ['instance-a', 'instance-b', 'pending-instance'],
    maxInFlightRequests: 8,
    maxCompletedRequestIds: 2,
    dispatchPacket: async (packet) => {
      dispatches.push({ generation: packet.generation, sequence: packet.sequence, kind: packet.kind, instanceId: packet.instanceId })
    },
    dispatchRequest: async (packet, context) => {
      dispatches.push({ generation: packet.generation, sequence: packet.sequence, kind: packet.kind, method: packet.method, instanceId: packet.instanceId })
      if (packet.method === 'runtime.ensureReady' && packet.payload.instanceId === 'pending-instance') {
        return new Promise((_resolve, reject) => {
          context.signal.addEventListener('abort', () => {
            pendingAborted = true
            reject(new Error('aborted'))
          }, { once: true })
        })
      }
      if (packet.method === 'runtime.status') {
        return { status: 'ready:' + packet.instanceId }
      }
      if (packet.method === 'transport.openByteStream') {
        streamRequestId = packet.requestId
        return new Promise((_resolve, reject) => {
          context.signal.addEventListener('abort', () => {
            streamRequestAborted = true
            reject(new Error('aborted'))
          }, { once: true })
        })
      }
      throw new Error('unexpected-fixture-method')
    }
  })
  runtime.attach()
  await browserWindow.loadFile(${JSON.stringify(paths.htmlPath)})
  try {
    await runtime.waitForReady(1)
  } catch (error) {
    const contract = await browserWindow.webContents.executeJavaScript("document.documentElement.dataset.isolatedContract || 'not-executed'")
    throw new Error('runtime-ready-failed:' + error.code + ':' + contract)
  }
  let startupState
  try {
    startupState = await waitForMainWorld(
      browserWindow,
      "document.getElementById('paperclip-root').dataset.ping || document.getElementById('paperclip-root').dataset.error"
    )
  } catch (error) {
    const startupDom = await browserWindow.webContents.executeJavaScript("JSON.stringify({html:document.getElementById('paperclip-root').outerHTML,documentDataset:document.documentElement.dataset.isolatedContract})")
    throw new Error('startup-port-timeout:' + JSON.stringify({
      dom: JSON.parse(startupDom),
      runtime: runtime.snapshot(),
      dispatches
    }))
  }
  if (startupState !== 'ready') {
    const startupDataset = await browserWindow.webContents.executeJavaScript("JSON.stringify(document.getElementById('paperclip-root').dataset)")
    throw new Error('startup-port-failed:' + startupDataset)
  }

  const mainWorld = await browserWindow.webContents.executeJavaScript(${JSON.stringify(`({
    paperclipHost: typeof window.paperclipHost,
    vueDesktopApi: typeof window.vueDesktopApi,
    electron: typeof window.electron,
    process: typeof window.process,
    require: typeof window.require,
    operationAuthority: document.documentElement.dataset.operationAuthority,
    isolation: document.getElementById('paperclip-root').dataset.isolation
  })`)})
  const isolated = JSON.parse(mainWorld.isolation)
  assert.deepEqual(isolated, {
    paperclipHost: 'object',
    electron: 'undefined',
    vueDesktopApi: 'undefined',
    process: 'undefined',
    require: 'undefined'
  })
  assert.equal(mainWorld.paperclipHost, 'undefined')
  assert.equal(mainWorld.vueDesktopApi, 'object')
  assert.equal(mainWorld.electron, 'undefined')
  assert.equal(mainWorld.process, 'undefined')
  assert.equal(mainWorld.require, 'undefined')
  assert.equal(mainWorld.operationAuthority, 'public')

  const beforeDomBus = dispatches.length
  await browserWindow.webContents.executeJavaScript(${JSON.stringify(`
    window.postMessage({ method: 'runtime.status' }, '*')
    document.dispatchEvent(new CustomEvent('paperclip-command', { detail: { method: 'runtime.status' } }))
  `)})
  await wait(50)
  assert.equal(dispatches.length, beforeDomBus)
  const domBusDispatchDelta = dispatches.length - beforeDomBus
  const genericInvoke = await browserWindow.webContents.executeJavaScript(${JSON.stringify(`
    window.vueDesktopApi.invoke('paperclip-business').then(
      () => 'unexpected-success',
      () => 'no-handler'
    )
  `)})
  assert.equal(genericInvoke, 'no-handler')

  await browserWindow.webContents.executeJavaScript("document.getElementById('stream').click()")
  await waitForMainWorld(browserWindow, "document.getElementById('paperclip-root').dataset.streamRequested === 'ready'")
  while (streamRequestId === null) await wait(10)
  runtime.send({ kind: 'credit', streamId: 'host-credit', instanceId: 'instance-a', creditBytes: 1 })
  runtime.send({ kind: 'credit', streamId: streamRequestId, instanceId: 'instance-b', creditBytes: 128 })
  runtime.send({ kind: 'stream', streamId: streamRequestId, frameType: 'data', instanceId: 'instance-b', payload: { bytes: 'one' } })
  await waitForMainWorld(browserWindow, "document.getElementById('paperclip-root').dataset.stream === 'ready' || document.getElementById('paperclip-root').dataset.error")
  const streamState = await browserWindow.webContents.executeJavaScript("document.getElementById('paperclip-root').dataset.stream || document.getElementById('paperclip-root').dataset.error")
  assert.equal(streamState, 'ready')
  while (!streamRequestAborted) await wait(10)
  await browserWindow.webContents.executeJavaScript("document.getElementById('counter').click()")
  await waitForMainWorld(browserWindow, "document.getElementById('counter').textContent === '1' && document.getElementById('paperclip-root').dataset.extraPing === 'ready'")

  const firstSnapshot = runtime.snapshot()
  assert.equal(firstSnapshot.generation, 1)
  assert.equal(firstSnapshot.session.nextExpectedInboundSequence, 9)
  assert.equal(firstSnapshot.session.nextOutboundSequence, 9)
  assert.equal(firstSnapshot.session.completedRequestCount, 2)
  assert.deepEqual(new Set(dispatches.filter((entry) => entry.method === 'runtime.status').map((entry) => entry.instanceId)), new Set(['instance-a', 'instance-b']))

  await browserWindow.webContents.executeJavaScript("document.getElementById('pending').click()")
  while (runtime.snapshot().session.pendingRequestCount !== 1) await wait(10)
  browserWindow.reload()
  await runtime.waitForReady(2)
  await waitForMainWorld(browserWindow, "document.getElementById('paperclip-root').dataset.ping === 'ready'")
  assert.equal(pendingAborted, true)
  const secondSnapshot = runtime.snapshot()
  assert.equal(secondSnapshot.generation, 2)
  assert.equal(secondSnapshot.session.nextExpectedInboundSequence, 5)
  assert.equal(secondSnapshot.session.nextOutboundSequence, 5)
  assert.equal(secondSnapshot.session.completedRequestCount, 2)
  assert.equal(dispatches.find((entry) => entry.generation === 2).sequence, 1)

  await runtime.dispose('valid-complete')
  const closedSnapshot = runtime.snapshot()
  assert.equal(closedSnapshot.session.nextExpectedInboundSequence, null)
  assert.equal(closedSnapshot.session.nextOutboundSequence, null)
  assert.equal(closedSnapshot.session.pendingRequestCount, 0)
  assert.equal(closedSnapshot.session.completedRequestCount, 0)
  assert.equal(browserWindow.webContents.listenerCount('did-finish-load'), 0)
  if (browserWindow.webContents.isLoading()) {
    await new Promise((resolve) => browserWindow.webContents.once('did-stop-loading', resolve))
  }
  return {
    clicked: true,
    pingPong: true,
    boundedCompleted: firstSnapshot.session.completedRequestCount,
    firstGeneration: firstSnapshot.generation,
    secondGeneration: secondSnapshot.generation,
    firstInboundNext: firstSnapshot.session.nextExpectedInboundSequence,
    firstOutboundNext: firstSnapshot.session.nextOutboundSequence,
    pendingAborted,
    streamRequestAborted,
    isolation: isolated,
    mainWorld: {
      paperclipHost: mainWorld.paperclipHost,
      vueDesktopApi: mainWorld.vueDesktopApi,
      operationAuthority: mainWorld.operationAuthority
    },
    domBusDispatchDelta,
    genericInvoke
  }
}

async function runFaultCase(mode) {
  const browserWindow = createWindow(${JSON.stringify(paths.maliciousPreloads)}[mode])
  let dispatchCount = 0
  let aborted = false
  const runtime = createPaperclipWorldRuntime({
    browserWindow,
    createMessageChannel: () => new MessageChannelMain(),
    createSessionId: () => 'fault-' + mode,
    injector: new PaperclipWorldInjector({ manifest }),
    manifest,
    operationAuthority,
    operationAuthorityDescriptor,
    artifact: noopArtifact,
    initialInstanceIds: ['instance-a'],
    maxInFlightRequests: 2,
    maxCompletedRequestIds: 2,
    dispatchPacket: async () => {
      dispatchCount += 1
    },
    dispatchRequest: async (_packet, context) => {
      dispatchCount += 1
      if (mode === 'replay') {
        return new Promise((_resolve, reject) => {
          context.signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('aborted'))
          }, { once: true })
        })
      }
      return { status: 'ready' }
    }
  })
  runtime.attach()
  try {
    await browserWindow.loadFile(${JSON.stringify(paths.htmlPath)})
  } catch (error) {
    throw new Error('fault-load-' + mode + ':' + error.message)
  }
  await runtime.waitForReady(1)
  await wait(150)
  const snapshot = runtime.snapshot()
  const closed = snapshot.session.state === 'CLOSED'
  if (mode === 'gap' || mode === 'replay' || mode === 'out-of-order' || mode === 'stale') {
    assert.equal(closed, true)
  }
  if (mode === 'gap' || mode === 'stale' || mode === 'envelope') assert.equal(dispatchCount, 0)
  if (mode === 'out-of-order') assert.equal(dispatchCount, 1)
  if (mode === 'replay') {
    assert.equal(dispatchCount, 1)
    assert.equal(aborted, true)
  }
  await runtime.dispose('fault-complete')
  browserWindow.destroy()
  return { mode, closed, dispatchCount, aborted }
}

async function main() {
  await app.whenReady()
  const valid = await runValidCase()
  const faults = []
  for (const mode of ['gap', 'replay', 'out-of-order', 'stale', 'envelope']) {
    faults.push(await runFaultCase(mode))
  }
  for (const browserWindow of BrowserWindow.getAllWindows()) browserWindow.destroy()
  return { ok: true, valid, faults }
}

main().then(
  (result) => {
    process.stdout.write(${JSON.stringify(RESULT_PREFIX)} + JSON.stringify(result) + '\\n')
    app.quit()
  },
  (error) => {
    process.stderr.write(error && error.stack ? error.stack + '\\n' : String(error) + '\\n')
    const failureLine = ${JSON.stringify(RESULT_PREFIX)} + JSON.stringify({ ok: false, message: error && error.message }) + '\\n'
    process.stdout.write(failureLine)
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
      reject(new Error(`Electron E2E exceeded 30 seconds\nstdout:\n${stdout}\nstderr:\n${stderr}`))
    }, 30_000)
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
  'proves the Paperclip isolated-world boundary in a packaged Electron process',
  { timeout: 45_000 },
  async () => {
    const temporaryRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'githave-paperclip-isolation-')
    )
    try {
      const htmlPath = path.join(temporaryRoot, 'index.html')
      await fs.promises.writeFile(
        htmlPath,
        '<!doctype html><html><body><main id="paperclip-root"></main></body></html>'
      )
      const iifePath = await writeReactIife(temporaryRoot)
      const preloadPath = await writePreloadBundle(temporaryRoot)
      const maliciousPreloads = await writeMaliciousPreloads(temporaryRoot)
      const mainPath = path.join(temporaryRoot, 'main.cjs')
      await fs.promises.writeFile(
        mainPath,
        mainFixtureSource({
          temporaryRoot,
          htmlPath,
          iifePath,
          preloadPath,
          maliciousPreloads
        })
      )

      const execution = await runElectron(mainPath)
      assert.equal(
        execution.code,
        0,
        `Electron exited with code=${execution.code} signal=${execution.signal}\nstderr:\n${execution.stderr}\nstdout:\n${execution.stdout}`
      )
      const resultLine = execution.stdout
        .split(/\r?\n/)
        .find((line) => line.startsWith(RESULT_PREFIX))
      assert.ok(
        resultLine,
        `missing JSON result\nstderr:\n${execution.stderr}\nstdout:\n${execution.stdout}`
      )
      const result = JSON.parse(resultLine.slice(RESULT_PREFIX.length))
      assert.equal(result.ok, true)
      assert.deepEqual(result.valid.isolation, {
        paperclipHost: 'object',
        electron: 'undefined',
        vueDesktopApi: 'undefined',
        process: 'undefined',
        require: 'undefined'
      })
      assert.deepEqual(result.valid.mainWorld, {
        paperclipHost: 'undefined',
        vueDesktopApi: 'object',
        operationAuthority: 'public'
      })
      assert.equal(result.valid.clicked, true)
      assert.equal(result.valid.pingPong, true)
      assert.equal(result.valid.pendingAborted, true)
      assert.equal(result.valid.streamRequestAborted, true)
      assert.equal(result.valid.boundedCompleted, 2)
      assert.equal(result.valid.firstGeneration, 1)
      assert.equal(result.valid.secondGeneration, 2)
      assert.equal(result.valid.firstInboundNext, 9)
      assert.equal(result.valid.firstOutboundNext, 9)
      assert.equal(result.valid.genericInvoke, 'no-handler')
      assert.equal(result.valid.domBusDispatchDelta, 0)
      assert.deepEqual(
        result.faults.map((entry) => [entry.mode, entry.dispatchCount]),
        [
          ['gap', 0],
          ['replay', 1],
          ['out-of-order', 1],
          ['stale', 0],
          ['envelope', 0]
        ]
      )
      assert.deepEqual(
        result.faults.map((entry) => [entry.mode, entry.closed]),
        [
          ['gap', true],
          ['replay', true],
          ['out-of-order', true],
          ['stale', true],
          ['envelope', false]
        ]
      )
      assert.equal(result.faults.find((entry) => entry.mode === 'replay').aborted, true)
    } finally {
      await fs.promises.rm(temporaryRoot, { recursive: true, force: true })
    }
  }
)
