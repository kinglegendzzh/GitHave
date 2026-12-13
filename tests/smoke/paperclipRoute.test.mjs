import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const routerPath = path.join(repositoryRoot, 'src/renderer/src/router/index.js')

test('registers Paperclip as one ordinary MainLayout route with a closed loading bypass', () => {
  const source = fs.readFileSync(routerPath, 'utf8')
  const routeStart = source.indexOf("path: '/paperclip'")
  assert.notEqual(routeStart, -1, 'the adjacent GREEN must register /paperclip')
  const nextRoute = source.indexOf("\n    {\n      path:", routeStart + 1)
  const routeBlock = source.slice(routeStart, nextRoute === -1 ? source.length : nextRoute)

  assert.match(routeBlock, /name:\s*'paperclip'/)
  assert.match(routeBlock, /component:\s*\(\)\s*=>\s*import\('\.\.\/views3\/PaperclipWorkspaceHost\.vue'\)/)
  assert.match(routeBlock, /meta:\s*\{[^}]*bypassCoreServices:\s*true[^}]*\}/s)
  assert.doesNotMatch(routeBlock, /standalone:\s*true/)
  assert.doesNotMatch(routeBlock, /iframe|webview|BrowserWindow|window\.open|loadURL/i)
  assert.equal((source.match(/path:\s*['"]\/paperclip['"]/g) ?? []).length, 1)
  assert.equal((source.match(/PaperclipWorkspaceHost\.vue/g) ?? []).length, 1)
})
