import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'),
    'utf8'
  )
)
const firstUsePatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1018-embedded-first-use.patch'
)
const cacheRoot = os.tmpdir()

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

function read(root, relativePath) {
  return fs.readFileSync(path.join(root, ...relativePath.split('/')), 'utf8')
}

function transpile(source, fileName) {
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true
    },
    fileName,
    reportDiagnostics: true
  }).outputText
}

test('enters Tasks directly and shows the official New Issue first-use path only when empty', async () => {
  assert.equal(
    fs.existsSync(firstUsePatch),
    true,
    'T023 RED: 1018-embedded-first-use.patch is not implemented'
  )
  const patchStats = fs.lstatSync(firstUsePatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-first-use-'))
  const compiledRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-first-use-modules-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of sourceLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }

    const firstUseSource = read(scratchRoot, 'ui/src/embed/first-use.ts')
    const bootstrapContextSource = read(scratchRoot, 'ui/src/context/EmbeddedBootstrapContext.tsx')
    const guideSource = read(scratchRoot, 'ui/src/components/EmbeddedFirstUseGuide.tsx')
    const issuesSource = read(scratchRoot, 'ui/src/pages/Issues.tsx')
    const entrySource = read(scratchRoot, 'ui/src/embed.tsx')

    const firstUseModulePath = path.join(compiledRoot, 'first-use.mjs')
    fs.writeFileSync(firstUseModulePath, transpile(firstUseSource, 'first-use.ts'))
    const { resolveEmbeddedFirstUse } = await import(pathToFileURL(firstUseModulePath).href)

    assert.deepEqual(
      resolveEmbeddedFirstUse({ error: false, issueCount: 0, loading: true }),
      { primaryAction: null, showGuide: false, state: 'loading' }
    )
    assert.deepEqual(
      resolveEmbeddedFirstUse({ error: false, issueCount: 0, loading: false }),
      { primaryAction: 'issue.create', showGuide: true, state: 'empty' }
    )
    assert.deepEqual(
      resolveEmbeddedFirstUse({ error: false, issueCount: 2, loading: false }),
      { primaryAction: null, showGuide: false, state: 'ready' }
    )
    assert.deepEqual(
      resolveEmbeddedFirstUse({ error: true, issueCount: 0, loading: false }),
      { primaryAction: null, showGuide: false, state: 'error' }
    )

    assert.match(bootstrapContextSource, /bootstrapProjectId/)
    assert.match(entrySource, /<EmbeddedBootstrapProvider bootstrapProjectId=\{input\.bootstrapProjectId\}>/)
    assert.match(entrySource, /if \(location\.view === "tasks"\)[\s\S]*?"\/issues"/)
    assert.match(issuesSource, /<EmbeddedFirstUseGuide/)
    assert.match(issuesSource, /resolveEmbeddedFirstUse/)
    assert.match(guideSource, /openNewIssue\(\{ projectId: bootstrapProjectId \}\)/)
    assert.equal((guideSource.match(/data-paperclip-first-use-step=/g) ?? []).length, 3)
    assert.doesNotMatch(guideSource, /pushToast|Toast/)
    assert.doesNotMatch(issuesSource, /pushToast\([\s\S]*?issueCount|issueCount[\s\S]*?pushToast/)
  } finally {
    fs.rmSync(compiledRoot, { force: true, recursive: true })
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
