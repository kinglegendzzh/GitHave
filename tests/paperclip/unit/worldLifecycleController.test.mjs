import assert from 'node:assert/strict'
import test from 'node:test'

import {
  EMBEDDED_VIEWS,
  PaperclipWorldController,
  PaperclipWorldControllerError
} from '../../../src/main/paperclip/PaperclipWorldController.js'

const runtimeManifest = Object.freeze({
  lifecycleVersion: 1,
  uiIife: Object.freeze({ sha256: 'a'.repeat(64) })
})

function createFixture({
  readinessGate = null,
  readyReceipt = {
    companyId: 'company-default',
    projectId: 'project-default',
    state: 'ready'
  }
} = {}) {
  const calls = []
  const manager = {
    async ensureReady() {
      calls.push(['ensureReady'])
      if (readinessGate !== null) await readinessGate
      return readyReceipt
    }
  }
  const worldSession = {
    async ensureInjected(manifest) {
      calls.push(['ensureInjected', manifest])
      return { generation: 4 }
    },
    async mount(payload) {
      calls.push(['mount', payload])
      return { mounted: true }
    },
    async navigate(payload) {
      calls.push(['navigate', payload])
      return { navigated: true }
    },
    async setTheme(payload) {
      calls.push(['setTheme', payload])
      return { applied: true }
    },
    async setLocale(payload) {
      calls.push(['setLocale', payload])
      return { applied: true }
    },
    async dispose(payload) {
      calls.push(['dispose', payload])
      return { disposed: true }
    },
    async release() {
      calls.push(['release'])
    }
  }
  const controller = new PaperclipWorldController({ manager, runtimeManifest, worldSession })
  return { calls, controller }
}

function location(view, revision, entityIds = {}) {
  return { entityIds, revision, view }
}

function mountInput(instanceId = 'paperclip-instance-a', revision = 1) {
  return {
    initialLocation: location('tasks', revision, { companyId: 'company-a' }),
    instanceId,
    portalId: `${instanceId}-portal`,
    revision,
    rootId: `${instanceId}-root`,
    theme: 'dark'
  }
}

test('ensures Manager and the verified IIFE before one closed mount', async () => {
  assert.deepEqual(EMBEDDED_VIEWS, [
    'tasks',
    'agents',
    'skills',
    'approvals',
    'costs',
    'activity',
    'project',
    'settings'
  ])
  const { calls, controller } = createFixture()
  assert.deepEqual(await controller.mount(mountInput()), {
    generation: 4,
    instanceId: 'paperclip-instance-a',
    mounted: true,
    revision: 1
  })
  assert.deepEqual(
    calls.map(([name]) => name),
    ['ensureReady', 'ensureInjected', 'mount']
  )
  assert.equal(calls[1][1], runtimeManifest)
  assert.equal(Object.isFrozen(calls[2][1]), true)
  assert.equal(Object.isFrozen(calls[2][1].initialLocation), true)
  assert.equal(Object.isFrozen(calls[2][1].initialLocation.entityIds), true)
})

test('reports bounded controller readiness stages before lifecycle mount', async () => {
  const originalInfo = console.info
  const observations = []
  console.info = (...args) => observations.push(args)
  try {
    const { controller } = createFixture()
    await controller.mount(mountInput())

    const snapshots = observations
      .filter(([label]) => label === '[PaperclipWorldControllerDiagnostics]')
      .map(([, value]) => JSON.parse(value))
    assert.deepEqual(
      snapshots.map(({ stage }) => stage),
      ['manager-ready-start', 'manager-ready-complete', 'world-ready-start', 'world-ready-complete']
    )
    assert.deepEqual(
      snapshots.map((snapshot) => Object.keys(snapshot).sort()),
      snapshots.map(() => ['code', 'stage'])
    )
    assert.equal(snapshots.every(({ code }) => code === ''), true)
  } finally {
    console.info = originalInfo
  }
})

test('uses only managed bootstrap company and project IDs for the initial mount', async () => {
  const { calls, controller } = createFixture()
  await controller.mount({
    ...mountInput(),
    initialLocation: location('tasks', 1)
  })
  assert.deepEqual(calls.find(([name]) => name === 'mount')[1].initialLocation.entityIds, {
    companyId: 'company-default',
    projectId: 'project-default'
  })

  const explicit = createFixture()
  await explicit.controller.mount({
    ...mountInput('paperclip-instance-explicit'),
    initialLocation: location('tasks', 1, {
      companyId: 'company-explicit',
      projectId: 'project-explicit'
    })
  })
  assert.deepEqual(explicit.calls.find(([name]) => name === 'mount')[1].initialLocation.entityIds, {
    companyId: 'company-default',
    projectId: 'project-default'
  })
})

