import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const bridgePath = path.join(repositoryRoot, 'src/preload/paperclipWorld.js')
const electronViteConfigPath = path.join(repositoryRoot, 'electron.vite.config.mjs')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const runtimePath = path.join(repositoryRoot, 'src/main/security/PaperclipWorldRuntime.js')
const preloadSource = fs.readFileSync(preloadPath, 'utf8')
const bridgeSource = fs.readFileSync(bridgePath, 'utf8')
const electronViteConfigSource = fs.readFileSync(electronViteConfigPath, 'utf8')
const mainSource = fs.readFileSync(mainPath, 'utf8')
const runtimeSource = fs.readFileSync(runtimePath, 'utf8')
const preloadAst = acorn.parse(preloadSource, { ecmaVersion: 'latest', sourceType: 'script' })
const electronViteConfigAst = acorn.parse(electronViteConfigSource, {
  ecmaVersion: 'latest',
  sourceType: 'module'
})
const mainAst = acorn.parse(mainSource, { ecmaVersion: 'latest', sourceType: 'module' })

function walk(value, visitor) {
  if (Array.isArray(value)) {
    for (const entry of value) walk(entry, visitor)
    return
  }
  if (value === null || typeof value !== 'object') return
  visitor(value)
  for (const child of Object.values(value)) walk(child, visitor)
}

function callByIdentifier(name) {
  const calls = []
  walk(preloadAst, (node) => {
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === name) {
      calls.push(node)
    }
  })
  return calls
}

function sourceForFunction(name) {
  let match = null
  walk(mainAst, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) match = node
  })
  assert.ok(match, `missing function ${name}`)
  return mainSource.slice(match.start, match.end)
}

function mainCallsByIdentifier(name) {
  const calls = []
  walk(mainAst, (node) => {
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === name) {
      calls.push(node)
    }
  })
  return calls
}

function objectPropertyValue(objectExpression, propertyName) {
  assert.equal(objectExpression?.type, 'ObjectExpression')
  const matches = objectExpression.properties.filter((property) =>
    property.type === 'Property' &&
    property.computed === false &&
    property.kind === 'init' &&
    (
      (property.key.type === 'Identifier' && property.key.name === propertyName) ||
      (property.key.type === 'Literal' && property.key.value === propertyName)
    )
  )
  assert.equal(matches.length, 1, `expected exactly one ${propertyName} property`)
  return matches[0].value
}

