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
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'), 'utf8')
)
const issuesPatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1021-embedded-issues-core-closure.patch'
)
const cacheRoot = os.tmpdir()

const issueOperationIds = Object.freeze([
  'paperclip.embedded.issues.list.v2',
  'paperclip.embedded.issues.get.v2',
  'paperclip.embedded.issues.create.v2',
  'paperclip.embedded.issues.update.v2',
  'paperclip.embedded.issues.comments.list.v2',
  'paperclip.embedded.issues.comments.add.v2'
])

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
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true
    },
    fileName,
    reportDiagnostics: true
  })
  assert.equal(result.diagnostics?.length ?? 0, 0)
  return result.outputText
}

function resolvedCancellable(value) {
  const promise = Promise.resolve(value)
  Object.defineProperty(promise, 'cancel', {
    configurable: false,
    enumerable: false,
    value() {},
    writable: false
  })
  return promise
}

test('closes the pinned upstream Issues list/detail/create/update/comment flow', async () => {
  assert.equal(
    fs.existsSync(issuesPatch),
    true,
    'T029 RED: official Issues operation/profile closure is not implemented'
  )
  const patchStats = fs.lstatSync(issuesPatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  const catalog = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-operations.json'), 'utf8')
  )
  const schemas = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-schemas.json'), 'utf8')
  )
  const profile = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-core-profile.json'), 'utf8')
  )
  const registryModule = await import(
    `${pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/PaperclipCoreOperationRegistry.js')).href}?issues=${Date.now()}`
  )
  const projectorModule = await import(
    `${pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/PaperclipOperationResponseProjector.js')).href}?issues=${Date.now()}`
  )
  const operationRegistry = registryModule.createPaperclipCoreOperationRegistry({ catalog, schemas })

  for (const operationId of issueOperationIds) {
    assert.ok(operationRegistry.get(operationId), `Core operation is missing: ${operationId}`)
    assert.ok(
      catalog.operations.some((operation) => operation.operationId === operationId),
      `catalog operation is missing: ${operationId}`
    )
  }
  assert.deepEqual(
    projectorModule.PROJECTED_OPERATION_IDS,
    operationRegistry.operationIds,
    'projector and frozen Core registry must remain exact'
  )
  assert.ok(
    profile.families.find(({ family }) => family === 'issues')?.entries.includes(
      'ui/src/components/NewIssueDialog.tsx'
    ),
    'official NewIssueDialog must be part of the Issues capability closure'
  )

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-issues-flow-'))
  const compiledRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-issues-flow-modules-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of sourceLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }

    const adapterSource = read(scratchRoot, 'ui/src/embed/api-adapter.ts')
    const issuesSource = read(scratchRoot, 'ui/src/pages/Issues.tsx')
    const detailSource = read(scratchRoot, 'ui/src/pages/IssueDetail.tsx')
    const dialogSource = read(scratchRoot, 'ui/src/components/NewIssueDialog.tsx')
    assert.match(issuesSource, /issuesApi\.listCompact/)
    assert.match(issuesSource, /issuesApi\.update/)
    assert.match(detailSource, /issuesApi\.get|IssueDetail/)
    assert.match(detailSource, /issuesApi\.listComments/)
    assert.match(detailSource, /issuesApi\.addComment/)
    assert.match(detailSource, /previousDetailQueries/)
    assert.match(detailSource, /onError:[\s\S]*queryClient\.setQueryData/)
    assert.match(dialogSource, /issuesApi\.create/)
    assert.doesNotMatch(issuesSource + detailSource + dialogSource, /GitHaveIssue|GitHaveTaskBoard/)

    const adapterModulePath = path.join(compiledRoot, 'api-adapter.mjs')
    fs.writeFileSync(adapterModulePath, transpile(adapterSource, 'api-adapter.ts'))
    const adapterModule = await import(pathToFileURL(adapterModulePath).href)
    const calls = []
    const adapter = adapterModule.createEmbeddedApiAdapter(
      Object.freeze({
        request(call) {
          calls.push(call)
          return resolvedCancellable(Object.freeze({ ok: true }))
        }
      })
    )

    const requests = [
      {
        expected: 'paperclip.embedded.issues.list.v2',
        request: {
          method: 'GET',
          path: '/companies/company-1/issues?view=compact&limit=100&offset=0&sortField=updated&sortDir=desc'
        }
      },
      {
        expected: 'paperclip.embedded.issues.get.v2',
        request: { method: 'GET', path: '/issues/issue-1' }
      },
      {
        expected: 'paperclip.embedded.issues.create.v2',
        request: {
          body: {
            assigneeAgentId: 'agent-1',
            priority: 'medium',
            projectId: 'project-1',
            status: 'todo',
            title: 'First managed task'
          },
          method: 'POST',
          path: '/companies/company-1/issues'
        }
      },
      {
        expected: 'paperclip.embedded.issues.update.v2',
        request: { body: { status: 'in_progress' }, method: 'PATCH', path: '/issues/issue-1' }
      },
      {
        expected: 'paperclip.embedded.issues.comments.list.v2',
        request: { method: 'GET', path: '/issues/issue-1/comments?order=desc&limit=50' }
      },
      {
        expected: 'paperclip.embedded.issues.comments.add.v2',
        request: {
          body: { body: 'Work started', reopen: true },
          method: 'POST',
          path: '/issues/issue-1/comments'
        }
      }
    ]
    for (const { request } of requests) await adapter.request(request)
    assert.deepEqual(
      calls.map(({ operationId }) => operationId),
      requests.map(({ expected }) => expected)
    )
    assert.deepEqual(calls[0].input, { companyId: 'company-1' })
    assert.deepEqual(calls[2].input, {
      assigneeAgentId: 'agent-1',
      companyId: 'company-1',
      priority: 'medium',
      projectId: 'project-1',
      status: 'todo',
      title: 'First managed task'
    })
    assert.deepEqual(calls[3].input, { id: 'issue-1', status: 'in_progress' })
    assert.deepEqual(calls[5].input, { body: 'Work started', id: 'issue-1', reopen: true })
  } finally {
    fs.rmSync(compiledRoot, { force: true, recursive: true })
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
