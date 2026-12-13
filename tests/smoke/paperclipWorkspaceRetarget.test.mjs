import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { babelParse, parse } from '@vue/compiler-sfc'
import { computed, nextTick, watch } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const source = (file) =>
  fs.readFileSync(new URL('../../src/renderer/src/' + file, import.meta.url), 'utf8')
const script = (file) => {
  const { descriptor } = parse(source(file))
  return (descriptor.script ?? descriptor.scriptSetup).content
}
const layout = script('components/MainLayout.vue')
const root = babelParse(layout, { sourceType: 'module' }).program.body.find(
  (node) => node.type === 'ExportDefaultDeclaration'
).declaration
const select = (section, names) =>
  root.properties
    .find((node) => node.key.name === section)
    .value.properties.filter((node) => names.includes(node.key.name))
    .map((node) => layout.slice(node.start, node.end))
    .join(',\n')
const methods = select('methods', [
  'openWorkspace',
  'resumeWorkspacePage',
  'openTab',
  'switchToTab',
  'navigatePlanTab',
  'goBackCurrentTab',
  'goForwardCurrentTab',
  'closeTab'
])
const workspace = source('views3/workspace/workspace.js')
const target = babelParse(workspace, { sourceType: 'module' }).program.body.find(
  (node) => node.declaration?.id?.name === 'workspaceTarget'
).declaration
const actions = vm.runInNewContext(
  workspace.slice(target.start, target.end) +
    '\n;({' +
    methods +
    ',' +
    select('watch', ['$route']) +
    '})'
)
const fileBrowser = script('views3/FileBrowser.vue')
const reader = fileBrowser.slice(
  fileBrowser.indexOf('const readingRepo = computed'),
  fileBrowser.indexOf('function goToReaderLine')
)
const pathFor = (id) => '/paperclip?mode=canvas&step=plan&repoId=' + id
const makeTab = (id, to) => ({ id, to, history: { stack: [to], index: 0 } })

async function fixture(t, initial = '/finder') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['finder', 'paperclip', 'start'].map((name) => ({
      name,
      path: '/' + name,
      component: {}
    }))
  })
  await router.push(initial)
  const { $route: recordHistory, ...methods } = actions
  const plan = makeTab('paperclip', pathFor('a'))
  const other = makeTab(1, '/finder')
  const active = initial === '/finder' ? other : plan
  const ctx = {
    ...methods,
    $router: router,
    get $route() {
      return router.currentRoute.value
    },
    openTabs: [plan, other],
    activeTabIndex: active === other ? 1 : 0,
    lastNavigatedTabId: active.id,
    planNavigationId: 0,
    tabIdCounter: 1,
    projects: {
      status: 'ready',
      selectedId: 'a',
      repos: ['a', 'b', 'c'].map((id) => ({ id, path: '/repo/' + id })),
      get selected() {
        return this.repos.find((repo) => repo.id === this.selectedId)
      }
    },
    workspaceTools: [
      { id: 'paperclip', to: '/paperclip', title: 'Agent' },
      { to: '/start', title: 'Start' }
    ],
    buildTabTitleFromRoute: (route) => route.name,
    buildTabTitleKeyFromRoute: (route) => route.name,
    saveNavigationToHistory() {},
    refreshWorkspace() {},
    clearTabState() {},
    onTabOperationComplete() {},
    debouncedSaveTabSession() {}
  }
  t.after(watch(router.currentRoute, recordHistory.bind(ctx)))
  const read = (value, resourceSessionId) =>
    vm.runInNewContext(reader + '\nopenReadingPlan()', {
      computed,
      newRootPath: { value },
      props: { resourceSessionId },
      desk: { state: ctx.projects, open: ctx.openWorkspace.bind(ctx) }
    })
  return { ctx, plan, other, router, read }
}

