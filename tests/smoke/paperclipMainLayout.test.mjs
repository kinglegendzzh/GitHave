import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { parse } = require('@vue/compiler-sfc')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const layoutPath = path.join(repositoryRoot, 'src/renderer/src/components/MainLayout.vue')
const hostPath = path.join(repositoryRoot, 'src/renderer/src/views3/PaperclipWorkspaceHost.vue')

function methodBlock(script, name, nextName) {
  const start = script.indexOf(`    ${name}(`)
  assert.notEqual(start, -1, `missing ${name}`)
  const end = script.indexOf(`    ${nextName}(`, start + 1)
  assert.notEqual(end, -1, `missing ${nextName} after ${name}`)
  return script.slice(start, end)
}

test('keeps one stable Paperclip rail tab with per-tab history and explicit unmount', () => {
  const source = fs.readFileSync(layoutPath, 'utf8')
  const parsed = parse(source, { filename: layoutPath })
  assert.deepEqual(parsed.errors, [])
  const template = parsed.descriptor.template.content
  const script = parsed.descriptor.script.content

  assert.match(
    script,
    /\{\s*id:\s*'paperclip',\s*title:\s*'Agent 工作台',[^}]*to:\s*'\/paperclip'[^}]*icon:\s*'mdi-[^']+'[^}]*\}/s,
    'the adjacent GREEN must add the Paperclip rail item'
  )
  const openTab = methodBlock(script, 'openTab', 'switchToTab')
  assert.match(openTab, /const\s+isPaperclip\s*=\s*item\.id\s*===\s*'paperclip'/)
  assert.match(openTab, /findIndex\(\(tab\)\s*=>\s*tab\.id\s*===\s*'paperclip'\)/)
  assert.match(openTab, /id:\s*isPaperclip\s*\?\s*'paperclip'\s*:\s*\+\+this\.tabIdCounter/)
  assert.match(openTab, /history:\s*\{\s*stack:\s*\[item\.to\],\s*index:\s*0\s*\}/)
  assert.match(script, /'\/paperclip':\s*'mdi-[^']+'/)

  assert.match(template, /<KeepAlive\s+:exclude=["']\['PaperclipWorkspaceHost'\]["']>/)
  assert.match(
    script,
    /viewCacheKey\(\)\s*\{[\s\S]*?const\s+routeKey\s*=\s*this\.\$route\.fullPath\s*\|\|\s*this\.\$route\.path[\s\S]*?if\s*\(\s*this\.\$route\.path\s*===\s*['"]\/paperclip['"]\s*\)\s*return\s*`paperclip:\$\{routeKey\}`[\s\S]*?const\s+tabId\s*=/,
    'Paperclip must keep one route-stable key while activeTabIndex changes before navigation'
  )
  const closeTab = methodBlock(script, 'closeTab', 'onTabDragStart')
  assert.match(closeTab, /this\.openTabs\.splice\(index,\s*1\)/)
  assert.match(closeTab, /this\.switchToTab\(this\.openTabs\[this\.activeTabIndex\]\)/)
  const hostSource = fs.readFileSync(hostPath, 'utf8')
  assert.match(hostSource, /onBeforeUnmount\(disposeWorkspace\)/)

  const bypass = methodBlock(script, 'isBypassLoadingPage', 'isIndexImportOperation')
  assert.match(bypass, /this\.\$route\.meta\?\.bypassCoreServices\s*===\s*true/)
  assert.doesNotMatch(bypass, /['"]\/paperclip['"]/)
  assert.match(template, /!servicesReady\s*&&\s*!isStandalonePage\s*&&\s*!isBypassLoadingPage/)

  const restore = methodBlock(script, 'restoreTabSession', 'clearTabSession')
  assert.match(restore, /tab\.id\s*===\s*'paperclip'/)
  assert.match(restore, /tab\.to\s*===\s*'\/paperclip'/)
  assert.match(restore, /typeof\s+tab\.id\s*===\s*'number'/)
  assert.match(restore, /sessionData\.lastNavigatedTabId\s*===\s*'paperclip'/)

  for (const legacyRoute of [
    '/start',
    '/finder',
    '/module-graphs',
    '/space',
    '/search',
    '/report',
    '/commits/history'
  ]) {
    assert.equal((script.match(new RegExp(`to: '${legacyRoute}'`, 'g')) ?? []).length, 1)
  }
})
