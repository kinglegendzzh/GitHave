import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const entryPath = 'ui/src/embed.tsx'

function read(relativePath) {
  return fs.readFileSync(path.join(upstreamRoot, ...relativePath.split('/')), 'utf8')
}

function evaluateEntry(source) {
  const registrations = []
  const exports = {}
  const paperclipHost = Object.freeze({
    lifecycle: Object.freeze({
      onHostEvent(listener) {
        registrations.push(listener)
        return Object.freeze(() => undefined)
      }
    }),
    transport: Object.freeze({
      openByteStream() {},
      openTerminal() {},
      request() {},
      subscribeLive() {},
      subscribePlugin() {}
    })
  })
  const output = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    },
    fileName: entryPath
  }).outputText
  const context = vm.createContext({
    AbortController,
    React: Object.freeze({ createElement() {} }),
    console,
    exports,
    module: { exports },
    paperclipHost,
    require(specifier) {
      if (specifier === './index.css' || specifier === './embed.css') return Object.freeze({})
      throw new Error(`unexpected eager dependency: ${specifier}`)
    }
  })
  vm.runInContext(output, context, { filename: entryPath })
  return { exports: context.module.exports, registrations }
}

function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

test('registers one closed lifecycle listener when the fixed entry evaluates', async () => {
  const source = read(entryPath)
  assert.equal(
    [...source.matchAll(/paperclipHost\.lifecycle\.onHostEvent\s*\(/g)].length,
    1,
    'fixed bundle entry must register exactly one lifecycle listener'
  )
  assert.match(
    source,
    /const HOST_EVENT_KEYS = Object\.freeze\(\["action", "commandEventId", "instanceId", "payload"\]\)/
  )
  assert.match(source, /const mountedInstances = new Map<string,/)

  const evaluated = evaluateEntry(source)
  assert.equal(evaluated.registrations.length, 1)
  assert.equal(typeof evaluated.registrations[0], 'function')
  const result = await evaluated.registrations[0]({
    action: 'navigate',
    commandEventId: 'command-1',
    instanceId: 'missing-instance',
    payload: {
      location: { entityIds: {}, revision: 2, view: 'tasks' },
      revision: 2
    }
  })
  assert.deepEqual(plain(result), {
    action: 'navigate',
    revision: 2,
    status: 'error',
    code: 'UNKNOWN_INSTANCE'
  })
  assert.equal(Object.isFrozen(result), true)
  assert.deepEqual(Object.keys(result).sort(), ['action', 'code', 'revision', 'status'])
})

test('owns MemoryRouter navigation and the exact closed view mapping', () => {
  const source = read(entryPath)
  const { exports } = evaluateEntry(source)
  assert.equal(typeof exports.resolveEmbeddedLocation, 'function')
  const resolve = exports.resolveEmbeddedLocation
  const cases = [
    [{ entityIds: {}, revision: 1, view: 'tasks' }, '/dashboard'],
    [{ entityIds: { issueId: 'issue.a-b_1' }, revision: 2, view: 'tasks' }, '/issues/issue.a-b_1'],
    [{ entityIds: {}, revision: 3, view: 'agents' }, '/agents/all'],
    [{ entityIds: {}, revision: 4, view: 'skills' }, '/skills'],
    [
      { entityIds: { skillId: 'skill.a-b_1' }, revision: 5, view: 'skills' },
      '/skills/studio/skill.a-b_1'
    ],
    [{ entityIds: {}, revision: 6, view: 'approvals' }, '/approvals/pending'],
    [{ entityIds: {}, revision: 7, view: 'costs' }, '/costs'],
    [{ entityIds: {}, revision: 8, view: 'activity' }, '/activity'],
    [{ entityIds: {}, revision: 9, view: 'project' }, '/projects'],
    [
      { entityIds: { projectId: 'project.a-b_1' }, revision: 10, view: 'project' },
      '/projects/project.a-b_1'
    ],
    [{ entityIds: {}, revision: 11, view: 'settings' }, '/company/settings']
  ]
  for (const [location, expected] of cases) assert.equal(resolve(location), expected)
  for (const location of [
    { entityIds: {}, revision: 1, view: 'plugins' },
    { entityIds: { path: 'tmp' }, revision: 1, view: 'tasks' },
    { entityIds: {}, revision: 1, route: '/dashboard', view: 'tasks' },
    { entityIds: {}, query: 'x=1', revision: 1, view: 'tasks' },
    { entityIds: { issueId: '../secret' }, revision: 1, view: 'tasks' },
    { entityIds: { agentId: 'agent-1', runId: 'run-1' }, revision: 1, view: 'agents' }
  ]) {
    assert.throws(
      () => resolve(location),
      (error) => error?.code === 'INVALID_LIFECYCLE'
    )
  }

  assert.match(source, /<MemoryRouter\b/)
  assert.match(source, /\buseNavigate\s*\(/)
  assert.match(source, /\bencodeURIComponent\s*\(/)
  assert.match(source, /\.navigate\s*\(/)
  assert.match(source, /\.setTheme\s*\(/)
  assert.match(source, /\.dispose\s*\(/)
})

test('does not add a lifecycle transport or dynamic authority side channel', () => {
  const source = read(entryPath)
  assert.doesNotMatch(source, /\bfetch\s*\(|\bnew\s+(?:WebSocket|EventSource)\b/)
  assert.doesNotMatch(
    source,
    /\b(?:postMessage|dispatchEvent|CustomEvent|MessagePort|PortEnvelope|routeId)\b/
  )
  assert.doesNotMatch(source, /\boperationId\b|\bHand\b/)
  assert.doesNotMatch(source, /\b(?:installPlugin|discoverPlugin|runtimePlugin)\b/)
  assert.doesNotMatch(source, /\.lifecycle\.(?:send|ack|post|request)\s*\(/)
  assert.match(source, /assertRuntimePluginsDisabled\(input\.runtimePlugins\)/)
})
