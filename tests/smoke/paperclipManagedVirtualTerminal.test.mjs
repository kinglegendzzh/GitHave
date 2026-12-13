import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const componentPath = path.join(repositoryRoot, 'src/renderer/src/components/VirtualTerminal.vue')
const source = fs.readFileSync(componentPath, 'utf8')

assert.equal(
  /resourceSessionId\s*:\s*\{/.test(source),
  true,
  'P6-10E RED: VirtualTerminal must accept an opaque resourceSessionId prop'
)

function methodSource(name, nextName) {
  const syncStart = source.indexOf(`    ${name}(`)
  const asyncStart = source.indexOf(`    async ${name}(`)
  const start = syncStart >= 0 ? syncStart : asyncStart
  const syncEnd = source.indexOf(`    ${nextName}(`, start)
  const asyncEnd = source.indexOf(`    async ${nextName}(`, start)
  const end = syncEnd >= 0 ? syncEnd : asyncEnd
  assert.ok(start >= 0 && end > start, `missing ${name} method`)
  return source.slice(start, end)
}

test('passes only the opaque managed session to FrontendTerminal and hides cwd display', () => {
  assert.match(source, /resourceSessionId\s*:\s*\{[\s\S]*?type\s*:\s*String[\s\S]*?default\s*:\s*null/)
  assert.match(source, /v-if\s*=\s*['"]!resourceSessionId['"][^>]*class\s*=\s*['"]terminal-cwd['"]/)
  const connect = methodSource('connectTerminal', 'reconnectTerminal')
  assert.match(connect, /this\.resourceSessionId/)
  assert.match(connect, /resourceSessionId\s*:\s*this\.resourceSessionId/)
  assert.match(connect, /cwd\s*:\s*initialPath/)
  assert.match(connect, /this\.resourceSessionId\s*\?\s*\{/)
  assert.doesNotMatch(connect, /terminalId|executeCommand|\bshell\b/)
})

test('keeps close, reconnect, and resize on the same managed session contract', () => {
  const reconnect = methodSource('reconnectTerminal', 'clearTerminal')
  assert.match(reconnect, /this\.resourceSessionId/)
  assert.match(reconnect, /this\.frontendTerminal\?\.isAlive\s*\(\s*\)/)
  assert.doesNotMatch(reconnect, /window\.electron|homeDir|initialPath|terminalId/)

  const resize = methodSource('handleResize', 'cleanup')
  assert.match(resize, /this\.frontendTerminal\.resize\s*\(/)
  assert.doesNotMatch(resize, /window\.electron|cwd|shell|terminalId/)

  const close = methodSource('closeTerminal', 'toggleSearch')
  assert.match(close, /this\.\$emit\s*\(\s*['"]close['"]\s*\)/)
  const cleanup = source.slice(source.indexOf('    cleanup()'))
  assert.match(cleanup, /this\.frontendTerminal\.destroy\s*\(\s*\)/)
})

test('preserves ordinary callers and does not derive authority in managed mode', () => {
  assert.match(source, /initialPath\s*:\s*\{[\s\S]*?type\s*:\s*String[\s\S]*?default\s*:\s*['"]['"]/)
  const connect = methodSource('connectTerminal', 'reconnectTerminal')
  assert.match(connect, /this\.initialPath\s*\|\|\s*window\.electron\?\.homeDir/)
  assert.match(connect, /this\.currentPath\s*=\s*this\.resourceSessionId\s*\?\s*['"]['"]\s*:\s*initialPath/)
})
