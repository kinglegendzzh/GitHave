import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const acorn = require('acorn')
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const mainPath = path.join(repositoryRoot, 'src/main/index.js')
const controllerPath = path.join(
  repositoryRoot,
  'src/main/paperclip/PaperclipWorldController.js'
)
const mainSource = fs.readFileSync(mainPath, 'utf8')
const controllerSource = fs.readFileSync(controllerPath, 'utf8')

assert.match(
  mainSource,
  /import\s*\{\s*bootstrapRepository\s*\}\s*from\s*['"]\.\/paperclip\/bootstrapRepository\.js['"]/,
  'P4-11 RED: src/main/index.js must implement the adjacent repository bootstrap wiring'
)
assert.match(
  mainSource,
  /import\s*\{\s*createPackagedHostE2ESeeder\s*,\s*readPackagedHostE2EControl\s*\}\s*from\s*['"]\.\/paperclip\/PackagedHostE2EControl\.js['"]/,
  'P7-12B requires the Main-only inherited-FD E2E seed wiring'
)

const mainAst = acorn.parse(mainSource, { ecmaVersion: 'latest', sourceType: 'module' })
const controllerAst = acorn.parse(controllerSource, {
  ecmaVersion: 'latest',
  sourceType: 'module'
})

function walk(value, visitor) {
  if (Array.isArray(value)) {
    for (const entry of value) walk(entry, visitor)
    return
  }
  if (value === null || typeof value !== 'object') return
  visitor(value)
  for (const child of Object.values(value)) walk(child, visitor)
}

function functionSource(ast, source, name) {
  let match = null
  walk(ast, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) match = node
  })
  assert.ok(match, `missing function ${name}`)
  return source.slice(match.start, match.end)
}

function methodSource(ast, source, className, methodName) {
  const declaration = ast.body.find(
    (node) => node.type === 'ExportNamedDeclaration' && node.declaration?.id?.name === className
  )?.declaration
  assert.ok(declaration, `missing class ${className}`)
  const method = declaration.body.body.find(
    (node) => node.type === 'MethodDefinition' && node.key?.name === methodName
  )
  assert.ok(method, `missing ${className}.${methodName}`)
  return source.slice(method.value.start, method.value.end)
}

