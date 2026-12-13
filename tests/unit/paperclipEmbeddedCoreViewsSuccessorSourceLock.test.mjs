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
const coreViewsPatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1023-embedded-core-views-closure.patch'
)
const cacheRoot = os.tmpdir()

const coreViewOperationIds = Object.freeze([
  'paperclip.embedded.projects.list.v2',
  'paperclip.embedded.projects.get.v2',
  'paperclip.embedded.agents.list.v2',
  'paperclip.embedded.agents.get.v2',
  'paperclip.embedded.approvals.list.v2',
  'paperclip.embedded.approvals.get.v2',
  'paperclip.embedded.approvals.approve.v2',
  'paperclip.embedded.approvals.reject.v2'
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

test('closes official Projects, Agents, and Approvals basic views without fake empty data', async () => {
  assert.equal(
    fs.existsSync(coreViewsPatch),
    true,
    'T031 RED: official Projects, Agents, and Approvals closure is not implemented'
  )
  const patchStats = fs.lstatSync(coreViewsPatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  const catalog = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-operations.json'), 'utf8')
  )
  const schemas = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-transport-schemas.json'), 'utf8')
  )
  const profile = JSON.parse(read(repositoryRoot, 'config/paperclip-core-profile.json'))
  const historicalProfile = JSON.parse(
    read(
      repositoryRoot,
      'specs/012-paperclip-product-parity/evidence/epoch-23-core-authority/paperclip-core-profile.json'
    )
  )
  const registryModule = await import(
    `${pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/PaperclipCoreOperationRegistry.js')).href}?coreViews=${Date.now()}`
  )
  const operationRegistry = registryModule.createPaperclipCoreOperationRegistry({
    catalog,
    schemas
  })

  for (const operationId of coreViewOperationIds) {
    assert.ok(operationRegistry.get(operationId), `Core operation is missing: ${operationId}`)
  }
  assert.ok(
    schemas.definitions['paperclip.embedded.agents.get.v2.response.v2'].required.includes(
      'adapterType'
    ),
    'Agents detail must reject responses that would crash the official adapter label renderer'
  )
  assert.ok(
    schemas.definitions['paperclip.embedded.agents.list.v2.response.v2'].items.required.includes(
      'adapterType'
    ),
    'Agents list must reject responses that would crash the official adapter label renderer'
  )
  const historicalEntries = {
    projects: ['ui/src/pages/Projects.tsx', 'ui/src/pages/ProjectDetail.tsx'],
    agents: ['ui/src/pages/Agents.tsx', 'ui/src/pages/AgentDetail.tsx'],
    approvals: ['ui/src/pages/Approvals.tsx', 'ui/src/pages/ApprovalDetail.tsx']
  }
  const currentEntries = {
    projects: [...historicalEntries.projects, 'ui/src/embed/EmbeddedCoreEntityDetail.tsx'],
    agents: [...historicalEntries.agents, 'ui/src/components/NewAgentDialog.tsx'],
    approvals: historicalEntries.approvals
  }
  for (const [snapshot, expected] of [
    [historicalProfile, historicalEntries],
    [profile, currentEntries]
  ]) {
    for (const [family, entries] of Object.entries(expected)) {
      const matches = snapshot.families.filter((item) => item.family === family)
      assert.equal(matches.length, 1, family)
      assert.deepEqual(matches[0].entries, entries, family)
    }
  }

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-core-views-'))
  const compiledRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-core-views-modules-'))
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
    const projectsSource = read(scratchRoot, 'ui/src/pages/Projects.tsx')
    const projectDetailSource = read(scratchRoot, 'ui/src/pages/ProjectDetail.tsx')
    const agentsSource = read(scratchRoot, 'ui/src/pages/Agents.tsx')
    const agentDetailSource = read(scratchRoot, 'ui/src/pages/AgentDetail.tsx')
    const approvalsSource = read(scratchRoot, 'ui/src/pages/Approvals.tsx')
    const approvalDetailSource = read(scratchRoot, 'ui/src/pages/ApprovalDetail.tsx')
    const capabilitySource = read(scratchRoot, 'ui/src/context/EmbeddedCapabilityContext.tsx')

    assert.match(projectsSource, /projectsApi\.list/)
    assert.match(projectDetailSource, /projectsApi\.get/)
    assert.match(agentsSource, /agentsApi\.list/)
    assert.match(agentDetailSource, /agentsApi\.get/)
    assert.match(approvalsSource, /approvalsApi\.list/)
    assert.match(approvalDetailSource, /approvalsApi\.get/)
    assert.match(approvalsSource, /approvalsApi\.approve/)
    assert.match(approvalsSource, /approvalsApi\.reject/)
    assert.match(capabilitySource, /EmbeddedUnsupportedCapability/)
    assert.doesNotMatch(
      projectsSource + agentsSource + approvalsSource,
      /GitHaveProject|GitHaveAgent|GitHaveApproval/
    )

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
      [
        'paperclip.embedded.projects.list.v2',
        { method: 'GET', path: '/companies/company-1/projects' }
      ],
      [
        'paperclip.embedded.projects.get.v2',
        { method: 'GET', path: '/projects/project-1?companyId=company-1' }
      ],
      ['paperclip.embedded.agents.list.v2', { method: 'GET', path: '/companies/company-1/agents' }],
      [
        'paperclip.embedded.agents.get.v2',
        { method: 'GET', path: '/agents/agent-1?companyId=company-1' }
      ],
      [
        'paperclip.embedded.approvals.list.v2',
        { method: 'GET', path: '/companies/company-1/approvals' }
      ],
      ['paperclip.embedded.approvals.get.v2', { method: 'GET', path: '/approvals/approval-1' }],
      [
        'paperclip.embedded.approvals.approve.v2',
        { method: 'POST', path: '/approvals/approval-1/approve', body: {} }
      ],
      [
        'paperclip.embedded.approvals.reject.v2',
        { method: 'POST', path: '/approvals/approval-1/reject', body: {} }
      ]
    ]
    for (const [, request] of requests) await adapter.request(request)
    assert.deepEqual(
      calls.map(({ operationId }) => operationId),
      requests.map(([operationId]) => operationId)
    )

    await assert.rejects(
      adapter.request({ method: 'POST', path: '/companies/company-1/projects', body: {} }),
      (error) => error?.code === 'EMBEDDED_API_UNKNOWN_OPERATION'
    )
    assert.equal(
      calls.length,
      requests.length,
      'unsupported operations must not become fake data calls'
    )
  } finally {
    fs.rmSync(compiledRoot, { force: true, recursive: true })
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
