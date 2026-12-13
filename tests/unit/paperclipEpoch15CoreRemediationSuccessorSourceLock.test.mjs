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
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-15.json'), 'utf8')
)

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

test('epoch15 preserves query/null semantics and uses one shared Core detail seam', async (t) => {
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch15-core-'))
  const compiledRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch15-modules-'))
  t.after(() => {
    fs.rmSync(compiledRoot, { force: true, recursive: true })
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  })

  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const patch of sourceLock.patches) {
    applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
  }

  const adapterSource = read(scratchRoot, 'ui/src/embed/api-adapter.ts')
  const adapterModulePath = path.join(compiledRoot, 'api-adapter.mjs')
  fs.writeFileSync(adapterModulePath, transpile(adapterSource, 'api-adapter.ts'))
  const adapterModule = await import(`${pathToFileURL(adapterModulePath).href}?epoch15=${Date.now()}`)
  const calls = []
  const adapter = adapterModule.createEmbeddedApiAdapter(
    Object.freeze({
      request(call) {
        calls.push(call)
        return resolvedCancellable(Object.freeze({ ok: true }))
      }
    })
  )

  await adapter.request({
    method: 'GET',
    path: '/projects/project-1?companyId=company-1'
  })
  await adapter.request({
    body: { assigneeAgentId: null, projectId: null },
    method: 'PATCH',
    path: '/issues/issue-1'
  })
  assert.deepEqual(calls[0], {
    operationId: 'paperclip.embedded.projects.get.v2',
    input: { companyId: 'company-1', id: 'project-1' }
  })
  assert.deepEqual(calls[1], {
    operationId: 'paperclip.embedded.issues.update.v2',
    input: { assigneeAgentId: null, id: 'issue-1', projectId: null }
  })

  const detailFiles = [
    ['AgentDetail.tsx', 'agent'],
    ['ApprovalDetail.tsx', 'approval'],
    ['IssueDetail.tsx', 'issue'],
    ['ProjectDetail.tsx', 'project']
  ]
  for (const [file, kind] of detailFiles) {
    const source = read(scratchRoot, `ui/src/pages/${file}`)
    assert.doesNotMatch(source, new RegExp(`function Embedded${kind[0].toUpperCase()}${kind.slice(1)}Detail\\b`))
    assert.match(source, /EmbeddedCoreEntityDetail/)
  }
  assert.match(read(scratchRoot, 'ui/src/components/NewIssueDialog.tsx'), /EmbeddedCoreIssueDialog/)

  const sharedDetail = read(scratchRoot, 'ui/src/embed/EmbeddedCoreEntityDetail.tsx')
  const sharedDialog = read(scratchRoot, 'ui/src/embed/EmbeddedCoreIssueDialog.tsx')
  assert.match(sharedDetail, /useEmbeddedCapabilityProfile/)
  assert.match(sharedDialog, /useEmbeddedCapabilityProfile/)
  assert.doesNotMatch(sharedDetail + sharedDialog, /fetch\(|https?:\/\/|ipc|\b(?:channel|port)\b/i)
})
