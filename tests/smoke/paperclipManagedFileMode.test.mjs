import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const componentPath = path.join(repositoryRoot, 'src/renderer/src/views3/FileBrowser.vue')
const source = fs.readFileSync(componentPath, 'utf8')

assert.equal(
  /resourceSessionId\s*:\s*\{/.test(source),
  true,
  'P6-11 RED: FileBrowser must implement opaque managed read-only mode'
)

function functionSource(name, nextName) {
  const start = source.indexOf(`async function ${name}(`)
  const nextAsync = source.indexOf(`async function ${nextName}(`, start)
  const nextSync = source.indexOf(`function ${nextName}(`, start)
  const end = nextAsync >= 0 ? nextAsync : nextSync
  assert.ok(start >= 0 && end > start, `missing ${name}`)
  return source.slice(start, end)
}

test('renders a separate read-only managed surface using display-only metadata', () => {
  assert.match(source, /<v-container\s+v-if=['"]resourceSessionId['"]\s+class=['"]paperclip-managed-files['"]/)
  assert.match(source, /<v-container\s+v-else\s+fluid\s+class=['"]file-browser-container/)
  for (const field of ['displayName', 'displayRelativeName', 'mimeType', 'size']) {
    assert.match(source, new RegExp(`managedEntry\\.${field}`))
  }
  const managedTemplate = source.slice(
    source.indexOf('<v-container v-if="resourceSessionId"'),
    source.indexOf('<v-container v-else')
  )
  assert.doesNotMatch(managedTemplate, /\.path\b|rootPath|localPath|write|delete|rename|save|approve/i)
})

test('uses only opaque list and chunk identifiers with bounded pagination', () => {
  const list = functionSource('loadManagedEntries', 'readManagedFile')
  assert.match(list, /githavePaperclipResources\.listFiles\s*\(/)
  assert.match(list, /resourceSessionId\s*:\s*props\.resourceSessionId/)
  assert.match(list, /fileEntryId/)
  assert.match(list, /cursor/)
  assert.match(list, /limit\s*:\s*128/)
  assert.doesNotMatch(list, /window\.electron|rootPath|localPath|decodeURIComponent|readFile|writeFile/)

  const read = functionSource('readManagedFile', 'closeManagedFileSession')
  assert.match(read, /githavePaperclipResources\.readFileChunk\s*\(/)
  assert.match(read, /resourceSessionId\s*:\s*props\.resourceSessionId/)
  assert.match(read, /fileEntryId\s*:\s*managedEntry\.fileEntryId/)
  assert.match(read, /offset/)
  assert.match(read, /limit\s*:\s*262144/)
  assert.doesNotMatch(read, /window\.electron|rootPath|localPath|decodeURIComponent|\.path\b/)
})

test('closes the exact session on unmount and leaves ordinary initialization intact', () => {
  const closeStart = source.indexOf('async function closeManagedFileSession(')
  const closeEnd = source.indexOf('\nfunction ', closeStart)
  const close = source.slice(closeStart, closeEnd)
  assert.match(close, /githavePaperclipResources\.closeSession\s*\(\s*\{\s*resourceSessionId\s*:\s*props\.resourceSessionId/)
  assert.doesNotMatch(close, /window\.electron|path|cwd|shell|command/i)
  assert.match(source, /onUnmounted\s*\(\s*\(\)\s*=>\s*\{[\s\S]*?closeManagedFileSession\s*\(/)
  assert.match(source, /if\s*\(\s*props\.resourceSessionId\s*\)\s*\{[\s\S]*?loadManagedEntries\s*\(/)
  assert.match(source, /initializePage\s*\(\s*\)/)
  assert.match(source, /localPath\s*:\s*\{[\s\S]*?rootPath\s*:\s*\{/)
})
