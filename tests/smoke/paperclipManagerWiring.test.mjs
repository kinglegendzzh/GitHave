import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const managerPath = path.join(repositoryRoot, 'src/main/paperclip/PaperclipManager.js')
const mainSource = fs.readFileSync(mainPath, 'utf8')
const managerSource = fs.readFileSync(managerPath, 'utf8')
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

function appEventHandlerSource(eventName) {
  let match = null
  walk(mainAst, (node) => {
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'MemberExpression' &&
      node.callee.object?.name === 'app' &&
      node.callee.property?.name === 'on' &&
      node.arguments[0]?.value === eventName &&
      ['ArrowFunctionExpression', 'FunctionExpression'].includes(node.arguments[1]?.type)
    ) {
      match = node.arguments[1]
    }
  })
  assert.ok(match, `missing app event handler ${eventName}`)
  return mainSource.slice(match.start, match.end)
}

test('Main owns one lazy PaperclipManager backed by the closed lifecycle driver contract', () => {
  assert.match(
    mainSource,
    /import\s*\{\s*PaperclipManager\s*\}\s*from\s*['"]\.\/paperclip\/PaperclipManager\.js['"]/
  )
  assert.equal((mainSource.match(/\bPaperclipManager\.create\s*\(/g) ?? []).length, 1)
  assert.equal((mainSource.match(/\blet\s+paperclipManager\s*=\s*null\b/g) ?? []).length, 1)

  const ensureSource = functionSource('ensurePaperclipManagerReady')
  assert.match(ensureSource, /paperclipManagerCreationPromise/)
  assert.match(ensureSource, /PaperclipManager\.create\s*\(\s*receipt\s*,\s*driver\s*\)/)
  assert.match(ensureSource, /await\s+manager\.ensureReady\s*\(\s*\)/)

  for (const method of [
    'readOwnershipLedger',
    'recoverOwnership',
    'createSecretChannel',
    'launchUnix',
    'writeOwnershipLedger'
  ]) {
    assert.match(managerSource, new RegExp(`['"]${method}['"]`))
  }
})

test('managed runtime start reverifies the existing receipt without recomposing the full payload authority', () => {
  assert.match(
    mainSource,
    /import\s*\{[\s\S]*?reverifyPackagedRuntimeReceipt[\s\S]*?\}\s*from\s*['"]\.\/paperclip\/runtimeManifest\.js['"]/
  )
  const prepareSource = functionSource('preparePaperclipWorldArtifact')
  assert.match(
    prepareSource,
    /reverifyRuntime:\s*async\s*\(\)\s*=>\s*reverifyPackagedRuntimeReceipt\s*\(/
  )
  assert.doesNotMatch(
    prepareSource,
    /reverifyRuntime:\s*async\s*\(\)\s*=>\s*\(await\s+composeAuthority\s*\(\s*\)\s*\)\.managerReceipt/
  )
})

test('tray/background lifecycle preserves the runtime and true quit awaits ordered stop', () => {
  const hideSource = functionSource('hideWindowToTray')
  const windowClosedHandler =
    mainSource.match(/app\.on\(['"]window-all-closed['"][\s\S]*?\n\}\)/)?.[0] ?? ''
  assert.doesNotMatch(hideSource, /paperclipManager|stopPaperclipManagerForExit/)
  assert.doesNotMatch(windowClosedHandler, /paperclipManager|stopPaperclipManagerForExit/)

  const stopSource = functionSource('stopPaperclipManagerForExit')
  assert.match(stopSource, /await\s+manager\.stop\s*\(\s*\)/)
  const cleanupSource = functionSource('cleanupBeforeExit')
  assert.match(cleanupSource, /await\s+stopPaperclipManagerForExit\s*\(\s*\)/)
  const exitSource = functionSource('performExit')
  assert.match(exitSource, /await\s+paperclipUpgradeMainWiring\.prepareExit\('ordinary-exit'\)/)
  assert.match(exitSource, /app\.exit\s*\(\s*0\s*\)/)
  assert.doesNotMatch(exitSource, /install[_A-Za-z]*token|authorizeInstall|quitAndInstall/i)

  const upgradeWiring = mainSource.slice(
    mainSource.indexOf('function createPaperclipUpgradeMainWiring('),
    mainSource.indexOf('// P7-UPGRADE-WIRING-END')
  )
  assert.match(upgradeWiring, /await\s+coordinator\.prepareExit\s*\(/)
  assert.match(upgradeWiring, /await\s+cleanupBeforeExit\s*\(\s*\)/)

  const beforeQuitSource = appEventHandlerSource('before-quit')
  assert.match(beforeQuitSource, /event\.preventDefault\s*\(\s*\)/)
  assert.match(beforeQuitSource, /await\s+showExitConfirmation\s*\(\s*\)/)
  assert.match(beforeQuitSource, /\.catch\s*\(\s*logExitFailure\s*\)/)
})