test('reader selects B in the existing plan tab without rewriting its own history', async (t) => {
  const { ctx, plan, other, router, read } = await fixture(t)
  await read('/repo/unknown')
  await read('/repo/b', 'restricted-session')
  assert.equal(ctx.$route.fullPath, '/finder')
  const unblock = router.beforeEach(() => false)
  await read('/repo/b')
  assert.equal(ctx.openTabs[ctx.activeTabIndex], other)
  assert.equal(ctx.projects.selectedId, 'a')
  assert.equal(plan.to, pathFor('a'))
  unblock()
  await read('/repo/b')
  await nextTick()
  assert.equal(ctx.$route.fullPath, pathFor('b'))
  assert.equal(ctx.projects.selectedId, 'b')
  assert.equal(ctx.openTabs[ctx.activeTabIndex], plan)
  assert.equal(ctx.openTabs.length, 2)
  assert.equal(plan.to, pathFor('b'))
  assert.deepEqual(plan.history, { stack: [pathFor('a'), pathFor('b')], index: 1 })
  assert.deepEqual(other, makeTab(1, '/finder'))
})

test('workspace targets the selected repository and the plain rail resumes that entry', async (t) => {
  const { ctx, plan } = await fixture(t, pathFor('a'))
  ctx.projects.selectedId = 'b'
  await ctx.openWorkspace('/paperclip')
  await ctx.openWorkspace('/paperclip', undefined, true)
  await ctx.openTab(ctx.workspaceTools[0])
  assert.equal(ctx.$route.fullPath, pathFor('b'))
  assert.equal(ctx.openTabs.length, 2)
  assert.equal(plan.history.stack.length, 2)
  await ctx.goBackCurrentTab()
  assert.equal(ctx.$route.fullPath, pathFor('a'))
  await ctx.goForwardCurrentTab()
  assert.equal(ctx.$route.fullPath, pathFor('b'))
  await ctx.goBackCurrentTab()
  await ctx.openWorkspace('/paperclip', ctx.projects.repos[2])
  assert.deepEqual(plan.history, { stack: [pathFor('a'), pathFor('c')], index: 1 })
})

test('cancelled navigation preserves active tab, selection and history for every plan exit', async (t) => {
  const { ctx, router, read } = await fixture(t, pathFor('a'))
  const snapshot = () =>
    JSON.stringify([
      ctx.$route.fullPath,
      ctx.openTabs,
      ctx.activeTabIndex,
      ctx.lastNavigatedTabId,
      ctx.tabIdCounter,
      ctx.projects.selectedId
    ])
  const before = snapshot()
  const unblock = router.beforeEach(() => false)
  await read('/repo/b')
  await ctx.openWorkspace('/paperclip', ctx.projects.repos[1])
  await ctx.resumeWorkspacePage(1)
  await ctx.openWorkspace('/start')
  await ctx.closeTab(0)
  assert.equal(snapshot(), before)
  unblock()
  await read('/repo/b')
  const after = snapshot()
  router.beforeEach(() => false)
  await ctx.goBackCurrentTab()
  assert.equal(snapshot(), after)
})

test('a superseded request cannot retarget the plan after the new selection', async (t) => {
  const { ctx, router, read, plan } = await fixture(t)
  let release, notify
  const pending = new Promise((resolve) => {
    release = resolve
  })
  const entered = new Promise((resolve) => {
    notify = resolve
  })
  router.beforeEach(async (to) => {
    if (to.query.repoId === 'b') {
      notify()
      await pending
    }
  })
  const first = read('/repo/b')
  await entered
  await read('/repo/c')
  release()
  await first
  assert.equal(ctx.$route.fullPath, pathFor('c'))
  assert.equal(ctx.projects.selectedId, 'c')
  assert.deepEqual(plan.history.stack, [pathFor('a'), pathFor('c')])
})

test('the first plan tab is created and closed only after a successful route change', async (t) => {
  const { ctx, other, router, read } = await fixture(t)
  ctx.openTabs = [other]
  ctx.activeTabIndex = 0
  const unblock = router.beforeEach(() => false)
  await read('/repo/b')
  assert.deepEqual(ctx.openTabs, [other])
  unblock()
  await read('/repo/b')
  assert.equal(ctx.openTabs[1].id, 'paperclip')
  assert.equal(ctx.openTabs[1].to, pathFor('b'))
  assert.equal(ctx.activeTabIndex, 1)
  await ctx.closeTab(1)
  assert.deepEqual(ctx.openTabs, [other])
  assert.equal(ctx.activeTabIndex, 0)
  assert.equal(ctx.$route.fullPath, '/finder')
})
