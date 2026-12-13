import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const source = fs.readFileSync(mainPath, 'utf8')
const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' })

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
  walk(ast, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) match = node
  })
  assert.ok(match, `P6-10A RED: missing ${name}`)
  return source.slice(match.start, match.end)
}

test('constructs all Host providers from Main-owned adapters and snapshot contracts', () => {
  for (const moduleName of [
    'WorkspaceWriteRegistry.js',
    'SnapshotBackendRegistry.js',
    'PlatformSnapshotBackends.js',
    'WorkspaceSnapshotLease.js',
    'ReviewBundleBuilder.js'
  ]) {
    assert.equal(source.includes(moduleName), true, `missing ${moduleName} import`)
  }
  const factory = functionSource('createPaperclipHostResourceProviders')
  assert.match(factory, /new\s+WorkspaceWriteRegistry\s*\(/)
  assert.match(factory, /new\s+SnapshotBackendRegistry\s*\(/)
  assert.match(factory, /createPlatformSnapshotBackends\s*\(/)
  assert.match(factory, /new\s+WorkspaceSnapshotLease\s*\(/)
  assert.match(factory, /new\s+ReviewBundleBuilder\s*\(/)
  assert.match(factory, /terminalAdapter/)
  assert.match(factory, /opaqueFileResolver/)
  assert.match(factory, /reviewResolver/)
})

test('injects closed wrappers into the one Broker instead of pass-through providers', () => {
  const attach = functionSource('attachPaperclipWorldRuntime')
  assert.match(attach, /createPaperclipHostResourceProviders\s*\(\s*resolved\s*\)/)
  assert.match(attach, /terminalProvider\s*:\s*resourceProviders\.terminalProvider/)
  assert.match(attach, /fileProvider\s*:\s*resourceProviders\.fileProvider/)
  assert.match(attach, /reviewProvider\s*:\s*resourceProviders\.reviewProvider/)
  assert.doesNotMatch(attach, /resolved\.hostResources\.(?:terminalProvider|fileProvider|reviewProvider)/)

  const factory = functionSource('createPaperclipHostResourceProviders')
  assert.doesNotMatch(factory, /renderer|requestPayload|resourceSessionId|ipcMain|webContents/)
  assert.doesNotMatch(factory, /binding\.(?:path|cwd|root|shell|command|executable|url|token)/i)
  assert.match(factory, /reviewBundleBuilder\.build\s*\(/)
  assert.doesNotMatch(factory, /verificationStatus\s*=|binding\s*=/)
})

test('tears providers down on navigation, tab or window loss, and manager stop', () => {
  const attach = functionSource('attachPaperclipWorldRuntime')
  assert.match(attach, /resourceProviders\.dispose\s*\(/)
  assert.match(attach, /did-start-navigation/)
  assert.match(attach, /webContents\.once\s*\(\s*['"]destroyed['"]/)
  assert.match(attach, /win\.once\s*\(\s*['"]closed['"]/)
  const stop = functionSource('stopPaperclipManagerForExit')
  assert.match(stop, /paperclipHostResourceProviders\.dispose\s*\(/)
  assert.match(stop, /paperclipHostResourceProviders\s*=\s*null/)
})
