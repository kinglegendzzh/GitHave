import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url))
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const mainSource = fs.readFileSync(mainPath, 'utf8')
const mainAst = acorn.parse(mainSource, { ecmaVersion: 'latest', sourceType: 'module' })

const EXPECTED_IMPORTS = Object.freeze([
  ['./paperclip/PaperclipTransport.js', 'PaperclipTransport'],
  ['./paperclip/ByteStreamRegistry.js', 'ByteStreamRegistry'],
  ['./paperclip/LiveSubscriptionRegistry.js', 'LiveSubscriptionRegistry'],
  ['./paperclip/PluginEventStreamRegistry.js', 'PluginEventStreamRegistry'],
  ['./paperclip/TerminalStreamRegistry.js', 'TerminalStreamRegistry'],
  ['./paperclip/PaperclipTransportRouter.js', 'PaperclipTransportRouter'],
  ['./paperclip/PaperclipOperationResponseProjector.js', 'createProjectedPaperclipRequest'],
  ['./agentToolchains/AgentAssignmentReadiness.js', 'createAgentAssignmentReadinessRequest']
])

function walk(value, visitor) {
  if (Array.isArray(value)) {
    for (const entry of value) walk(entry, visitor)
    return
  }
  if (value === null || typeof value !== 'object') return
  visitor(value)
  for (const child of Object.values(value)) walk(child, visitor)
}

function functionSource(name) {
  let match = null
  walk(mainAst, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) match = node
  })
  assert.ok(match, `missing function ${name}`)
  return mainSource.slice(match.start, match.end)
}

test('imports each locked transport adapter and router exactly once', () => {
  for (const [modulePath, importedName] of EXPECTED_IMPORTS) {
    const imports = mainAst.body.filter(
      (node) => node.type === 'ImportDeclaration' && node.source.value === modulePath
    )
    assert.equal(imports.length, 1, `missing exact import ${modulePath}`)
    assert.deepEqual(
      imports[0].specifiers.map((specifier) => specifier.imported?.name),
      [importedName]
    )
  }
})

test('constructs one closed backend from Main-owned manager and transport drivers', () => {
  const source = functionSource('createPaperclipTransportBackend')
  for (const constructor of [
    'PaperclipTransport',
    'ByteStreamRegistry',
    'LiveSubscriptionRegistry',
    'PluginEventStreamRegistry',
    'TerminalStreamRegistry',
    'PaperclipTransportRouter'
  ]) {
    assert.equal((source.match(new RegExp(`new\\s+${constructor}\\s*\\(`, 'g')) || []).length, 1)
  }
  for (const driverMethod of [
    'request',
    'openByteStream',
    'connectLive',
    'connectPlugin',
    'openTerminal'
  ]) {
    assert.match(
      source,
      new RegExp(`transportDriver\\.${driverMethod}\\.bind\\(transportDriver\\)`)
    )
  }
  assert.match(
    source,
    /const\s+readinessRequestUpstream\s*=\s*createAgentAssignmentReadinessRequest\s*\(\s*transportDriver\.request\.bind\(transportDriver\)/
  )
  assert.match(
    source,
    /const\s+projectedRequestUpstream\s*=\s*createProjectedPaperclipRequest\s*\(\s*readinessRequestUpstream\s*,\s*coreOperationRegistry\s*\)/
  )
  assert.match(source, /mutationBarrier\.runMain\s*\(\s*descriptor\.operationId/)
  assert.match(source, /activeHandle\s*=\s*projectedRequestUpstream\s*\(\s*descriptor\s*\)/)
  assert.match(source, /requestUpstream\s*:\s*requestUpstream/)
  assert.match(source, /manager\s*:\s*manager/)
  assert.match(source, /sendPacket\s*:\s*sendPacket/)
  assert.doesNotMatch(
    source,
    /ipcMain|ipcRenderer|invoke|channel|renderer|PortEnvelope|routeId|sequence|replay|tombstone/i
  )
})

test('attaches transport and Host requests only through the 009 runtime dispatchers', () => {
  const source = functionSource('attachPaperclipWorldRuntime')
  assert.match(source, /const resolved\s*=\s*resolvePaperclipWorldArtifact\(\)/)
  assert.match(source, /if \(resolved === null\) return null/)
  assert.match(source, /createPaperclipTransportBackend\s*\(/)
  assert.match(source, /artifact\s*:\s*resolved\.artifact/)
  assert.match(source, /operationAuthority\s*:\s*resolved\.operationAuthority/)
  assert.match(source, /operationAuthorityDescriptor\s*:\s*resolved\.operationAuthorityDescriptor/)
  assert.match(
    source,
    /dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)[\s\S]*HOST_BRIDGE_METHODS[\s\S]*hostBridgeOwner\.dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)[\s\S]*backend\.router\.dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)/
  )
  assert.match(
    source,
    /dispatchPacket\s*\(\s*packet\s*,\s*context\s*\)[\s\S]*backend\.router\.dispatchPacket\s*\(\s*packet\s*,\s*context\s*\)/
  )
  assert.match(source, /webContents\.once\(['"]destroyed['"]/)
  assert.match(source, /backend\.dispose\(['"]web-contents-destroyed['"]\)/)
  assert.doesNotMatch(source, /rejectUnavailableDispatch/)
})

test('registers no generic Paperclip business IPC and disposes one backend owner', () => {
  assert.equal((mainSource.match(/let paperclipTransportBackend = null/g) || []).length, 1)
  assert.doesNotMatch(
    mainSource,
    /ipcMain\.(?:handle|on)\(\s*['"](?:githave-)?paperclip-(?:business|transport|request|stream|live|plugin|terminal)/
  )
  const source = functionSource('attachPaperclipWorldRuntime')
  assert.match(source, /paperclipTransportBackend\.dispose\(['"]replace-main-window['"]\)/)
  assert.match(source, /paperclipTransportBackend\s*=\s*backend/)
  assert.match(source, /paperclipTransportBackend === backend/)
})