test('loads and installs the production Paperclip isolated-world bridge exactly once', () => {
  assert.match(
    preloadSource,
    /require\(['"]\.\/paperclipWorld(?:\.js)?['"]\)/
  )
  const installCalls = callByIdentifier('installPaperclipWorldBootstrap')
  assert.equal(installCalls.length, 1)
  const call = installCalls[0]
  assert.equal(call.arguments.length, 1)
  assert.equal(call.arguments[0].type, 'ObjectExpression')
  const optionKeys = call.arguments[0].properties.map((property) => property.key.name).sort()
  assert.deepEqual(optionKeys, [
    'contextBridge',
    'createClickNonce',
    'createRequestId',
    'document',
    'ipcRenderer',
    'manifest',
    'maxCompletedRequestIds',
    'maxInFlightRequests',
    'now',
    'readUserActivation',
    'redeemActivationChallenge'
  ])
  assert.ok(preloadSource.indexOf('installPaperclipWorldBootstrap(') < preloadSource.indexOf('const api ='))
})

test('preserves exactly one legacy electron Main World exposure without sharing api', () => {
  const legacyExposures = preloadSource.match(
    /contextBridge\.exposeInMainWorld\(\s*['"]electron['"]\s*,\s*api\s*\)/g
  ) || []
  assert.equal(legacyExposures.length, 1)
  assert.doesNotMatch(preloadSource, /exposeInIsolatedWorld\([^)]*['"]electron['"]/)

  const installCall = callByIdentifier('installPaperclipWorldBootstrap')[0]
  const installSource = preloadSource.slice(installCall.start, installCall.end)
  assert.doesNotMatch(installSource, /\.\.\.\s*api|\bapi\b/)
})

test('derives bootstrap identity from the manifest and exposes only paperclipHost in world 1001', () => {
  assert.match(preloadSource, /paperclip-world-capabilities\.json/)
  assert.match(preloadSource, /manifest\s*:\s*paperclipWorldManifest/)
  assert.match(
    bridgeSource,
    /exposeInIsolatedWorld\(manifest\.worldId,\s*manifest\.globalName,\s*api\)/
  )
  assert.doesNotMatch(preloadSource, /paperclip-world:bootstrap/)
  assert.equal((bridgeSource.match(/paperclip-world:bootstrap/g) || []).length, 0)
})

test('keeps activation channels literal, private, same-turn, and free of renderer claims', () => {
  assert.equal(
    (bridgeSource.match(/['"]githave-paperclip-activation:nonce['"]/g) || []).length,
    1
  )
  assert.equal(
    (preloadSource.match(/['"]githave-paperclip-activation:redeem['"]/g) || []).length,
    1
  )
  assert.match(preloadSource, /readUserActivation\s*:\s*\(\)\s*=>\s*navigator\.userActivation\.isActive/)
  assert.match(
    preloadSource,
    /redeemActivationChallenge\s*:\s*\(input\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]githave-paperclip-activation:redeem['"]\s*,\s*input\s*\)/
  )
  assert.doesNotMatch(preloadSource, /before-input-event/)
  const legacyExposureIndex = preloadSource.indexOf("contextBridge.exposeInMainWorld('electron', api)")
  const activationIndex = preloadSource.indexOf('redeemActivationChallenge')
  assert.ok(activationIndex >= 0 && activationIndex < legacyExposureIndex)
})

test('statically composes one Paperclip runtime owner into the main window load lifecycle', () => {
  const runtimeImports = mainAst.body.filter(
    (node) => node.type === 'ImportDeclaration' &&
      node.source.value === './security/PaperclipWorldRuntime.js'
  )
  assert.equal(runtimeImports.length, 1)
  assert.equal(mainCallsByIdentifier('createPaperclipWorldRuntime').length, 1)
  assert.equal((mainSource.match(/let paperclipWorldRuntime = null/g) || []).length, 1)

  const attachSource = sourceForFunction('attachPaperclipWorldRuntime')
  assert.match(attachSource, /paperclipWorldRuntime\.dispose\(['"]replace-main-window['"]\)/)
  assert.match(attachSource, /paperclipWorldRuntime\s*=\s*createPaperclipWorldRuntime\s*\(/)
  assert.match(attachSource, /paperclipWorldRuntime\.attach\(\)/)
  assert.match(sourceForFunction('registerMainWindow'), /attachPaperclipWorldRuntime\(win\)/)

  assert.match(runtimeSource, /on\(['"]did-finish-load['"]/)
  assert.match(runtimeSource, /on\(['"]did-start-navigation['"]/)
  assert.match(runtimeSource, /#disposeCurrentSession\(['"]reload['"]\)/)
  assert.match(runtimeSource, /on\(['"]render-process-gone['"]/)
  assert.match(runtimeSource, /dispose\(['"]render-process-gone['"]\)/)
  assert.match(runtimeSource, /on\(['"]destroyed['"]/)
  assert.match(runtimeSource, /dispose\(['"]web-contents-destroyed['"]\)/)
  assert.match(runtimeSource, /on\(['"]closed['"]/)
  assert.match(runtimeSource, /dispose\(['"]window-closed['"]\)/)
})

test('bundles only the repo-local Paperclip CommonJS security boundary', () => {
  const defaultExport = electronViteConfigAst.body.find(
    (node) => node.type === 'ExportDefaultDeclaration'
  )
  assert.equal(defaultExport?.declaration?.type, 'CallExpression')
  assert.equal(defaultExport.declaration.callee?.type, 'Identifier')
  assert.equal(defaultExport.declaration.callee.name, 'defineConfig')
  assert.equal(defaultExport.declaration.arguments.length, 1)

  const rootConfig = defaultExport.declaration.arguments[0]
  const mainConfig = objectPropertyValue(rootConfig, 'main')
  const mainBuild = objectPropertyValue(mainConfig, 'build')
  const commonjsOptions = objectPropertyValue(mainBuild, 'commonjsOptions')
  const include = objectPropertyValue(commonjsOptions, 'include')
  const extensions = objectPropertyValue(commonjsOptions, 'extensions')

  assert.equal(include.type, 'ArrayExpression')
  assert.deepEqual(
    include.elements.map((element) => element?.regex?.pattern),
    ['node_modules', 'src\\/main\\/security\\/', 'src\\/main\\/paperclip\\/']
  )
  assert.equal(extensions.type, 'ArrayExpression')
  assert.deepEqual(
    extensions.elements.map((element) => element?.value),
    ['.js', '.cjs']
  )
})

test('has one Main-to-preload bootstrap port transfer and no Paperclip business IPC handler', () => {
  assert.equal((mainSource.match(/\.postMessage\s*\(/g) || []).length, 0)
  assert.equal((runtimeSource.match(/\.postMessage\s*\(/g) || []).length, 1)
  assert.equal((runtimeSource.match(/webContents\.postMessage\s*\(/g) || []).length, 1)
  assert.match(
    runtimeSource,
    /webContents\.postMessage\(\s*this\.#manifest\.bootstrapChannel,\s*descriptor,\s*\[\s*channel\.port2\s*\]\s*\)/s
  )
  assert.doesNotMatch(
    mainSource,
    /ipcMain\.(?:handle|on)\(\s*['"]paperclip-(?:world|business|transport|host|runtime|lifecycle)/
  )
})

test('prepares the verified packaged runtime without fixture or runtime network fallback', () => {
  const resolverSource = sourceForFunction('resolvePaperclipWorldArtifact')
  assert.match(resolverSource, /return paperclipResolvedArtifact/)
  assert.doesNotMatch(resolverSource, /https?:|fetch\s*\(|download|main|master|latest|PATH/i)
  assert.doesNotMatch(resolverSource, /fixture/i)

  const prepareSource = sourceForFunction('preparePaperclipWorldArtifact')
  assert.match(prepareSource, /createPackagedRuntimeAuthority\s*\(/)
  assert.match(prepareSource, /createPackagedRuntimeManagerDriver\s*\(/)
  assert.match(prepareSource, /createProductionPaperclipServices\s*\(/)
  assert.match(prepareSource, /process\.resourcesPath\s*,\s*['"]paperclip-runtime['"]/)
  const managedResolvers = []
  walk(acorn.parse(prepareSource, { ecmaVersion: 'latest' }), (node) => {
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' &&
        node.callee.name === 'resolveAgentToolchainMainService') {
      assert.equal(node.arguments.length, 0)
      managedResolvers.push(node.callee)
    }
  })
  assert.equal(managedResolvers.length, 1)
  const [{ start, end }] = managedResolvers
  // Exclude only the verified local resolver identifier, never literals or other calls.
  const runtimeSource = prepareSource.slice(0, start) + prepareSource.slice(end)
  assert.doesNotMatch(runtimeSource, /readdir|glob|download|main|master|latest|development_fixture|https?:|fetch\s*\(/i)

  const attachSource = sourceForFunction('attachPaperclipWorldRuntime')
  assert.match(attachSource, /const resolved\s*=\s*resolvePaperclipWorldArtifact\(\)/)
  assert.match(attachSource, /if \(resolved === null\) return null/)
  assert.match(attachSource, /artifact\s*:\s*resolved\.artifact/)
  assert.match(attachSource, /manifest\s*:\s*resolved\.worldManifest/)
  assert.doesNotMatch(mainSource, /tests\/fixtures\/.*paperclip|paperclip.*development_fixture/i)
})

test('activation coordinator uses literal private channels and an atomic bound ledger', () => {
  assert.doesNotMatch(mainSource, /before-input-event/)
  assert.equal(
    (mainSource.match(/['"]githave-paperclip-activation:nonce['"]/g) || []).length,
    1
  )
  assert.equal(
    (mainSource.match(/['"]githave-paperclip-activation:redeem['"]/g) || []).length,
    1
  )

  const coordinatorSource = sourceForFunction('createPaperclipActivationCoordinator')
  assert.match(
    coordinatorSource,
    /webContents\.send\(\s*['"]githave-paperclip-activation:nonce['"]/s
  )
  assert.match(
    coordinatorSource,
    /ipcMain\.handle\(\s*['"]githave-paperclip-activation:redeem['"]/s
  )
  for (const binding of [
    'activationControlId',
    'expiresAt',
    'generation',
    'grantOrSessionId',
    'instanceId',
    'intent',
    'launchGrantId',
    'requestPayload',
    'senderFrame',
    'senderFrameRoutingId',
    'tabId',
    'webContents',
    'webContentsId'
  ]) {
    assert.match(coordinatorSource, new RegExp(`\\b${binding}\\b`))
  }
  assert.match(coordinatorSource, /event\.senderFrame/)
  assert.match(coordinatorSource, /event\.sender/)
  assert.match(coordinatorSource, /resolveBinding\s*\(/)
  assert.match(coordinatorSource, /challenges\.delete\(input\.challengeId\)/)
  assert.match(coordinatorSource, /grants\.delete\(record\.launchGrantId\)/)
  assert.match(coordinatorSource, /consumedClickNonces\.add\(input\.clickNonce\)/)
  assert.doesNotMatch(coordinatorSource, /async\s+function\s+redeem|activated|userActivation|keydown|keyup/)
})

test('activation redemption rejects forged, stale, replayed, and cross-control claims', () => {
  const coordinatorSource = sourceForFunction('createPaperclipActivationCoordinator')
  const createCoordinator = vm.runInNewContext(`(${coordinatorSource})`)
  const handlers = new Map()
  const ids = [
    'challenge-1', 'grant-1',
    'challenge-2', 'grant-2',
    'challenge-3', 'grant-3'
  ]
  let clock = 1_000
  let currentBinding = null
  const coordinator = createCoordinator({
    createId: () => ids.shift(),
    ipcMain: {
      handle(channel, handler) {
        assert.equal(handlers.has(channel), false)
        handlers.set(channel, handler)
      },
      removeHandler(channel) {
        handlers.delete(channel)
      }
    },
    now: () => clock,
    resolveBinding: () => currentBinding
  })

  const senderFrame = { routingId: 7 }
  const sent = []
  const webContents = {
    id: 11,
    send(channel, payload) {
      sent.push({ channel, payload })
    }
  }
  const issueInput = {
    activationControlId: 'terminal-launch',
    expiresAt: 2_000,
    generation: 3,
    grantOrSessionId: 'session-1',
    instanceId: 'instance-1',
    intent: 'terminal',
    method: 'host.openTerminal',
    protocolVersion: 1,
    requestPayload: {
      companyId: 'company-1',
      projectId: 'project-1',
      issueId: 'issue-1',
      workspaceId: 'workspace-1'
    },
    senderFrame,
    tabId: 'tab-1',
    webContents
  }
  currentBinding = {
    activationControlId: issueInput.activationControlId,
    generation: issueInput.generation,
    grantOrSessionId: issueInput.grantOrSessionId,
    instanceId: issueInput.instanceId,
    intent: issueInput.intent,
    requestPayload: issueInput.requestPayload,
    senderFrameRoutingId: senderFrame.routingId,
    tabId: issueInput.tabId,
    webContentsId: webContents.id
  }

  const publicGrant = coordinator.issue(issueInput)
  assert.deepEqual([...Object.keys(publicGrant)].sort(), ['activationControlId', 'launchGrantId'])
  assert.deepEqual(JSON.parse(JSON.stringify(publicGrant)), {
    activationControlId: 'terminal-launch',
    launchGrantId: 'grant-1'
  })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].channel, 'githave-paperclip-activation:nonce')
  assert.deepEqual([...Object.keys(sent[0].payload)].sort(), [
    'activationControlId',
    'challengeId',
    'generation',
    'instanceId',
    'method',
    'protocolVersion',
    'requestPayload'
  ])

  const redeem = handlers.get('githave-paperclip-activation:redeem')
  assert.equal(typeof redeem, 'function')
  const event = { sender: webContents, senderFrame }
  const validInput = {
    activationControlId: 'terminal-launch',
    challengeId: 'challenge-1',
    clickNonce: 'click-1',
    generation: 3,
    instanceId: 'instance-1',
    method: 'host.openTerminal',
    requestPayload: issueInput.requestPayload,
    sessionId: 'session-1'
  }

  assert.equal(redeem(event, { ...validInput, activated: true }), false)
  assert.equal(redeem({ sender: { id: 11 }, senderFrame }, validInput), false)
  currentBinding = { ...currentBinding, tabId: 'old-tab' }
  assert.equal(redeem(event, validInput), false)
  currentBinding = { ...currentBinding, tabId: 'tab-1' }
  assert.equal(redeem(event, { ...validInput, activationControlId: 'other-control' }), false)
  assert.equal(redeem(event, { ...validInput, instanceId: 'instance-other' }), false)
  assert.equal(redeem(event, {
    ...validInput,
    requestPayload: {
      ...validInput.requestPayload,
      workspaceId: 'workspace-other'
    }
  }), false)
  assert.equal(redeem(event, validInput), true)
  assert.equal(redeem(event, validInput), false)

  const second = coordinator.issue({
    ...issueInput,
    grantOrSessionId: 'session-2'
  })
  assert.equal(second.launchGrantId, 'grant-2')
  currentBinding = {
    ...currentBinding,
    grantOrSessionId: 'session-2'
  }
  assert.equal(redeem(event, {
    ...validInput,
    challengeId: 'challenge-2',
    sessionId: 'session-2'
  }), false)

  const third = coordinator.issue({
    ...issueInput,
    expiresAt: 1_100,
    grantOrSessionId: 'session-3'
  })
  assert.equal(third.launchGrantId, 'grant-3')
  currentBinding = {
    ...currentBinding,
    grantOrSessionId: 'session-3'
  }
  clock = 1_101
  assert.equal(redeem(event, {
    ...validInput,
    challengeId: 'challenge-3',
    clickNonce: 'click-3',
    sessionId: 'session-3'
  }), false)

  coordinator.dispose()
  assert.equal(handlers.size, 0)
})
