import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const mainSource = fs.readFileSync(mainPath, 'utf8')
const preloadSource = fs.readFileSync(preloadPath, 'utf8')

assert.match(
  mainSource,
  /import\s*\{\s*HostBridge\s*,\s*HOST_BRIDGE_METHODS\s*\}\s*from\s*['"]\.\/paperclip\/HostBridge\.js['"]/,
  'P6-03 RED: src/main/index.js must implement the adjacent HostBridge production wiring'
)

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

test('routes only the three closed Host requests from the 009 runtime backend', () => {
  const attach = functionSource('attachPaperclipWorldRuntime')
  assert.match(attach, /createPaperclipHostBridgeOwner\s*\(\s*\{/)
  assert.match(attach, /hostAuthority\s*:\s*resolved\.hostAuthority/)
  assert.match(
    attach,
    /Object\.prototype\.hasOwnProperty\.call\s*\(\s*HOST_BRIDGE_METHODS\s*,\s*packet\.method\s*\)/
  )
  assert.match(
    attach,
    /hostBridgeOwner\.dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)/
  )
  assert.match(attach, /backend\.router\.dispatchRequest\s*\(\s*packet\s*,\s*context\s*\)/)
  assert.doesNotMatch(attach, /startsWith\s*\(\s*['"]host\.|host\.invoke|ipcMain\.handle\s*\([^)]*packet/)
})

test('re-queries Main-owned workspace and tab bindings before issuing a closed grant', () => {
  const owner = functionSource('createPaperclipHostBridgeOwner')
  assert.match(owner, /new\s+HostBridge\s*\(\s*\{/)
  assert.match(owner, /hostAuthority\.resolveWorkspaceBinding\s*\(/)
  assert.match(owner, /hostAuthority\.resolveTabId\s*\(/)
  assert.match(owner, /webContentsId\s*:\s*win\.webContents\.id/)
  assert.match(owner, /instanceId\s*:\s*context\.instanceId/)
  assert.match(owner, /generation\s*:\s*context\.generation/)
  assert.match(owner, /tabId/)
  assert.match(owner, /workspaceBinding/)
  assert.match(owner, /expiresAt/)
  assert.match(owner, /grants\.set\s*\(\s*launchGrantId/)
  assert.match(owner, /return\s+Object\.freeze\s*\(\s*\{\s*accepted\s*:\s*true\s*\}\s*\)/)
  assert.doesNotMatch(owner, /shell\.open|spawn\s*\(|exec\s*\(|command\s*:|cwd\s*:|url\s*:/i)
})

test('projects grants to the fixed Shell event without leaking Main authority', () => {
  const source = functionSource('createPaperclipHostEvent')
  const createEvent = vm.runInNewContext(`(${source})`)
  const intent = Object.freeze({
    schemaVersion: 1,
    intentId: 'event-1',
    intent: 'terminal.pending',
    launchGrantId: 'grant-1',
    entityIds: Object.freeze({
      companyId: 'company-1',
      projectId: 'project-1',
      issueId: 'issue-1',
      workspaceId: 'workspace-1'
    })
  })
  const event = createEvent(
    intent,
    { generation: 4, instanceId: 'instance-1' },
    {
      activationControlId: 'control-1',
      workspaceBinding: {
        workspaceRevision: 8,
        authorityPath: '/private/worktree',
        executable: '/bin/zsh'
      }
    }
  )
  assert.deepEqual(JSON.parse(JSON.stringify(event)), {
    entityIds: intent.entityIds,
    eventId: 'event-1',
    generation: 4,
    instanceId: 'instance-1',
    intent: 'terminal.pending',
    launchGrantId: 'grant-1',
    revision: 8,
    activationControlId: 'control-1'
  })
  assert.equal(Object.isFrozen(event), true)
  assert.doesNotMatch(
    JSON.stringify(event),
    /challenge|nonce|authorityPath|executable|cwd|shell|command|https?:|token|\/private\//i
  )

  const owner = functionSource('createPaperclipHostBridgeOwner')
  assert.match(
    owner,
    /win\.webContents\.send\s*\(\s*['"]githave-paperclip-shell:host-intent['"]\s*,\s*publicEvent\s*\)/
  )
})

test('keeps terminal activation private, exact-control bound, and atomically redeemable', () => {
  const owner = functionSource('createPaperclipHostBridgeOwner')
  assert.match(owner, /activationCoordinator\.issue\s*\(\s*\{/)
  assert.match(owner, /activationControlId/)
  assert.match(owner, /grantOrSessionId\s*:\s*launchGrantId/)
  assert.match(owner, /senderFrame\s*:\s*win\.webContents\.mainFrame/)
  assert.match(owner, /method\s*:\s*['"]host\.openTerminal['"]/)
  assert.match(owner, /intent\s*:\s*['"]terminal['"]/)

  const coordinator = functionSource('createPaperclipActivationCoordinator')
  assert.match(coordinator, /webContents\.send\s*\(\s*['"]githave-paperclip-activation:nonce['"]/)
  assert.match(coordinator, /ipcMain\.handle\s*\(\s*['"]githave-paperclip-activation:redeem['"]/)
  assert.match(coordinator, /challenges\.delete\s*\(\s*input\.challengeId\s*\)/)
  assert.match(coordinator, /grants\.delete\s*\(\s*record\.launchGrantId\s*\)/)
  assert.match(coordinator, /consumedClickNonces\.add\s*\(\s*input\.clickNonce\s*\)/)
  assert.doesNotMatch(mainSource, /before-input-event|recent(?:Key|Input|Click)/i)
  assert.doesNotMatch(preloadSource, /exposeInMainWorld\s*\([^)]*(?:challengeId|clickNonce)/s)
})

test('revokes Host grants on generation and owner teardown', () => {
  const attach = functionSource('attachPaperclipWorldRuntime')
  assert.match(attach, /hostBridgeOwner\.revokeAll\s*\(\s*['"]reload['"]\s*\)/)
  assert.match(attach, /hostBridgeOwner\.dispose\s*\(\s*['"]web-contents-destroyed['"]\s*\)/)
  assert.match(attach, /hostBridgeOwner\.dispose\s*\(\s*['"]window-closed['"]\s*\)/)
  assert.match(attach, /paperclipHostBridgeOwner\s*=\s*hostBridgeOwner/)
})
