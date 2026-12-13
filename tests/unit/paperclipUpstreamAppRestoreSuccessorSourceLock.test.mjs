import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const predecessorLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-13.json'),
    'utf8'
  )
)
const restorePatchPath = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1013-upstream-app-restore.patch'
)
const cacheRoot = os.tmpdir()
const entryPath = 'ui/src/embed.tsx'
const requiredCorePages = Object.freeze([
  'ui/src/pages/Agents.tsx',
  'ui/src/pages/Approvals.tsx',
  'ui/src/pages/IssueDetail.tsx',
  'ui/src/pages/Issues.tsx',
  'ui/src/pages/Projects.tsx'
])

function resolveModule(root, fromFile, specifier) {
  let candidate
  if (specifier.startsWith('@/')) {
    candidate = path.posix.join('ui/src', specifier.slice(2))
  } else if (specifier.startsWith('.')) {
    candidate = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier))
  } else {
    return null
  }
  for (const suffix of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const relativePath = `${candidate}${suffix}`
    const absolutePath = path.join(root, ...relativePath.split('/'))
    if (fs.existsSync(absolutePath) && fs.statSync(absolutePath).isFile()) return relativePath
  }
  return null
}

function collectGraph(root) {
  const pending = [entryPath]
  const visited = new Map()
  while (pending.length > 0) {
    const relativePath = pending.pop()
    if (visited.has(relativePath) || relativePath.endsWith('.css')) continue
    const source = fs.readFileSync(path.join(root, ...relativePath.split('/')), 'utf8')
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
        const resolved = resolveModule(root, relativePath, specifier)
        if (resolved !== null) pending.push(resolved)
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
  return visited
}

function applyPatch(root, patchPath) {
  const result = spawnSync('git', ['apply', '--whitespace=nowarn', patchPath], {
    cwd: root,
    encoding: 'utf8',
    shell: false
  })
  assert.equal(
    result.status,
    0,
    `patch replay failed for ${path.basename(patchPath)}: ${result.stderr || result.stdout}`
  )
}

test('restores the pinned upstream App provider tree and official Core pages', () => {
  assert.equal(
    fs.existsSync(restorePatchPath),
    true,
    'T008 RED: 1013-upstream-app-restore.patch is not implemented'
  )
  const restoreStats = fs.lstatSync(restorePatchPath)
  assert.equal(restoreStats.isFile(), true)
  assert.equal(restoreStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-app-restore-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of predecessorLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }
    applyPatch(scratchRoot, restorePatchPath)

    const graph = collectGraph(scratchRoot)
    const entrySource = graph.get(entryPath)
    assert.equal(graph.has('ui/src/App.tsx'), true, 'embedded graph must include pinned App')
    for (const pagePath of requiredCorePages) {
      assert.equal(graph.has(pagePath), true, `embedded graph must include ${pagePath}`)
    }
    for (const provider of [
      'QueryClientProvider',
      'MemoryRouter',
      'CompanyProvider',
      'EditorAutocompleteProvider',
      'ToastProvider',
      'TooltipProvider',
      'SidebarProvider',
      'PanelProvider',
      'DialogProvider'
    ]) {
      assert.match(entrySource, new RegExp(`<${provider}\\b`), `${provider} must wrap App`)
    }
    assert.match(entrySource, /<App\s+layout=\{EmbeddedLayout\}\s+runtimeUiPlugins=\{false\}\s*\/>/)
    assert.doesNotMatch(entrySource, /import\(["']\.\/embed\/EmbeddedWorkspaceApp["']\)/)
    assert.doesNotMatch(entrySource, /<EmbeddedWorkspaceApp\b/)
  } finally {
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
