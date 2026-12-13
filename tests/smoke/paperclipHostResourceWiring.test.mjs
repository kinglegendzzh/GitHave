import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const mainSource = fs.readFileSync(mainPath, 'utf8')
const preloadSource = fs.readFileSync(preloadPath, 'utf8')

assert.match(
  mainSource,
  /import\s*\{\s*HostResourceBroker\s*\}\s*from\s*['"]\.\/paperclip\/HostResourceBroker\.js['"]/,
  'P6-04G RED: src/main/index.js must implement the adjacent Host resource wiring'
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

const resourceChannels = Object.freeze({
  onTerminalEvent: 'githave-paperclip-resource:terminal-event',
  writeTerminal: 'githave-paperclip-resource:terminal-write',
  resizeTerminal: 'githave-paperclip-resource:terminal-resize',
  listFiles: 'githave-paperclip-resource:file-list',
  readFileChunk: 'githave-paperclip-resource:file-read-chunk',
  getReviewDocument: 'githave-paperclip-resource:review-document',
  closeSession: 'githave-paperclip-resource:session-close'
})

test('wires all seven literal resource channels to one broker without a generic handler', () => {
  const register = functionSource('registerPaperclipHostResources')
  for (const [method, channel] of Object.entries(resourceChannels)) {
    assert.equal((register.match(new RegExp(`['"]${channel}['"]`, 'g')) ?? []).length, 2)
    assert.match(register, new RegExp(`broker\\.${method}\\s*\\(`))
  }
  assert.match(register, /ipcMain\.handle\s*\(/)
  assert.match(register, /ipcMain\.removeHandler\s*\(/)
  assert.match(register, /win\.webContents\.send\s*\(\s*['"]githave-paperclip-resource:terminal-event['"]/)
  assert.doesNotMatch(register, /startsWith|RegExp|pattern|wildcard|generic|ipcMain\.on\s*\(/i)
})

test('validates sender and Main-owned owner binding before broker business logic', () => {
  const register = functionSource('registerPaperclipHostResources')
  assert.match(register, /event\.sender\s*!==\s*win\.webContents/)
  assert.match(register, /event\.senderFrame\s*!==\s*win\.webContents\.mainFrame/)
  const senderIndex = register.indexOf('event.sender !== win.webContents')
  const ownerIndex = register.indexOf('hostAuthority.resolveResourceOwner', senderIndex)
  const brokerIndex = register.indexOf('broker[method]', ownerIndex)
  assert.ok(senderIndex >= 0 && ownerIndex > senderIndex && brokerIndex > ownerIndex)
  assert.match(register, /resourceSessionId\s*:\s*input\.resourceSessionId/)
  assert.doesNotMatch(register, /input\.(?:tabId|instanceId|generation|webContentsId|frameRoutingId)/)
})

test('chains fixed private activation consumption before public grant redemption', () => {
  const coordinator = functionSource('createPaperclipActivationCoordinator')
  assert.match(coordinator, /setRedemptionObserver/)
  assert.match(coordinator, /challenges\.delete\s*\(\s*input\.challengeId\s*\)/)
  assert.match(coordinator, /grants\.delete\s*\(\s*record\.launchGrantId\s*\)/)
  assert.match(coordinator, /consumedClickNonces\.add\s*\(\s*input\.clickNonce\s*\)/)
  assert.match(coordinator, /redemptionObserver\s*\(\s*record\s*,\s*input\s*,\s*event\s*\)/)

  const register = functionSource('registerPaperclipHostResources')
  assert.match(
    register,
    /ipcMain\.handle\s*\(\s*['"]githave-paperclip-shell:launch-grant-redeem['"]/
  )
  assert.match(register, /broker\.redeemGrant\s*\(\s*input\s*,\s*owner\s*\)/)
  assert.doesNotMatch(register, /challengeId|clickNonce|activationControlId/)

  const attach = functionSource('attachPaperclipWorldRuntime')
  assert.match(attach, /paperclipActivationCoordinator\.setRedemptionObserver\s*\(/)
  assert.match(attach, /resourceBroker\.consumeTerminalActivation\s*\(/)
  assert.match(attach, /challengeId\s*:\s*record\.activationControlId/)
  assert.match(attach, /sessionId\s*:\s*record\.grantOrSessionId/)
})

test('makes the broker the grant/session owner and tears it down on lifecycle loss', () => {
  const owner = functionSource('createPaperclipHostBridgeOwner')
  assert.match(owner, /resourceBroker\.issueGrant\s*\(\s*\{/)
  assert.match(owner, /activationCoordinator\.issue\s*\(\s*\{/)
  assert.doesNotMatch(owner, /const\s+grants\s*=\s*new\s+Map/)

  const attach = functionSource('attachPaperclipWorldRuntime')
  assert.match(attach, /new\s+HostResourceBroker\s*\(\s*\{/)
  assert.match(attach, /registerPaperclipHostResources\s*\(\s*\{/)
  assert.match(attach, /resourceBroker\.destroyOwner\s*\(/)
  assert.match(attach, /resourceCleanup\s*\(\s*\)/)
  assert.match(attach, /resourceBroker\.dispose\s*\(\s*\)/)
})

test('keeps private values out of public preload/Vue inputs and uses no input ledger', () => {
  const publicApiStart = preloadSource.indexOf('const paperclipResourcesApi')
  const publicApiEnd = preloadSource.indexOf(
    "contextBridge.exposeInMainWorld('githavePaperclipResources'"
  )
  assert.ok(publicApiStart >= 0 && publicApiEnd > publicApiStart)
  assert.doesNotMatch(
    preloadSource.slice(publicApiStart, publicApiEnd),
    /challengeId|clickNonce|nonce|before-input-event|userActivation/
  )
  assert.doesNotMatch(
    mainSource,
    /before-input-event|recent(?:Key|Input|Click)|keyboardLedger|pointerLedger/i
  )
})
