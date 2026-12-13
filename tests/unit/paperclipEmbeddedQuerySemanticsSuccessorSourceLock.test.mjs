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
const semanticsPatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1016-embedded-query-semantics.patch'
)
const cacheRoot = os.tmpdir()
const preloadPath = path.join(repositoryRoot, 'src/preload/paperclipWorld.js')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')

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

function deferredCancellable() {
  let resolve
  let reject
  const response = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  let cancelCount = 0
  Object.defineProperty(response, 'cancel', {
    configurable: false,
    enumerable: false,
    value() {
      cancelCount += 1
    },
    writable: false
  })
  return Object.freeze({
    get cancelCount() {
      return cancelCount
    },
    reject,
    resolve,
    response
  })
}

async function flushMicrotasks() {
  await Promise.resolve()
  await Promise.resolve()
}

test('preserves upstream query semantics while cancellation and mutation drain stay authoritative', async () => {
  assert.equal(
    fs.existsSync(semanticsPatch),
    true,
    'T019 RED: 1016-embedded-query-semantics.patch is not implemented'
  )
  const patchStats = fs.lstatSync(semanticsPatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-query-semantics-'))
  const compiledRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-query-semantics-modules-'))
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
    const lockedTransportSource = read(scratchRoot, 'ui/src/embed/locked-operation-transport.ts')
    const liveUpdatesSource = read(scratchRoot, 'ui/src/context/LiveUpdatesProvider.tsx')

    assert.match(lockedTransportSource, /LockedRequestPromise/)
    assert.match(adapterSource, /request\.cancel\(\)/)
    assert.doesNotMatch(adapterSource, /setQueryData|invalidateQueries|inflightGets/)
    assert.match(clientSource, /const inflightGets = new Map/)
    assert.match(clientSource, /activeEntry\.controller\.abort\(\)/)
    assert.match(clientSource, /throw new ApiError/)
    assert.match(entrySource, /<EmbeddedTransportProvider transport=\{lockedTransport\}>/)
    assert.match(liveUpdatesSource, /queryClient\.invalidateQueries/)
    assert.match(liveUpdatesSource, /useEmbeddedTransport/)

    const adapterModulePath = path.join(compiledRoot, 'api-adapter.mjs')
    fs.writeFileSync(adapterModulePath, transpile(adapterSource, 'api-adapter.ts'))
    const adapterModule = await import(pathToFileURL(adapterModulePath).href)

    const pending = []
    const adapter = adapterModule.createEmbeddedApiAdapter(
      Object.freeze({
        request() {
          const request = deferredCancellable()
          pending.push(request)
          return request.response
        }
      })
    )

    const controller = new AbortController()
    const cancelledRequest = adapter.request({
      method: 'GET',
      path: '/companies',
      signal: controller.signal
    })
    controller.abort()
    await assert.rejects(cancelledRequest, { name: 'AbortError' })
    assert.equal(pending[0].cancelCount, 1, 'AbortSignal must emit the existing PortPacket cancel')

    const receipt = Object.freeze({ id: 'issue-1', label: 'Renamed task' })
    const mutation = adapter.request({
      body: { title: 'Renamed task' },
      method: 'PATCH',
      path: '/issues/issue-1'
    })
    pending[1].resolve(receipt)
    assert.equal(await mutation, receipt, 'mutation receipt must reach upstream cache handlers unchanged')
    assert.equal(pending[1].cancelCount, 0)

    const rewrittenClientSource = clientSource
      .replace(
        'import { getPageVisibility, getVisibilityHeaderValue } from "@/lib/page-visibility";',
        'const getPageVisibility = () => "visible"; const getVisibilityHeaderValue = (value) => value;'
      )
      .replace('from "@/embed/api-adapter";', 'from "./api-adapter.mjs";')
    const clientModulePath = path.join(compiledRoot, 'client.mjs')
    fs.writeFileSync(clientModulePath, transpile(rewrittenClientSource, 'client.ts'))
    const clientModule = await import(`${pathToFileURL(clientModulePath).href}?case=${Date.now()}`)
    const disposeAdapter = clientModule.installEmbeddedApiAdapter(adapter)
    try {
      const firstController = new AbortController()
      const secondController = new AbortController()
      const first = clientModule.api.get('/companies', { signal: firstController.signal })
      const second = clientModule.api.get('/companies', { signal: secondController.signal })
      assert.equal(pending.length, 3, 'identical GETs must share one embedded request')
      firstController.abort()
      await assert.rejects(first, { name: 'AbortError' })
      assert.equal(pending[2].cancelCount, 0, 'one coalesced caller cannot cancel the shared request')
      secondController.abort()
      await assert.rejects(second, { name: 'AbortError' })
      await flushMicrotasks()
      assert.equal(pending[2].cancelCount, 1, 'last caller cancellation must cancel the shared request')

      const conflict = clientModule.api.patch('/issues/issue-1', { title: 'conflict' })
      pending[3].reject(Object.assign(new Error('conflict'), {
        body: { error: 'Task changed elsewhere' },
        status: 409
      }))
      await assert.rejects(
        conflict,
        (error) =>
          error instanceof clientModule.ApiError &&
          error.status === 409 &&
          error.message === 'Task changed elsewhere'
      )
    } finally {
      disposeAdapter()
    }

    const preloadSource = fs.readFileSync(preloadPath, 'utf8')
    assert.match(preloadSource, /Object\.defineProperty\(request\.promise, 'cancel'/)
    assert.match(preloadSource, /cancelRequest\(request\)/)

    const mainSource = fs.readFileSync(mainPath, 'utf8')
    assert.match(mainSource, /function resolvePaperclipMutationBarrier\(/)
    assert.match(mainSource, /mutationBarrier: resolvePaperclipMutationBarrier\(\)/)
    assert.match(mainSource, /mutationBarrier\.runMain\(descriptor\.operationId/)
    assert.match(mainSource, /mutatingBarrier: resolvePaperclipMutationBarrier\(\)/)
  } finally {
    fs.rmSync(compiledRoot, { force: true, recursive: true })
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
