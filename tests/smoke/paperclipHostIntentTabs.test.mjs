import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const { parse: parseSfc } = require('@vue/compiler-sfc')
const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const layoutPath = path.join(repositoryRoot, 'src/renderer/src/components/MainLayout.vue')
const source = fs.readFileSync(layoutPath, 'utf8')
const parsed = parseSfc(source, { filename: layoutPath })

assert.deepEqual(parsed.errors, [])
const template = parsed.descriptor.template?.content ?? ''
const script = parsed.descriptor.script?.content ?? ''
assert.match(
  script,
  /handlePaperclipHostIntent/,
  'P6-04K RED: MainLayout.vue must implement the adjacent typed Host intent tab adapter'
)

const ast = acorn.parse(script, { ecmaVersion: 'latest', sourceType: 'module' })
const exportDefault = ast.body.find((node) => node.type === 'ExportDefaultDeclaration')
assert.equal(exportDefault?.declaration?.type, 'ObjectExpression')

function property(object, name) {
  return object.properties.find((entry) => {
    const key = entry.key?.name ?? entry.key?.value
    return entry.type === 'Property' && key === name
  })
}

const methods = property(exportDefault.declaration, 'methods')?.value
assert.equal(methods?.type, 'ObjectExpression')

function methodSource(name) {
  const entry = property(methods, name)
  assert.ok(entry, `missing MainLayout method ${name}`)
  return script.slice(entry.start, entry.end)
}

function topLevelDeclarationSource(name) {
  const declaration = ast.body
    .filter((node) => node.type === 'VariableDeclaration')
    .flatMap((node) => node.declarations)
    .find((node) => node.id?.name === name)
  assert.ok(declaration, `missing top-level declaration ${name}`)
  return script.slice(declaration.start, declaration.end)
}

test('maps only the three fixed resource intents to real managed components', () => {
  const mapping = topLevelDeclarationSource('PAPERCLIP_RESOURCE_INTENTS')
  for (const [intent, kind, component] of [
    ['terminal.pending', 'terminal', 'VirtualTerminal'],
    ['file.readonly', 'file', 'FileBrowser'],
    ['review.open', 'review', 'PaperclipReview']
  ]) {
    assert.match(mapping, new RegExp(`${intent.replace('.', '\\.')}.+${kind}.+${component}`, 's'))
  }
  assert.doesNotMatch(mapping, /generic|fallback|routeId|component\s*:\s*intent/i)
  assert.match(script, /defineAsyncComponent\s*\(\s*\(\)\s*=>\s*import\(['"]\.\/VirtualTerminal\.vue['"]\)\s*\)/)
  assert.match(script, /defineAsyncComponent\s*\(\s*\(\)\s*=>\s*import\(['"]\.\.\/views3\/FileBrowser\.vue['"]\)\s*\)/)
  assert.match(script, /defineAsyncComponent\s*\(\s*\(\)\s*=>\s*import\(['"]\.\.\/views3\/PaperclipReview\.vue['"]\)\s*\)/)
})

test('accepts only exact typed intent fields and stable ID-owned tabs', () => {
  const validate = methodSource('isClosedPaperclipHostIntent')
  const handle = methodSource('handlePaperclipHostIntent')
  const open = methodSource('openPaperclipResourceTab')
  assert.match(validate, /Reflect\.ownKeys\s*\(\s*intent\s*\)/)
  assert.match(validate, /PAPERCLIP_HOST_INTENT_KEYS/)
  assert.match(validate, /PAPERCLIP_HOST_INTENTS\.has\s*\(\s*intent\.intent\s*\)/)
  assert.match(handle, /isClosedPaperclipHostIntent\s*\(\s*intent\s*\)/)
  assert.match(handle, /PAPERCLIP_RESOURCE_INTENTS\[intent\.intent\]/)
  assert.match(open, /launchGrantId/)
  assert.match(open, /paperclip-resource-/)
  assert.match(open, /waiting-for-user/)
  assert.match(open, /activationControlId/)
  assert.doesNotMatch(
    [validate, handle, open].join('\n'),
    /challengeId|clickNonce|before-input-event|userActivation|routeId|\b(?:path|cwd|command|url|token)\b/i
  )
})

test('uses one exact-control click for Terminal and direct redemption for File and Review', () => {
  assert.match(template, /@host-intent=["']handlePaperclipHostIntent["']/)
  assert.match(template, /:id=["']activePaperclipActivationControlId["']/)
  assert.match(template, /@click=["']redeemActivePaperclipTerminal["']/)
  assert.doesNotMatch(template, /@(?:key|keydown|keyup|pointerdown|pointerup)/)

  const handle = methodSource('handlePaperclipHostIntent')
  const terminal = methodSource('redeemActivePaperclipTerminal')
  const redeem = methodSource('redeemPaperclipGrant')
  assert.match(handle, /resource\.kind\s*===\s*['"]terminal['"]/)
  assert.match(handle, /void\s+this\.redeemPaperclipGrant\s*\(\s*tab\s*\)/)
  assert.match(terminal, /this\.redeemPaperclipGrant\s*\(\s*tab\s*\)/)
  assert.match(
    redeem,
    /githavePaperclipShell\.redeemLaunchGrant\s*\(\s*\{\s*launchGrantId\s*:\s*tab\.paperclipGrant\.launchGrantId\s*,\s*expectedIntent\s*:\s*tab\.paperclipGrant\.intent\s*\}\s*\)/s
  )
  assert.doesNotMatch(
    [terminal, redeem].join('\n'),
    /event\.(?:isTrusted|button|detail|key)|challengeId|clickNonce|nonce\s*:|userActivation|keydown|keyup/i
  )
})

test('passes only the opaque session prop and closes it with the owning tab', () => {
  assert.match(template, /:is=["']activePaperclipResourceComponent["']/)
  assert.match(template, /:resource-session-id=["']activePaperclipResourceSessionId["']/)
  const redeem = methodSource('redeemPaperclipGrant')
  const close = methodSource('closePaperclipResourceSession')
  const closeTab = methodSource('closeTab')
  assert.match(redeem, /Reflect\.ownKeys\s*\(\s*result\s*\)/)
  assert.match(redeem, /result\.resourceKind\s*!==\s*tab\.paperclipResourceKind/)
  assert.match(redeem, /resourceSessionId\s*:\s*result\.resourceSessionId/)
  assert.match(
    close,
    /githavePaperclipResources\.closeSession\s*\(\s*\{\s*resourceSessionId\s*\}\s*\)/
  )
  assert.match(closeTab, /closePaperclipResourceSession\s*\(\s*tabToClose\s*\)/)
  assert.ok(
    closeTab.indexOf('closePaperclipResourceSession(tabToClose)') < closeTab.indexOf('openTabs.splice'),
    'resource session cleanup must begin before tab removal'
  )
  assert.doesNotMatch(
    [redeem, close].join('\n'),
    /challengeId|clickNonce|nonce\s*:|\b(?:path|cwd|shell|command|url|token)\b/i
  )
})
