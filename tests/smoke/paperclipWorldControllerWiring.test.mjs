import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const manifestPath = path.join(repositoryRoot, 'config/paperclip-world-capabilities.json')
const mainSource = fs.readFileSync(mainPath, 'utf8')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const activeSourceLockPath = 'vendor/paperclip/source-locks/epoch-30.json'
const predecessorPath = 'vendor/paperclip/source-locks/epoch-29.json'
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, activeSourceLockPath), 'utf8')
)
const toolchains = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/agent-toolchains.lock.json'), 'utf8')
)
const runtimeRoot = path.join(
  repositoryRoot,
  `.paperclip-dist/darwin-${process.arch}/runtime`
)
const runtimeManifestBytes = fs.readFileSync(path.join(runtimeRoot, 'runtime-manifest.json'))
const runtimeManifest = JSON.parse(runtimeManifestBytes)
const runtimeIife = runtimeManifest.files.find((entry) => entry.kind === 'ui-iife')
const runtimeIifeBytes = fs.readFileSync(path.join(runtimeRoot, runtimeIife.path))
const mainAst = acorn.parse(mainSource, { ecmaVersion: 'latest', sourceType: 'module' })

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stableValue(value[key])])
  )
}

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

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

function importedNames(source) {
  const declaration = mainAst.body.find(
    (node) => node.type === 'ImportDeclaration' && node.source.value === source
  )
  assert.ok(declaration, `missing import ${source}`)
  return declaration.specifiers.map((specifier) => specifier.imported?.name)
}

