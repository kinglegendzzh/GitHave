import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const mainSource = fs.readFileSync(mainPath, 'utf8')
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

function functionSource(name) {
  let match = null
  walk(mainAst, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) match = node
  })
  assert.ok(match, `missing function ${name}`)
  return mainSource.slice(match.start, match.end)
}

function appReadyHandler() {
  let match = null
  walk(mainAst, (node) => {
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'MemberExpression' &&
      node.callee.object?.name === 'app' &&
      node.callee.property?.name === 'on' &&
      node.arguments[0]?.value === 'ready' &&
      ['ArrowFunctionExpression', 'FunctionExpression'].includes(node.arguments[1]?.type)
    ) {
      match = { call: node, handler: node.arguments[1] }
    }
  })
  assert.ok(match, 'missing app ready handler')
  return match
}

function protocolCalls(methodName) {
  const matches = []
  walk(mainAst, (node) => {
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'MemberExpression' &&
      node.callee.object?.name === 'protocol' &&
      node.callee.property?.name === methodName
    ) {
      matches.push(node)
    }
  })
  return matches
}

test('registers the fixed non-executable scheme before Electron ready', () => {
  const imports = mainAst.body.filter(
    (node) =>
      node.type === 'ImportDeclaration' &&
      node.source.value === './paperclip/PaperclipAssetProtocol.js'
  )
  assert.equal(imports.length, 1)
  assert.deepEqual(
    imports[0].specifiers.map((specifier) => specifier.imported?.name),
    ['PAPERCLIP_ASSET_SCHEME', 'PaperclipAssetProtocol']
  )

  const registrations = protocolCalls('registerSchemesAsPrivileged')
  assert.equal(registrations.length, 1)
  const ready = appReadyHandler()
  assert.ok(registrations[0].start < ready.call.start)
  const source = mainSource.slice(registrations[0].start, registrations[0].end)
  assert.match(source, /scheme\s*:\s*PAPERCLIP_ASSET_SCHEME/)
  assert.match(source, /secure\s*:\s*true/)
  assert.match(source, /standard\s*:\s*true/)
  assert.match(source, /supportFetchAPI\s*:\s*true/)
  assert.doesNotMatch(source, /bypassCSP\s*:\s*true|codeCache\s*:\s*true/)
})

