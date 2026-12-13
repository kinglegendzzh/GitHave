import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mainSource = fs.readFileSync(path.join(repositoryRoot, 'src/main/index.js'), 'utf8')

test('registers and owns the full-service Paperclip UI protocol in Electron Main', () => {
  assert.match(mainSource, /PaperclipUiProtocol/)
  assert.match(mainSource, /PAPERCLIP_UI_SCHEME/)
  assert.match(mainSource, /scheme:\s*PAPERCLIP_UI_SCHEME[\s\S]*allowServiceWorkers:\s*true[\s\S]*corsEnabled:\s*true[\s\S]*secure:\s*true[\s\S]*standard:\s*true[\s\S]*stream:\s*true[\s\S]*supportFetchAPI:\s*true/)
  assert.match(mainSource, /async\s+function\s+attachPaperclipUiProtocol/)
  assert.match(mainSource, /protocol\.handle\(PAPERCLIP_UI_SCHEME/)
  assert.match(mainSource, /detachPaperclipUiProtocol\(['"]app-exit['"]\)/)
  assert.match(mainSource, /attachPaperclipUiProtocol\s*\(\s*\)/)
  assert.doesNotMatch(mainSource, /ipcMain\.handle\([^\n]*paperclip[^\n]*(?:token|secret|port)/i)
})

test('keeps sidecar session authority inside the manager driver', () => {
  const driver = fs.readFileSync(
    path.join(repositoryRoot, 'src/main/paperclip/PackagedRuntimeManagerDriver.js'),
    'utf8'
  )
  assert.match(driver, /requestNativeUi\s*\(/)
  assert.match(driver, /openNativeUiWebSocket\s*\(/)
  assert.match(driver, /x-githave-paperclip-session/)
  assert.match(driver, /requested\.protocol\s*!==\s*['"]paperclip-ui:['"]/)
  assert.match(driver, /requested\.hostname\s*!==\s*['"]app['"]/)
  assert.match(driver, /requested\.pathname\.startsWith\(['"]\/api\//)
})