test('keeps repository authority in Main and persists only the versioned binding store', () => {
  assert.match(
    mainSource,
    /import\s*\{\s*RepoProjectBindingStore\s*\}\s*from\s*['"]\.\/paperclip\/RepoProjectBindingStore\.js['"]/
  )
  const source = functionSource(mainAst, mainSource, 'createPaperclipBootstrapManager')
  assert.match(source, /RepoProjectBindingStore\.open\s*\(\s*\{\s*filePath\s*:/s)
  assert.match(source, /app\.getPath\s*\(\s*['"]userData['"]\s*\)/)
  assert.match(source, /repositoryLookup\.getActiveRepoId\s*\(\s*\)/)
  assert.match(source, /repositoryLookup\.listAvailableRepoIds\s*\(\s*\)/)
  assert.match(source, /bootstrapReceipt\?\.repoId\s*===\s*repoId/)
  assert.match(source, /bootstrapReceipt\s*=\s*result/)
  assert.match(source, /bootstrapRepository\s*\(\s*\{\s*repoId\s*\}\s*,/s)
  assert.match(source, /for\s*\(\s*const\s+candidateRepoId\s+of\s+availableRepoIds\s*\)/)
  assert.match(source, /bootstrapRepository\s*\(\s*\{\s*repoId:\s*candidateRepoId\s*\}\s*,/s)
  assert.match(source, /bindingStore\s*,[\s\S]*paperclipAdmin\s*,[\s\S]*repositoryLookup/s)
  assert.doesNotMatch(
    source,
    /renderer|ipcMain|event\.sender|root\s*:|remoteFingerprint\s*:|workspaceStrategy\s*:/
  )
})

test('orders route mount behind Sidecar readiness and repository binding', async () => {
  const source = functionSource(mainAst, mainSource, 'createPaperclipBootstrapManager')
  const bootstrap = functionSource(mainAst, mainSource, 'bootstrapActiveRepository')
  const readyIndex = source.indexOf('const readyStatus = await manager.ensureReady()')
  const repoIndex = source.indexOf('await repositoryLookup.getActiveRepoId()')
  const bootstrapCallIndex = source.indexOf('await bootstrapActiveRepository(repoId)')
  const bindingIndex = bootstrap.indexOf('await bootstrapRepository(')
  const repositoryListIndex = bootstrap.indexOf('await repositoryLookup.listAvailableRepoIds()')
  const resultIndex = bootstrap.indexOf('return await activePromise')
  assert.ok(readyIndex >= 0, 'Sidecar readiness must be awaited')
  assert.ok(repoIndex > readyIndex, 'Main-owned repository lookup must follow readiness')
  assert.ok(bootstrapCallIndex > repoIndex, 'binding must follow Main-owned repository lookup')
  assert.ok(bindingIndex >= 0, 'active repository binding must be awaited')
  assert.ok(repositoryListIndex > bindingIndex, 'secondary repository discovery must follow the active binding')
  assert.ok(resultIndex > bindingIndex, 'ready status must not escape before binding succeeds')

  const attach = functionSource(mainAst, mainSource, 'attachPaperclipWorldRuntime')
  const resolve = functionSource(mainAst, mainSource, 'resolvePaperclipBootstrapManager')
  assert.match(resolve, /if \(paperclipBootstrapManager !== null\) return paperclipBootstrapManager/)
  assert.match(resolve, /paperclipBootstrapManager = createPaperclipBootstrapManager\(resolved, \{/)
  assert.match(
    resolve,
    /const instance = await ensurePaperclipManagerReady\(\s*resolved\.managerReceipt,\s*resolved\.managerDriver\s*\)\s*return instance\.getStatus\(\)/
  )
  let managerFactories = 0
  walk(mainAst, (node) => {
    if (node.type === 'CallExpression' && node.callee.name === 'createPaperclipBootstrapManager') {
      managerFactories++
    }
  })
  assert.equal(managerFactories, 1, 'the Main-owned resolver is the sole bootstrap manager factory')
  assert.match(
    attach,
    /const\s+bootstrapManager\s*=\s*resolvePaperclipBootstrapManager\s*\(\s*resolved\s*\)/
  )
  assert.match(
    functionSource(mainAst, mainSource, 'resolveAgentWorkflowMainService'),
    /const bootstrapManager = resolvePaperclipBootstrapManager\(resolved\)\s*return createPaperclipWorkflowGateway\(\{\s*bootstrapManager,/
  )
  assert.match(
    functionSource(mainAst, mainSource, 'resolveAgentGraphMainService'),
    /createPaperclipGraphGateway\(\{\s*bootstrapManager: resolvePaperclipBootstrapManager\(resolved\),/
  )
  assert.match(
    functionSource(mainAst, mainSource, 'stopPaperclipManagerForExit'),
    /await manager\.stop\(\)[\s\S]*paperclipBootstrapManager = null/
  )
  assert.match(attach, /createPaperclipTransportBackend\s*\(\s*\{[\s\S]*manager:\s*bootstrapManager/s)
  assert.match(
    attach,
    /createPaperclipLifecycleOwner\s*\(\s*bootstrapManager\s*,\s*runtimeOwner\s*,\s*runtimeManifest\s*\)/
  )

  const mount = methodSource(
    controllerAst,
    controllerSource,
    'PaperclipWorldController',
    'mount'
  )
  const controllerReady = mount.indexOf('await this.#ensureInjected()')
  const worldMount = mount.indexOf('await this.#worldSession.mount(mountedPayload)')
  assert.ok(controllerReady >= 0 && worldMount > controllerReady)
  await verifySharedRepositoryBinding()
})

// Run the real resolver and factory with isolated storage and Sidecar boundaries.
async function verifySharedRepositoryBinding() {
  const receipt = {}
  const driver = {}
  const store = {}
  const events = []
  const resolved = {
    managerReceipt: receipt,
    managerDriver: driver,
    repositoryLookup: {
      async getActiveRepoId() {
        events.push('lookup')
        return 'b'
      },
      async listAvailableRepoIds() {
        return []
      }
    },
    paperclipAdmin: {},
    packagedHostE2ESeeder: {
      async seed() {
        events.push('seed')
      }
    }
  }
  const resolve = vm.runInNewContext(
    [
      'let paperclipBootstrapManager = null',
      functionSource(mainAst, mainSource, 'createPaperclipBootstrapManager'),
      functionSource(mainAst, mainSource, 'resolvePaperclipBootstrapManager'),
      'resolvePaperclipBootstrapManager'
    ].join('\n'),
    {
      path,
      app: { getPath: () => '/fixture' },
      fs: { mkdirSync() {} },
      RepoProjectBindingStore: {
        open() {
          events.push('store')
          return store
        }
      },
      async ensurePaperclipManagerReady(actualReceipt, actualDriver) {
        assert.equal(actualReceipt, receipt)
        assert.equal(actualDriver, driver)
        await Promise.resolve()
        events.push('ready')
        return { getStatus: () => ({ state: 'ready' }) }
      },
      async bootstrapRepository({ repoId }, deps) {
        assert.equal(deps.bindingStore, store)
        assert.equal(deps.repositoryLookup, resolved.repositoryLookup)
        assert.equal(deps.paperclipAdmin, resolved.paperclipAdmin)
        events.push('bind:' + repoId)
        if (repoId === 'blocked') return { status: 'confirmation-required' }
        return { repoId, status: 'ready', companyId: 'company', projectId: 'project-' + repoId }
      }
    }
  )
  const first = resolve(resolved)
  const second = resolve(resolved)
  assert.equal(first, second)
  assert.equal((await first.ensureRepository('a')).repoId, 'a')
  const ready = await second.ensureReady()
  assert.deepEqual({ ...ready }, { state: 'ready', companyId: 'company', projectId: 'project-b' })
  assert.ok(Object.isFrozen(ready))
  assert.equal((await first.ensureRepository('b')).projectId, 'project-b')
  assert.deepEqual(events, ['ready', 'store', 'bind:a', 'seed', 'ready', 'lookup', 'bind:b', 'ready'])
  await assert.rejects(second.ensureRepository('blocked'), {
    code: 'PAPERCLIP_BINDING_CONFIRMATION_REQUIRED'
  })
  assert.equal((await first.ensureRepository('c')).projectId, 'project-c')
  assert.deepEqual(events.slice(8), ['ready', 'bind:blocked', 'ready', 'bind:c'])
}

test('returns a closed managed bootstrap receipt with only the bound IDs added', () => {
  const source = functionSource(mainAst, mainSource, 'createPaperclipBootstrapManager')
  assert.match(
    source,
    /return\s+Object\.freeze\s*\(\s*\{\s*\.\.\.readyStatus\s*,\s*companyId:\s*result\.companyId\s*,\s*projectId:\s*result\.projectId\s*\}\s*\)/s
  )
  assert.doesNotMatch(source, /repoId:\s*result\.repoId|workspaceStrategy:\s*result\.workspaceStrategy/)
})

test('keeps bootstrap failure local to the Paperclip tab and retryable', () => {
  const bootstrap = functionSource(mainAst, mainSource, 'createPaperclipBootstrapManager')
  assert.match(bootstrap, /result\.status\s*!==\s*['"]ready['"]/)
  assert.match(bootstrap, /error\.code\s*=\s*['"]PAPERCLIP_BINDING_CONFIRMATION_REQUIRED['"]/)
  assert.match(bootstrap, /bootstrapPromise\s*=\s*null/)
  assert.doesNotMatch(bootstrap, /app\.(?:quit|exit)|mainWindow|webContents\.(?:reload|close)/)

  const shell = functionSource(mainAst, mainSource, 'registerPaperclipLifecycleShell')
  assert.match(
    shell,
    /ipcMain\.handle\s*\(\s*['"]githave-paperclip-shell:mount['"][\s\S]*return\s+controller\.mount\s*\(\s*input\s*\)/s
  )
  assert.doesNotMatch(shell, /app\.(?:quit|exit)|mainWindow|webContents\.(?:reload|close)/)

  const registerWindow = functionSource(mainAst, mainSource, 'registerMainWindow')
  assert.doesNotMatch(registerWindow, /ensurePaperclipManagerReady|bootstrapRepository/)
})

test('consumes the private E2E control only after the real repository bootstrap', () => {
  assert.match(mainSource, /readPackagedHostE2EControl\s*\(\s*process\.argv\s*\)/)
  const prepare = functionSource(mainAst, mainSource, 'preparePaperclipWorldArtifact')
  assert.match(
    prepare,
    /createPackagedHostE2ESeeder\s*\(\s*\{[\s\S]*control:\s*packagedHostE2EControl[\s\S]*managerDriver[\s\S]*repositoryLookup:\s*services\.repositoryLookup[\s\S]*receiptPath:\s*path\.join\s*\(\s*app\.getPath\s*\(\s*['"]userData['"]\s*\)[\s\S]*packaged-e2e-seed\.json['"]/s
  )
  const bootstrap = functionSource(mainAst, mainSource, 'createPaperclipBootstrapManager')
  const bootstrapIndex = bootstrap.indexOf('await bootstrapRepository(')
  const readyCheckIndex = bootstrap.indexOf("result.status !== 'ready'")
  const seedIndex = bootstrap.indexOf('await packagedHostE2ESeeder.seed(result)')
  const returnIndex = bootstrap.indexOf('return result')
  assert.ok(bootstrapIndex >= 0)
  assert.ok(readyCheckIndex > bootstrapIndex)
  assert.ok(seedIndex > readyCheckIndex)
  assert.ok(returnIndex > seedIndex)
  assert.doesNotMatch(bootstrap, /ipcMain|webContents|renderer|process\.env/)
})
