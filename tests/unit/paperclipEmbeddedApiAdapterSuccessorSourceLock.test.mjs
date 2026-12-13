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
const adapterPatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1015-embedded-api-adapter.patch'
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

async function importFresh(modulePath, label) {
  return import(`${pathToFileURL(modulePath).href}?case=${encodeURIComponent(label)}-${Date.now()}`)
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => error?.code === code)
}

test('embedded API seam is closed, exact, and leaves standalone fetch unchanged', async () => {
  assert.equal(
    fs.existsSync(adapterPatch),
    true,
    'T013 RED: 1015-embedded-api-adapter.patch is not implemented'
  )
  const patchStats = fs.lstatSync(adapterPatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-embedded-api-'))
  const compiledRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-embedded-api-modules-'))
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
    const clientSource = read(scratchRoot, 'ui/src/api/client.ts')
    const entrySource = read(scratchRoot, 'ui/src/embed.tsx')

    assert.doesNotMatch(
      adapterSource,
      /https?:\/\/|credentials|Headers\b|ipc|\b(?:channel|port)\b/i
    )
    assert.match(adapterSource, /EMBEDDED_API_UNKNOWN_OPERATION/)
    assert.match(adapterSource, /EMBEDDED_API_AMBIGUOUS_OPERATION/)
    assert.match(clientSource, /assertEmbeddedApiAdapter/)
    assert.match(clientSource, /installEmbeddedApiAdapter/)
    assert.match(entrySource, /createEmbeddedApiAdapter/)
    assert.match(entrySource, /installEmbeddedApiAdapter/)
    assert.match(entrySource, /disposeApiAdapter/)

    const adapterModulePath = path.join(compiledRoot, 'api-adapter.mjs')
    fs.writeFileSync(adapterModulePath, transpile(adapterSource, 'api-adapter.ts'))
    const adapterModule = await import(pathToFileURL(adapterModulePath).href)

    const calls = []
    const adapter = adapterModule.createEmbeddedApiAdapter(
      Object.freeze({
        request(call) {
          calls.push(call)
          return Promise.resolve({ ok: true, call })
        }
      })
    )

    const companies = await adapter.request({ method: 'GET', path: '/companies' })
    assert.deepEqual(companies.call, {
      operationId: 'paperclip.embedded.companies.list.v2',
      input: {}
    })
    const projects = await adapter.request({
      method: 'GET',
      path: '/companies/company-1/projects'
    })
    assert.deepEqual(projects.call, {
      operationId: 'paperclip.embedded.projects.list.v2',
      input: { companyId: 'company-1' }
    })
    const updated = await adapter.request({
      body: { title: 'Ship it' },
      method: 'PATCH',
      path: '/issues/issue-1'
    })
    assert.deepEqual(updated.call, {
      operationId: 'paperclip.embedded.issues.update.v2',
      input: { id: 'issue-1', title: 'Ship it' }
    })
    assert.equal(calls.length, 3)

    await expectCode(
      adapter.request({ method: 'GET', path: '/companies/company-1/unknown' }),
      'EMBEDDED_API_UNKNOWN_OPERATION'
    )
    await expectCode(
      adapter.request({ method: 'GET', path: '/companies?runtimeRoute=/issues' }),
      'EMBEDDED_API_UNKNOWN_OPERATION'
    )
    await expectCode(
      adapter.request({ method: 'PATCH', path: '/issues/issue-1', body: { id: 'issue-2' } }),
      'EMBEDDED_API_INVALID_INPUT'
    )

    const ambiguousSource = adapterSource.replace(
      'pathTemplate: "/companies/{companyId}/projects"',
      'pathTemplate: "/companies"'
    )
    const ambiguousPath = path.join(compiledRoot, 'api-adapter-ambiguous.mjs')
    fs.writeFileSync(ambiguousPath, transpile(ambiguousSource, 'api-adapter-ambiguous.ts'))
    await expectCode(
      importFresh(ambiguousPath, 'ambiguous'),
      'EMBEDDED_API_AMBIGUOUS_OPERATION'
    )

    const rewrittenClientSource = clientSource
      .replace(
        'import { getPageVisibility, getVisibilityHeaderValue } from "@/lib/page-visibility";',
        'const getPageVisibility = () => "visible"; const getVisibilityHeaderValue = (value) => value;'
      )
      .replace(
        'from "@/embed/api-adapter";',
        'from "./api-adapter.mjs";'
      )
    const clientModulePath = path.join(compiledRoot, 'client.mjs')
    fs.writeFileSync(clientModulePath, transpile(rewrittenClientSource, 'client.ts'))
    const clientModule = await importFresh(clientModulePath, 'client')

    await expectCode(
      Promise.resolve().then(() =>
        clientModule.installEmbeddedApiAdapter(Object.freeze({ request: async () => ({}) }))
      ),
      'EMBEDDED_API_ADAPTER_UNTRUSTED'
    )

    const originalFetch = globalThis.fetch
    let fetchCount = 0
    globalThis.fetch = async (url, init) => {
      fetchCount += 1
      assert.equal(url, '/api/companies')
      assert.equal(init.credentials, 'include')
      return new Response(JSON.stringify([{ id: 'standalone' }]), {
        headers: { 'Content-Type': 'application/json' },
        status: 200
      })
    }
    try {
      const standalone = await clientModule.api.get('/companies')
      assert.deepEqual(standalone, [{ id: 'standalone' }])
      assert.equal(fetchCount, 1)

      const disposeAdapter = clientModule.installEmbeddedApiAdapter(adapter)
      const first = clientModule.api.get('/companies')
      const second = clientModule.api.get('/companies')
      const [firstValue, secondValue] = await Promise.all([first, second])
      assert.deepEqual(firstValue, secondValue)
      assert.equal(fetchCount, 1, 'embedded requests must never fall through to fetch')
      assert.equal(calls.length, 4, 'identical embedded GETs remain coalesced')

      const aborted = new AbortController()
      aborted.abort()
      await assert.rejects(clientModule.api.get('/companies', { signal: aborted.signal }), {
        name: 'AbortError'
      })
      assert.equal(fetchCount, 1)

      disposeAdapter()
      await clientModule.api.get('/companies')
      assert.equal(fetchCount, 2, 'disposing the embed restores standalone fetch')
    } finally {
      globalThis.fetch = originalFetch
    }
  } finally {
    fs.rmSync(compiledRoot, { force: true, recursive: true })
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
