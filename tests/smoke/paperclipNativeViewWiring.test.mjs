import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const preloadPath = path.join(repositoryRoot, 'src/preload/index.js')
const mainLayoutPath = path.join(repositoryRoot, 'src/renderer/src/components/MainLayout.vue')

test('keeps the native professional UI URL and session binding inside Main', () => {
  const main = fs.readFileSync(mainPath, 'utf8')
  const preload = fs.readFileSync(preloadPath, 'utf8')

  assert.match(main, /createPaperclipNativeViewController/)
  assert.match(main, /githave-paperclip-native-view:set-presentation/)
  assert.match(main, /WebContentsView/)
  assert.match(main, /session\.fromPartition\s*\(/)
  assert.match(
    preload,
    /setPaperclipProfessionalView:\s*\(presentation\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]githave-paperclip-native-view:set-presentation['"],\s*presentation\s*\)/
  )
  assert.doesNotMatch(
    preload,
    /paperclip-ui:\/\/|127\.0\.0\.1:\$\{|x-githave-paperclip-session|requestSecret/
  )
})

test('recomputes the professional presentation after GitHave changes renderer zoom', () => {
  const mainLayout = fs.readFileSync(mainLayoutPath, 'utf8')

  assert.match(
    mainLayout,
    /isCompactMode:\s*\{[\s\S]*?handler:\s*async\s+function\s*\(val\)[\s\S]*?await\s+window\.electron\.setZoomFactor\(val\s*\?\s*0\.8\s*:\s*0\.92\)[\s\S]*?window\.dispatchEvent\(new\s+Event\(['"]resize['"]\)\)/,
    'the zoom button must remeasure CSS bounds after the parent webContents changes scale'
  )
})
