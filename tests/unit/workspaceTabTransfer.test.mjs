import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const {
  WorkspaceTabTransferBroker,
  normalizeWorkspaceRoute,
  normalizeWorkspaceTabDescriptor
} = require(path.join(
  repositoryRoot,
  'src/main/security/WorkspaceTabTransferBroker.js'
))

function descriptor(overrides = {}) {
  return {
    route: '/finder/project%2Fsrc?rootPath=%2Ftmp%2Fproject',
    title: '代码视窗',
    titleKey: 'layout.menu.finder',
    titleSuffix: 'project',
    icon: 'mdi-code-block-tags',
    closable: true,
    history: {
      stack: ['/start', '/finder/project%2Fsrc?rootPath=%2Ftmp%2Fproject'],
      index: 1
    },
    sessionBound: false,
    ...overrides
  }
}

test('normalizes only registered GitHave workspace routes', () => {
  assert.equal(normalizeWorkspaceRoute('/start'), '/start')
  assert.equal(
    normalizeWorkspaceRoute('/finder/project%2Fsrc?rootPath=%2Ftmp%2Fproject'),
    '/finder/project%2Fsrc?rootPath=%2Ftmp%2Fproject'
  )
  assert.equal(normalizeWorkspaceRoute('/commits/history?repo=42'), '/commits/history?repo=42')

  for (const route of [
    'https://example.com/#/start',
    '//example.com/start',
    '/unknown',
    '/finder/../../model',
    '/start#javascript:alert(1)',
    '/paperclip\u0000',
    ''
  ]) {
    assert.throws(() => normalizeWorkspaceRoute(route), { code: 'INVALID_ROUTE' })
  }
})

test('normalizes a closed descriptor and rejects private session tabs', () => {
  assert.deepEqual(normalizeWorkspaceTabDescriptor(descriptor()), {
    route: '/finder/project%2Fsrc?rootPath=%2Ftmp%2Fproject',
    title: '代码视窗',
    titleKey: 'layout.menu.finder',
    titleSuffix: 'project',
    icon: 'mdi-code-block-tags',
    closable: true,
    history: {
      stack: ['/start', '/finder/project%2Fsrc?rootPath=%2Ftmp%2Fproject'],
      index: 1
    }
  })

  assert.throws(
    () => normalizeWorkspaceTabDescriptor(descriptor({ sessionBound: true })),
    { code: 'SESSION_BOUND_TAB' }
  )
  assert.throws(
    () => normalizeWorkspaceTabDescriptor({ ...descriptor(), arbitraryUrl: 'file:///tmp' }),
    { code: 'INVALID_DESCRIPTOR' }
  )
  assert.throws(
    () => normalizeWorkspaceTabDescriptor(descriptor({ title: 'x'.repeat(121) })),
    { code: 'INVALID_DESCRIPTOR' }
  )
  assert.throws(
    () => normalizeWorkspaceTabDescriptor(descriptor({ title: null })),
    { code: 'INVALID_DESCRIPTOR' }
  )
})

test('keeps a transfer until the target acknowledges insertion', () => {
  let now = 1_000
  let sequence = 0
  const broker = new WorkspaceTabTransferBroker({
    now: () => now,
    randomId: () => `transfer-${++sequence}`,
    ttlMs: 10_000
  })

  const begun = broker.begin({ descriptor: descriptor(), sourceWebContentsId: 11 })
  assert.deepEqual(begun, { ok: true, transferId: 'transfer-1', expiresAt: 11_000 })

  const claimed = broker.claim({ transferId: begun.transferId, targetWebContentsId: 22 })
  assert.equal(claimed.ok, true)
  assert.equal(claimed.descriptor.route, descriptor().route)
  assert.deepEqual(broker.cancel({ transferId: begun.transferId, sourceWebContentsId: 11 }), {
    ok: false,
    error: 'TRANSFER_ALREADY_CLAIMED'
  })

  const receipt = broker.acknowledge({
    transferId: begun.transferId,
    targetWebContentsId: 22
  })
  assert.deepEqual(receipt, {
    ok: true,
    transferId: 'transfer-1',
    sourceWebContentsId: 11
  })
  assert.deepEqual(broker.claim({ transferId: begun.transferId, targetWebContentsId: 33 }), {
    ok: false,
    error: 'TRANSFER_NOT_FOUND'
  })
})

test('single-claims transfers, guards sender identity, and expires safely', () => {
  let now = 5_000
  const broker = new WorkspaceTabTransferBroker({
    now: () => now,
    randomId: () => 'transfer-expiring',
    ttlMs: 500
  })
  const begun = broker.begin({ descriptor: descriptor(), sourceWebContentsId: 7 })

  assert.deepEqual(
    broker.prepareDetach({ transferId: begun.transferId, sourceWebContentsId: 8 }),
    { ok: false, error: 'UNTRUSTED_SENDER' }
  )
  assert.equal(
    broker.prepareDetach({ transferId: begun.transferId, sourceWebContentsId: 7 }).ok,
    true
  )
  assert.deepEqual(
    broker.claim({ transferId: begun.transferId, targetWebContentsId: 7 }),
    { ok: false, error: 'UNTRUSTED_SENDER' }
  )

  now = 5_501
  assert.deepEqual(broker.claim({ transferId: begun.transferId, targetWebContentsId: 9 }), {
    ok: false,
    error: 'TRANSFER_EXPIRED'
  })
})

test('window disposal invalidates transfers without completing the source tab', () => {
  let sequence = 0
  const broker = new WorkspaceTabTransferBroker({ randomId: () => `dispose-${++sequence}` })
  const fromSource = broker.begin({ descriptor: descriptor(), sourceWebContentsId: 41 })
  const toTarget = broker.begin({ descriptor: descriptor(), sourceWebContentsId: 42 })
  broker.claim({ transferId: toTarget.transferId, targetWebContentsId: 41 })

  assert.equal(broker.disposeWebContents(41), 2)
  assert.deepEqual(broker.claim({ transferId: fromSource.transferId, targetWebContentsId: 51 }), {
    ok: false,
    error: 'TRANSFER_NOT_FOUND'
  })
  assert.deepEqual(
    broker.acknowledge({ transferId: toTarget.transferId, targetWebContentsId: 41 }),
    { ok: false, error: 'TRANSFER_NOT_FOUND' }
  )
})