test('enforces monotonically increasing revision for navigate, theme, and locale', async () => {
  const { calls, controller } = createFixture()
  await controller.mount(mountInput())

  assert.deepEqual(
    await controller.navigate({
      instanceId: 'paperclip-instance-a',
      location: location('project', 2, {
        companyId: 'company-a',
        projectId: 'project-a',
        issueId: 'issue-a'
      }),
      revision: 2
    }),
    { instanceId: 'paperclip-instance-a', navigated: true, revision: 2 }
  )
  assert.deepEqual(
    await controller.setTheme({
      instanceId: 'paperclip-instance-a',
      revision: 3,
      theme: 'light'
    }),
    { applied: true, instanceId: 'paperclip-instance-a', revision: 3 }
  )
  assert.deepEqual(
    await controller.setLocale({
      instanceId: 'paperclip-instance-a',
      locale: 'zh-CN',
      revision: 4
    }),
    { applied: true, instanceId: 'paperclip-instance-a', revision: 4 }
  )
  for (const input of [
    {
      instanceId: 'paperclip-instance-a',
      location: location('agents', 3),
      revision: 3
    },
    {
      instanceId: 'paperclip-instance-a',
      location: location('agents', 2),
      revision: 2
    }
  ]) {
    await assert.rejects(
      controller.navigate(input),
      (error) => error instanceof PaperclipWorldControllerError && error.code === 'STALE_REVISION'
    )
  }
  assert.deepEqual(
    calls.map(([name]) => name),
    ['ensureReady', 'ensureInjected', 'mount', 'navigate', 'setTheme', 'setLocale']
  )
})

test('serializes the single upstream App root and permits remount only after dispose', async () => {
  const { calls, controller } = createFixture()
  await controller.mount(mountInput('paperclip-instance-a', 1))
  await assert.rejects(
    controller.mount(mountInput('paperclip-instance-b', 7)),
    (error) =>
      error instanceof PaperclipWorldControllerError && error.code === 'INVALID_LIFECYCLE'
  )
  assert.equal(calls.filter(([name]) => name === 'ensureReady').length, 1)
  assert.equal(calls.filter(([name]) => name === 'ensureInjected').length, 1)
  assert.equal(calls.filter(([name]) => name === 'mount').length, 1)

  assert.deepEqual(await controller.dispose({ instanceId: 'paperclip-instance-a', revision: 2 }), {
    disposed: true,
    instanceId: 'paperclip-instance-a',
    released: true,
    revision: 2
  })
  assert.equal(calls.filter(([name]) => name === 'release').length, 1)

  assert.deepEqual(await controller.mount(mountInput('paperclip-instance-b', 7)), {
    generation: 4,
    instanceId: 'paperclip-instance-b',
    mounted: true,
    revision: 7
  })
  assert.deepEqual(await controller.dispose({ instanceId: 'paperclip-instance-b', revision: 8 }), {
    disposed: true,
    instanceId: 'paperclip-instance-b',
    released: true,
    revision: 8
  })
  assert.equal(calls.filter(([name]) => name === 'release').length, 2)
  await assert.rejects(
    controller.navigate({
      instanceId: 'paperclip-instance-a',
      location: location('tasks', 3),
      revision: 3
    }),
    (error) => error?.code === 'UNKNOWN_INSTANCE'
  )
})

test('reserves the single upstream App root before asynchronous readiness', async () => {
  let releaseReadiness
  const readinessGate = new Promise((resolve) => {
    releaseReadiness = resolve
  })
  const { calls, controller } = createFixture({ readinessGate })

  const firstMount = controller.mount(mountInput('paperclip-instance-a', 1))
  await Promise.resolve()
  const secondMount = controller.mount(mountInput('paperclip-instance-b', 1))
  releaseReadiness()

  await assert.rejects(
    secondMount,
    (error) =>
      error instanceof PaperclipWorldControllerError && error.code === 'INVALID_LIFECYCLE'
  )
  await firstMount
  assert.equal(calls.filter(([name]) => name === 'mount').length, 1)
})

test('rejects routes, URLs, paths, commands, operations, open fields, and bad IDs', async () => {
  const { calls, controller } = createFixture()
  const invalidMounts = [
    { ...mountInput(), route: '/companies/a/issues?tab=1#x' },
    { ...mountInput(), url: 'https://paperclip.example.test' },
    { ...mountInput(), command: 'open /tmp/secret' },
    { ...mountInput(), operationId: 'paperclip.embedded.issues.update.v2' },
    { ...mountInput(), rootId: '../renderer-root' },
    { ...mountInput(), portalId: 'file:///tmp/portal' },
    { ...mountInput(), theme: 'custom-css' },
    { ...mountInput(), initialLocation: location('plugins', 1) },
    {
      ...mountInput(),
      initialLocation: location('tasks', 1, { companyId: 'company-a', path: '/tmp' })
    },
    { ...mountInput(), initialLocation: { route: '/tasks', revision: 1, view: 'tasks' } }
  ]

  for (const input of invalidMounts) {
    await assert.rejects(
      controller.mount(input),
      (error) =>
        error instanceof PaperclipWorldControllerError && error.code === 'INVALID_LIFECYCLE'
    )
  }
  assert.deepEqual(calls, [])
})