test('wires one closed lifecycle owner to the existing runtime and controller', () => {
  assert.deepEqual(
    importedNames('./paperclip/PaperclipLifecyclePortAdapter.js'),
    ['PaperclipLifecyclePortAdapter']
  )
  assert.deepEqual(
    importedNames('./paperclip/PaperclipWorldController.js'),
    ['PaperclipWorldController']
  )
  assert.equal((mainSource.match(/new\s+PaperclipLifecyclePortAdapter\s*\(/g) ?? []).length, 1)
  assert.equal((mainSource.match(/new\s+PaperclipWorldController\s*\(/g) ?? []).length, 1)

  const ownerSource = functionSource('createPaperclipLifecycleOwner')
  assert.match(ownerSource, /runtime\s*:\s*runtime/)
  assert.match(ownerSource, /worldSession\s*:\s*adapter\.driver\s*\(\s*\)/)
  assert.match(ownerSource, /manager\s*:\s*manager/)
  assert.match(ownerSource, /runtimeManifest\s*:\s*runtimeManifest/)
  assert.match(ownerSource, /createCommandId\s*:\s*\(\)\s*=>\s*crypto\.randomUUID\s*\(\s*\)/)
  assert.doesNotMatch(ownerSource, /MessageChannel|MessagePort|sequence|routeId|executeJavaScript/)
})

test('routes exact lifecycle Shell channels from the owning Main frame only', () => {
  const shellSource = functionSource('registerPaperclipLifecycleShell')
  for (const [channel, method] of [
    ['githave-paperclip-shell:mount', 'mount'],
    ['githave-paperclip-shell:navigate', 'navigate'],
    ['githave-paperclip-shell:set-theme', 'setTheme'],
    ['githave-paperclip-shell:dispose', 'dispose']
  ]) {
    assert.equal((shellSource.match(new RegExp(`['"]${channel}['"]`, 'g')) ?? []).length, 2)
    assert.match(shellSource, new RegExp(`controller\\.${method}\\s*\\(\\s*input\\s*\\)`))
  }
  assert.match(shellSource, /event\.sender\s*!==\s*win\.webContents/)
  assert.match(shellSource, /event\.senderFrame\s*!==\s*win\.webContents\.mainFrame/)
  assert.match(shellSource, /ipcMain\.handle\s*\(/)
  assert.match(shellSource, /ipcMain\.removeHandler\s*\(/)
  assert.doesNotMatch(shellSource, /shell\.open|execute|command|cwd|path|url|token|channel\s*\]/i)
})

test('dispatches only closed lifecycle receipts to the adapter and preserves the backend router', () => {
  const attachSource = functionSource('attachPaperclipWorldRuntime')
  assert.match(
    attachSource,
    /packet\.kind\s*===\s*['"]event['"][\s\S]*packet\.eventType\s*===\s*['"]lifecycle\.receipt\.v1['"]/s
  )
  assert.match(attachSource, /adapter\.dispatchReceipt\s*\(\s*\{[\s\S]*eventType\s*:\s*packet\.eventType[\s\S]*generation\s*:\s*packet\.generation[\s\S]*instanceId\s*:\s*packet\.instanceId[\s\S]*payload\s*:\s*packet\.payload[\s\S]*\}\s*\)/s)
  assert.match(attachSource, /backend\.router\.dispatchPacket\s*\(\s*packet\s*,\s*context\s*\)/)
  assert.match(
    attachSource,
    /dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)[\s\S]*HOST_BRIDGE_METHODS[\s\S]*hostBridgeOwner\.dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)[\s\S]*backend\.router\.dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)/
  )
  assert.equal((attachSource.match(/new\s+MessageChannelMain\s*\(/g) ?? []).length, 1)
  assert.doesNotMatch(attachSource, /PortEnvelope|routeId|sequenceAllocator|executeJavaScript/)
})

test('binds the locked IIFE identity and resets lifecycle state on reload and disposal', () => {
  const imports = mainAst.body.filter((node) =>
    node.type === 'ImportDeclaration' &&
    node.specifiers.some((specifier) => specifier.local.name === 'paperclipSourceLock')
  )
  assert.deepEqual(imports.map((entry) => entry.source.value), ['../../' + activeSourceLockPath])
  const platforms = toolchains.tools.paperclip.platforms
  assert.deepEqual(Object.keys(platforms).sort(), ['darwin-arm64', 'darwin-x64', 'win32-arm64', 'win32-x64'])
  for (const { authority } of Object.values(platforms)) {
    assert.equal(authority.sourceLockPath, activeSourceLockPath)
  }
  assert.equal(sourceLock.lockEpoch, 30)
  assert.equal(sourceLock.state, 'complete')
  assert.deepEqual(sourceLock.predecessor, {
    path: predecessorPath,
    sha256: digest(fs.readFileSync(path.join(repositoryRoot, predecessorPath)))
  })
  assert.equal(
    manifest.bundle.sourceLockDigest,
    digest(Buffer.from(JSON.stringify(stableValue(sourceLock))))
  )
  assert.equal(manifest.bundle.runtimeManifestDigest, digest(runtimeManifestBytes))
  assert.equal(runtimeManifest.sourceLockDigest, manifest.bundle.sourceLockDigest)
  assert.equal(runtimeManifest.files.filter((entry) => entry.kind === 'ui-iife').length, 1)
  assert.equal(runtimeManifest.uiIife, runtimeIife.path)
  assert.equal(runtimeIife.sha256, digest(runtimeIifeBytes))
  assert.equal(runtimeIife.size, runtimeIifeBytes.byteLength)
  assert.equal(manifest.bundle.sha256, digest(runtimeIifeBytes))
  assert.equal(manifest.bundle.size, runtimeIifeBytes.byteLength)

  const attachSource = functionSource('attachPaperclipWorldRuntime')
  assert.match(attachSource, /resolved\.artifact\.sha256\s*!==\s*resolved\.worldManifest\.bundle\.sha256/)
  assert.match(attachSource, /sourceLockDigest\s*:\s*resolved\.worldManifest\.bundle\.sourceLockDigest/)
  assert.match(attachSource, /runtimeManifestDigest\s*:\s*resolved\.worldManifest\.bundle\.runtimeManifestDigest/)
  assert.match(attachSource, /sha256\s*:\s*resolved\.worldManifest\.bundle\.sha256/)
  assert.match(attachSource, /size\s*:\s*resolved\.worldManifest\.bundle\.size/)
  assert.match(attachSource, /webContents\.on\s*\(\s*['"]did-start-navigation['"]/)
  assert.match(attachSource, /isMainFrame\s*!==\s*true/)
  assert.match(attachSource, /isSameDocument\s*===\s*true/)
  assert.match(attachSource, /replaceLifecycleOwner\s*\(\s*['"]reload['"]\s*\)/)
  assert.match(attachSource, /disposeLifecycleOwner\s*\(\s*['"]web-contents-destroyed['"]\s*\)/)
  assert.match(attachSource, /disposeLifecycleOwner\s*\(\s*['"]window-closed['"]\s*\)/)
  assert.match(attachSource, /paperclipWorldRuntime\.attach\s*\(\s*\)/)
})

test('keeps a stable WebContents reference for destroyed-event cleanup', () => {
  const attachSource = functionSource('attachPaperclipWorldRuntime')
  assert.match(attachSource, /const\s+webContents\s*=\s*win\.webContents/)
  assert.match(attachSource, /webContents\.once\s*\(\s*['"]destroyed['"]/)
  assert.match(
    attachSource,
    /webContents\.removeListener\s*\(\s*['"]did-start-navigation['"]\s*,\s*onReload\s*\)/
  )
  const destroyedCallback = attachSource.match(
    /webContents\.once\s*\(\s*['"]destroyed['"]\s*,\s*\(\s*\)\s*=>\s*\{([\s\S]*?)\n\s*\}\s*\)/
  )?.[1] ?? ''
  assert.notEqual(destroyedCallback, '')
  assert.doesNotMatch(destroyedCallback, /win\.webContents/)
})
