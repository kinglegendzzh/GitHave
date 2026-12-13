import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const worldBridgePath = path.join(repositoryRoot, 'src/preload/paperclipWorld.js')
const schemaPath = path.join(repositoryRoot, 'src/main/paperclip/hostResourceSchemas.js')
const preloadSource = fs.readFileSync(preloadPath, 'utf8')
const worldBridgeSource = fs.readFileSync(worldBridgePath, 'utf8')

assert.match(
  preloadSource,
  /contextBridge\.exposeInMainWorld\s*\(\s*['"]githavePaperclipResources['"]\s*,/,
  'P6-04C RED: src/preload/index.js must implement the adjacent resource preload surface'
)

const preloadAst = acorn.parse(preloadSource, { ecmaVersion: 'latest', sourceType: 'script' })
const {
  HOST_RESOURCE_METHODS,
  HOST_RESOURCE_SCHEMAS,
  decodeHostResourceValue
} = require(schemaPath)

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
  walk(preloadAst, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) match = node
  })
  assert.ok(match, `missing function ${name}`)
  return preloadSource.slice(match.start, match.end)
}

function variableObjectKeys(name) {
  const declaration = preloadAst.body
    .flatMap((node) => node.type === 'VariableDeclaration' ? node.declarations : [])
    .find((node) => node.id?.name === name)
  assert.ok(declaration, `missing ${name}`)
  const call = declaration.init
  assert.equal(call?.type, 'CallExpression')
  assert.equal(call.callee?.object?.name, 'Object')
  assert.equal(call.callee?.property?.name, 'freeze')
  const object = call.arguments[0]
  assert.equal(object?.type, 'ObjectExpression')
  return object.properties.map((property) => property.key.name ?? property.key.value)
}

test('exposes exactly one independent seven-key resource global in Main World only', () => {
  assert.equal(
    (preloadSource.match(/exposeInMainWorld\s*\(\s*['"]githavePaperclipResources['"]/g) ?? [])
      .length,
    1
  )
  assert.deepEqual(variableObjectKeys('paperclipResourcesApi'), Object.keys(HOST_RESOURCE_METHODS))
  assert.doesNotMatch(
    worldBridgeSource,
    /githavePaperclipResources|githave-paperclip-resource:/
  )
  assert.doesNotMatch(
    preloadSource,
    /exposeInIsolatedWorld\s*\([^)]*githavePaperclipResources/s
  )
  const legacyStart = preloadSource.indexOf('const api =')
  const legacyEnd = preloadSource.indexOf("contextBridge.exposeInMainWorld('electron', api)")
  assert.ok(legacyStart >= 0 && legacyEnd > legacyStart)
  assert.doesNotMatch(
    preloadSource.slice(legacyStart, legacyEnd),
    /githavePaperclipResources|githave-paperclip-resource:/
  )
})

test('uses the shared resource registry and decoder without local shadow schemas', () => {
  assert.match(
    preloadSource,
    /require\s*\(\s*['"]\.\.\/main\/paperclip\/hostResourceSchemas\.js['"]\s*\)/
  )
  const method = functionSource('paperclipResourceMethod')
  assert.match(method, /HOST_RESOURCE_METHODS/)
  assert.match(method, /Object\.prototype\.hasOwnProperty\.call/)

  const invoke = functionSource('invokePaperclipResource')
  assert.match(invoke, /decodeHostResourceValue\s*\(\s*method\.requestSchemaId/)
  assert.match(invoke, /ipcRenderer\.invoke\s*\(\s*method\.channel\s*,\s*request\s*\)/)
  assert.match(invoke, /decodeHostResourceValue\s*\(\s*method\.resultSchemaId/)
  assert.doesNotMatch(invoke, /channel\s*[:=]|method\s*[:=]|invoke\s*\(\s*input\./)

  for (const entry of Object.values(HOST_RESOURCE_METHODS)) {
    assert.equal(
      (preloadSource.match(new RegExp(entry.channel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? [])
        .length,
      0,
      `${entry.channel} must come only from the shared registry`
    )
  }
  assert.doesNotMatch(preloadSource, /const\s+paperclipResourceSchemas\s*=|additionalProperties\s*:/)
})

test('keeps terminal event sequence and session validation inside trusted preload', () => {
  const subscribe = functionSource('onPaperclipTerminalEvent')
  assert.match(subscribe, /decodeHostResourceValue\s*\(\s*method\.requestSchemaId/)
  assert.match(subscribe, /decodeHostResourceValue\s*\(\s*method\.eventSchemaId/)
  assert.match(subscribe, /event\.resourceSessionId\s*!==\s*request\.resourceSessionId/)
  assert.match(subscribe, /event\.eventSequence\s*!==\s*expectedSequence/)
  assert.match(subscribe, /expectedSequence\s*\+=\s*1/)
  assert.match(subscribe, /ipcRenderer\.on\s*\(\s*method\.channel/)
  assert.match(subscribe, /ipcRenderer\.removeListener\s*\(\s*method\.channel/)
  assert.match(subscribe, /return\s+Object\.freeze\s*\(\s*dispose\s*\)/)
  assert.doesNotMatch(subscribe, /009|PortPacket|sequenceAllocator|MessagePort|path|cwd|shell|command/i)
})

test('shared decoders expose only opaque file metadata and sanitized review data', () => {
  const filePage = decodeHostResourceValue(
    HOST_RESOURCE_METHODS.listFiles.resultSchemaId,
    {
      entries: [{
        fileEntryId: 'entry-1',
        displayName: 'index.js',
        displayRelativeName: 'src/index.js',
        kind: 'file',
        mimeType: 'text/javascript',
        size: 12
      }],
      nextCursor: null
    },
    HOST_RESOURCE_METHODS.listFiles.maxResultBytes
  )
  assert.deepEqual(Object.keys(filePage.entries[0]), [
    'fileEntryId',
    'displayName',
    'displayRelativeName',
    'kind',
    'mimeType',
    'size'
  ])
  for (const forbidden of ['path', 'cwd', 'shell', 'executable', 'env', 'command', 'url', 'stack']) {
    const schemaBytes = JSON.stringify(HOST_RESOURCE_SCHEMAS).toLowerCase()
    assert.equal(schemaBytes.includes(`"${forbidden}"`), false)
  }
})
