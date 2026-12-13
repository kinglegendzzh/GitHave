import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { fileURLToPath } from 'node:url'

const upstreamRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const entryPath = 'ui/src/embed.tsx'
const localRouterPath = 'ui/src/lib/router.tsx'
const apiClientPath = 'ui/src/api/client.ts'
const lockedTransportPath = 'ui/src/embed/locked-operation-transport.ts'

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

function collectEmbeddedGraph() {
  const pending = [entryPath]
  const visited = new Map()
  while (pending.length > 0) {
    const relativePath = pending.pop()
    if (visited.has(relativePath) || relativePath.endsWith('.css')) continue
    const source = read(relativePath)
    visited.set(relativePath, source)
    const sourceFile = ts.createSourceFile(
      relativePath,
      source,
      ts.ScriptTarget.Latest,
      true,
      relativePath.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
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

test('uses the direct memory router without reintroducing company or browser authority', () => {
  const source = read(entryPath)
  assert.match(source, /\{\s*MemoryRouter,\s*useNavigate\s*\}/)
  assert.equal([...source.matchAll(/import\("\.\/lib\/router"\)/g)].length, 1)
  assert.doesNotMatch(source, /import\("react-router-dom"\)/)
  assert.equal([...source.matchAll(/paperclipHost\.lifecycle\.onHostEvent\s*\(/g)].length, 1)
  assert.match(
    source,
    /async function handleLifecycleEvent\(\s*value: unknown,\s*\): Promise<LocalLifecycleResult>/
  )
  assert.match(source, /export function resolveEmbeddedLocation\(value: unknown\)/)

  const graph = collectEmbeddedGraph()
  assert.equal(graph.has(localRouterPath), true)
  assert.equal([...graph.keys()].some((relativePath) => relativePath.includes('/CompanyContext')), true)
  assert.equal(graph.has(apiClientPath), true)
  assert.equal(graph.has('ui/src/App.tsx'), true)
  assert.equal(graph.has('ui/src/embed/EmbeddedWorkspaceApp.tsx'), false)
  assert.equal(graph.has(lockedTransportPath), true)
  const authoritySeams = [read(entryPath), read(lockedTransportPath)].join('\n')
  assert.doesNotMatch(
    authoritySeams,
    /\bfetch\s*\(|\bnew\s+(?:WebSocket|EventSource)\b|https?:\/\/|\bapi\.(?:get|post|put|patch|delete)\s*\(/
  )
  assert.doesNotMatch(
    authoritySeams,
    /\b(?:routeId|headers|authorization|bearer|token|pathname|baseUrl|PortEnvelope)\b/i
  )
  const apiClient = read(apiClientPath)
  assert.ok(apiClient.indexOf('if (embeddedAdapter !== null)') < apiClient.indexOf('await fetch('))
})
