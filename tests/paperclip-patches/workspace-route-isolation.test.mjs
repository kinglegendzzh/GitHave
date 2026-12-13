import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { fileURLToPath } from 'node:url'

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const entryPath = 'ui/src/embed.tsx'
const appPath = 'ui/src/App.tsx'
const apiClientPath = 'ui/src/api/client.ts'
const retiredWorkspacePath = 'ui/src/embed/EmbeddedWorkspaceApp.tsx'

function read(relativePath) {
  return fs.readFileSync(path.join(upstreamRoot, ...relativePath.split('/')), 'utf8')
}

function resolveModule(fromFile, specifier) {
  if (!specifier.startsWith('.')) return null
  const candidate = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier))
  for (const suffix of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const relativePath = `${candidate}${suffix}`
    const absolutePath = path.join(upstreamRoot, ...relativePath.split('/'))
    if (fs.existsSync(absolutePath) && fs.statSync(absolutePath).isFile()) return relativePath
  }
  return null
}

function parseSource(relativePath, source = read(relativePath)) {
  return ts.createSourceFile(
    relativePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
}

function collectEmbeddedGraph() {
  const pending = [entryPath]
  const visited = new Map()
  while (pending.length > 0) {
    const relativePath = pending.pop()
    if (visited.has(relativePath) || relativePath.endsWith('.css')) continue
    const source = read(relativePath)
    visited.set(relativePath, source)
    const sourceFile = parseSource(relativePath, source)
    const visit = (node) => {
      let specifier = null
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        specifier = node.moduleSpecifier.text
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        specifier = node.arguments[0].text
      }
      if (specifier !== null) {
        const resolved = resolveModule(relativePath, specifier)
        if (resolved !== null) pending.push(resolved)
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
  return visited
}

test('derives official routes only from fixed lifecycle views and opaque entity IDs', () => {
  const source = read(entryPath)
  assert.match(source, /const LOCATION_KEYS = Object\.freeze\(\["entityIds", "revision", "view"\]\)/)
  assert.match(source, /const ENTITY_ID_KEYS = Object\.freeze\(\[/)
  assert.match(source, /const VIEWS = Object\.freeze\(\[/)
  assert.match(source, /function isOpaqueId\(value: unknown\)/)
  assert.match(source, /export function resolveEmbeddedLocation\(value: unknown\): string/)
  for (const route of [
    '"/issues"',
    '"/agents/all"',
    '"/skills"',
    '"/approvals/pending"',
    '"/costs"',
    '"/activity"',
    '"/projects"',
    '"/company/settings"'
  ]) assert.match(source, new RegExp(route.replace('/', '\\/')))
  assert.doesNotMatch(source, /\b(?:routeId|URLSearchParams|useLocation|pathname|baseUrl)\b/)
})

test('keeps browser, path, and URL authority out of the actual embedded graph', () => {
  const graph = collectEmbeddedGraph()
  assert.equal(graph.has(appPath), true)
  assert.equal(graph.has(apiClientPath), true)
  assert.equal(graph.has(retiredWorkspacePath), false)
  const entrySource = read(entryPath)

  assert.doesNotMatch(entrySource, /\buseLocation\b|\bpathname\b/)
  assert.doesNotMatch(
    entrySource,
    /\bwindow\s*\.\s*(?:location|history)|\bdocument\s*\.\s*location|\bglobalThis\s*\.\s*location/
  )
  assert.doesNotMatch(
    entrySource,
    /\bnew\s+URL\s*\(|\bURLSearchParams\b|\b(?:search|hash|baseUrl)\b|https?:\/\//i
  )

  const apiClient = read(apiClientPath)
  assert.ok(apiClient.indexOf('if (embeddedAdapter !== null)') < apiClient.indexOf('await fetch('))
})
