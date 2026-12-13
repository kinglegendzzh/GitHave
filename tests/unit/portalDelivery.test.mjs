import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import * as tar from 'tar'
import { createPortalImports } from '../../src/main/lib/portalTransfer.js'

const github = 'https://github.com/org/project'
const branch = 'feature/a'
const source = (file) => fs.readFile(new URL('../../src/' + file, import.meta.url), 'utf8')

test('a cold link remains queued until both the primary page and workspace are ready', async () => {
  const main = await source('main/index.js')
  const preload = await source('preload/index.js')
  const ipcRenderer = new EventEmitter()
  const pendingDeepLinks = ['test']
  let url = ''
  const contents = {
    id: 1,
    isDestroyed: () => false,
    isLoadingMainFrame: () => false,
    getURL: () => url,
    send: (channel, item) => ipcRenderer.emit(channel, {}, item)
  }
  const context = vm.createContext({
    pendingDeepLinks,
    ipcRenderer,
    mainWindow: { isDestroyed: () => false, webContents: contents },
    parseDeepLink: () => ({ route: 'import', github, branch }),
    createWindowPolicyContext: () => ({}),
    classifyNavigation: () => ({ action: 'allow' }),
    portalImports: { issue: () => 'issued' },
    focusMainWindow() {}
  })
  vm.runInContext(
    main.slice(main.indexOf('function dispatchDeepLinks()'), main.indexOf('// 服务日志监听状态')),
    context
  )
  context.dispatchDeepLinks()
  assert.equal(pendingDeepLinks.length, 1)
  vm.runInContext(
    preload.slice(preload.indexOf('const pendingProtocol ='), preload.indexOf('const api = {')),
    context
  )
  url = 'file:///renderer/index.html'
  context.dispatchDeepLinks()
  assert.equal(pendingDeepLinks.length, 0)
  const events = []
  context.subscribeProtocol(() => assert.fail('not a workspace'), false)
  context.subscribeProtocol((item) => events.push(item.ticket), true)
  context.dispatchDeepLinks()
  assert.deepEqual(events, ['issued'])
})

test('a delayed choice of a matching copy retains the right request and branch', async () => {
  const code = await source('renderer/src/components/MainLayout.vue')
  const timers = []
  const listRepos = async () => ({
    status: 200,
    data: [1, 2, 3].map((id) => ({
      id,
      repo_url: github,
      branch: id === 1 ? 'main' : branch
    }))
  })
  const methods = code
    .slice(code.indexOf('    async confirmImportOperation()'), code.indexOf('    // 选择克隆目录'))
    .replaceAll("await import('../service/api')", '({ listRepos: mockList })')
  const component = vm.runInNewContext('({' + methods + '})', {
    setTimeout: (fn) => timers.push(fn),
    mockList: listRepos,
    console: { log() {}, error() {} }
  })
  const data = { github, branch, download: '/index', filename: 'file.tar.gz' }
  component.operationData = data
  await component.confirmImportOperation()
  timers.forEach((fn) => fn())
  assert.equal(component.operationData, data)
  assert.equal(component.repoSelectionDialog, true)
  assert.deepEqual(
    Array.from(component.duplicateRepos, (r) => r.id),
    [3, 2]
  )
  component.selectedRepo = component.duplicateRepos[1]
  let receipt
  component.downloadAndExtractIndex = async (repo, url) => {
    receipt = [repo.id, url]
  }
  await component.confirmRepoSelection()
  assert.deepEqual(receipt, [2, '/index'])
})

test('single-use tickets bind the sender, remote, branch and target checkout', async (t) => {
  const tmpdir = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-ticket-'))
  t.after(() => fs.rm(tmpdir, { recursive: true, force: true }))
  const root = path.join(tmpdir, 'checkout')
  await fs.mkdir(root)
  await fs.mkdir(path.join(tmpdir, '.gitgo'))
  await fs.writeFile(path.join(tmpdir, '.gitgo', 'info.json'), 'new')
  let current = branch
  const imports = createPortalImports({
    tmpdir,
    backups: () => path.join(tmpdir, 'backups'),
    readBranch: async () => current,
    lookup: async (repoId) => ({
      root,
      repoId,
      remoteFingerprint: createHash('sha256')
        .update(repoId === '1' ? github : 'other')
        .digest('hex')
    })
  })
  const issue = async () => {
    const id = imports.issue({ github, branch }, 5)
    await tar.create(
      { cwd: tmpdir, gzip: true, file: path.join(tmpdir, 'githave-' + id + '.tar.gz') },
      ['.gitgo']
    )
    return id
  }
  await assert.rejects(imports.install(await issue(), '2', 5), /来源/)
  current = 'main'
  await assert.rejects(imports.install(await issue(), '1', 5), /分支/)
  assert.deepEqual(await fs.readdir(root), [])
  current = branch
  const id = await issue()
  await assert.rejects(imports.install(id, '1', 6), /无效/)
  await imports.install(id, '1', 5)
  await assert.rejects(imports.install(id, '1', 5), /无效/)
  assert.equal(await fs.readFile(path.join(root, '.gitgo', 'info.json'), 'utf8'), 'new')
})