test('attaches one handler after ready from the verified runtime descriptor', () => {
  const source = functionSource('attachPaperclipAssetProtocol')
  assert.match(source, /const resolved\s*=\s*resolvePaperclipWorldArtifact\(\)/)
  assert.match(source, /if \(resolved === null\) return null/)
  assert.equal((source.match(/new\s+PaperclipAssetProtocol\s*\(/g) ?? []).length, 1)
  assert.match(source, /manifest\s*:\s*resolved\.embedManifest/)
  assert.match(source, /runtimeRoot\s*:\s*resolved\.runtimeRoot/)
  assert.match(source, /protocol\.handle\s*\(\s*PAPERCLIP_ASSET_SCHEME/)
  assert.match(source, /assetProtocol\.handle\s*\(\s*request\s*\)/)
  assert.doesNotMatch(source, /readFile|readdir|glob|fetch|https?:|process\.env|app\.getPath/)

  const ready = appReadyHandler()
  const readySource = mainSource.slice(ready.handler.start, ready.handler.end)
  assert.equal(readySource.match(/attachPaperclipAssetProtocol\s*\(\s*\)/g)?.length, 1)
  assert.equal(readySource.match(/await\s+attachPaperclipUiProtocol\s*\(\s*\)/g)?.length, 1)
  // Professional UI and immutable assets have different handlers and privileges.
  const registrations = protocolCalls('registerSchemesAsPrivileged')
  const schemes = registrations[0].arguments[0].elements
  const schemeName = (entry) => entry.properties.find((p) => p.key?.name === 'scheme')?.value
  assert.deepEqual(
    schemes.map(schemeName).map((node) => node.name ?? node.value).sort(),
    ['PAPERCLIP_ASSET_SCHEME', 'PAPERCLIP_UI_SCHEME', 'app']
  )
  const asset = schemes.find((entry) => schemeName(entry).name === 'PAPERCLIP_ASSET_SCHEME')
  const assetSource = mainSource.slice(asset.start, asset.end)
  assert.match(assetSource, /scheme\s*:\s*PAPERCLIP_ASSET_SCHEME/)
  assert.match(assetSource, /secure\s*:\s*true/)
  assert.match(assetSource, /standard\s*:\s*true/)
  assert.match(assetSource, /supportFetchAPI\s*:\s*true/)
  assert.doesNotMatch(assetSource, /allowServiceWorkers\s*:\s*true|stream\s*:\s*true/)
  for (const method of ['handle', 'unhandle']) {
    assert.deepEqual(
      protocolCalls(method).map((call) => call.arguments[0]?.name).sort(),
      ['PAPERCLIP_ASSET_SCHEME', 'PAPERCLIP_UI_SCHEME'],
      'exactly one ' + method + ' per owned scheme, with no fallback'
    )
  }
  assert.match(
    functionSource('attachPaperclipUiProtocol'),
    /protocol\.handle\(\s*PAPERCLIP_UI_SCHEME,\s*\(request\)\s*=>\s*uiProtocol\.handle\(request\)\s*\)/
  )
  assert.equal(protocolCalls('registerFileProtocol').length, 0)
  assert.equal(protocolCalls('registerBufferProtocol').length, 0)
  assert.equal(protocolCalls('registerStreamProtocol').length, 0)
})

test('installs verified scoped CSS in Main before lifecycle mount without renderer URLs', () => {
  const imports = mainAst.body.filter(
    (node) =>
      node.type === 'ImportDeclaration' &&
      node.source.value === './paperclip/PaperclipEmbeddedStylesheet.js'
  )
  assert.equal(imports.length, 1)
  assert.deepEqual(
    imports[0].specifiers.map((specifier) => specifier.imported?.name),
    ['PaperclipEmbeddedStylesheet']
  )

  const attach = functionSource('attachPaperclipWorldRuntime')
  assert.match(attach, /new\s+PaperclipEmbeddedStylesheet\s*\(/)
  assert.match(attach, /assetProtocol\s*:\s*paperclipAssetProtocol/)
  assert.match(attach, /webContents\s*:\s*win\.webContents/)
  assert.match(attach, /ensureStylesheet\s*:\s*\(\)\s*=>\s*stylesheetOwner\.ensureReady\s*\(\s*\)/)
  assert.match(attach, /stylesheetOwner\.invalidate\s*\(\s*['"]reload['"]\s*\)/)
  assert.match(attach, /stylesheetOwner\.dispose\s*\(\s*['"]web-contents-destroyed['"]\s*\)/)
  assert.match(attach, /stylesheetOwner\.dispose\s*\(\s*['"]window-closed['"]\s*\)/)

  const shell = functionSource('registerPaperclipLifecycleShell')
  const mountHandler =
    shell.match(
      /ipcMain\.handle\s*\(\s*['"]githave-paperclip-shell:mount['"][\s\S]*?\n\s*\}\s*\)/
    )?.[0] ?? ''
  assert.notEqual(mountHandler, '')
  assert.match(mountHandler, /await\s+ensureStylesheet\s*\(\s*\)/)
  assert.match(mountHandler, /controller\.mount\s*\(\s*input\s*\)/)
  assert.doesNotMatch(mountHandler, /(?:https?:|file:|blob:|asset:|path|url|ipcRenderer)/i)
})

test('tears down the application-owned resolver without path or network fallback', () => {
  assert.equal((mainSource.match(/\blet\s+paperclipAssetProtocol\s*=\s*null\b/g) ?? []).length, 1)
  const detachSource = functionSource('detachPaperclipAssetProtocol')
  assert.match(detachSource, /protocol\.unhandle\s*\(\s*PAPERCLIP_ASSET_SCHEME\s*\)/)
  assert.match(detachSource, /paperclipAssetProtocol\.dispose\s*\(\s*reason\s*\)/)
  assert.match(detachSource, /paperclipAssetProtocol\s*=\s*null/)

  const cleanupSource = functionSource('cleanupBeforeExit')
  assert.match(cleanupSource, /detachPaperclipAssetProtocol\s*\(\s*['"]app-exit['"]\s*\)/)
  assert.doesNotMatch(
    mainSource,
    /githave-paperclip-asset[^\n]*(?:https?:|file:|blob:)|PAPERCLIP_ASSET_SCHEME[^\n]*(?:ipcMain|shell\.open|net\.fetch)/i
  )
})
