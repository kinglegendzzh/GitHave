import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/HostResourceBroker.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P6-04E RED: HostResourceBroker.js must implement the adjacent GREEN resource broker'
)

const { HostResourceBroker, HostResourceBrokerError } = await import(
  pathToFileURL(implementationPath).href
)

const owner = Object.freeze({
  webContentsId: 41,
  frameRoutingId: 17,
  tabId: 'tab-1',
  instanceId: 'instance-1',
  generation: 3
})

function entityIds(extra = {}) {
  return {
    companyId: 'company-1',
    projectId: 'project-1',
    issueId: 'issue-1',
    workspaceId: 'workspace-1',
    ...extra
  }
}

function reviewDocument() {
  return {
    schemaVersion: 1,
    reviewId: 'review-1',
    consistency: 'live_unstable',
    workspaceRevision: 5,
    snapshot: null,
    diffDocument: {
      schemaVersion: 1,
      contentDigest: 'a'.repeat(64),
      provenance: { baseObjectId: null, headObjectId: 'head-1' },
      files: []
    },
    verificationPolicy: {
      policyId: 'policy-1',
      policyVersion: 1,
      policyDigest: 'b'.repeat(64),
      requirements: [
        { requirementId: 'requirement-1', commandId: 'command-1', trustedProducerId: 'producer-1' }
      ]
    },
    evidence: [],
    verificationStatus: 'unverified',
    observedAt: '2026-08-17T00:00:00.000Z'
  }
}

function createHarness() {
  let clock = 1000
  let nextId = 0
  let revision = 5
  const terminalCalls = []
  const fileCalls = []
  const reviewCalls = []
  const terminalListeners = new Map()
  const bindingQueries = []
  const broker = new HostResourceBroker({
    createId: () => `opaque-${++nextId}`,
    now: () => clock,
    resolveWorkspaceBinding: async (ids) => {
      bindingQueries.push(structuredClone(ids))
      return {
        ...ids,
        workspaceRevision: revision,
        authorityPath: '/private/worktree',
        terminalAuthority: { cwd: '/private/worktree', executable: '/bin/zsh' },
        fileAuthority: { root: '/private/worktree' },
        snapshotAuthority: { snapshotId: 'snapshot-private-1' }
      }
    },
    terminalProvider: {
      async open(binding) {
        terminalCalls.push({ method: 'open', binding })
        return { handleId: 'terminal-handle-1' }
      },
      async write(handle, data) {
        terminalCalls.push({ method: 'write', handle, data })
        return Buffer.byteLength(data, 'utf8')
      },
      async resize(handle, cols, rows) {
        terminalCalls.push({ method: 'resize', handle, cols, rows })
        return true
      },
      subscribe(handle, listener) {
        terminalListeners.set(handle.handleId, listener)
        return () => terminalListeners.delete(handle.handleId)
      },
      async close(handle) {
        terminalCalls.push({ method: 'close', handle })
        terminalListeners.delete(handle.handleId)
      }
    },
    fileProvider: {
      async list(binding, parentAuthority, cursor, limit) {
        fileCalls.push({ method: 'list', binding, parentAuthority, cursor, limit })
        return {
          entries: [
            {
              authority: { absolutePath: '/private/worktree/src/index.js' },
              displayName: 'index.js',
              displayRelativeName: 'src/index.js',
              kind: 'file',
              mimeType: 'text/javascript',
              size: 12
            }
          ],
          nextCursor: null
        }
      },
      async read(binding, authority, offset, limit) {
        fileCalls.push({ method: 'read', binding, authority, offset, limit })
        return {
          bytesBase64: 'YQ==',
          eof: true,
          contentDigest: 'c'.repeat(64)
        }
      }
    },
    reviewProvider: {
      async get(binding) {
        reviewCalls.push(binding)
        return reviewDocument()
      }
    }
  })
  return {
    broker,
    bindingQueries,
    fileCalls,
    reviewCalls,
    terminalCalls,
    terminalListeners,
    advance(ms) { clock += ms },
    setRevision(value) { revision = value }
  }
}

function issue(harness, intent, extras = {}) {
  const ids = entityIds(
    intent === 'file.readonly'
      ? { fileId: 'file-root-1' }
      : intent === 'review.open'
        ? { snapshotRequestId: 'snapshot-request-1' }
        : {}
  )
  return harness.broker.issueGrant({
    intent,
    owner,
    entityIds: ids,
    workspaceBinding: {
      ...ids,
      workspaceRevision: 5,
      authorityPath: '/private/worktree'
    },
    expiresAt: 5000,
    activation: intent === 'terminal.pending'
      ? { activationControlId: 'control-1', challengeId: 'challenge-1' }
      : null,
    ...extras
  })
}

function activationInput(launchGrantId, overrides = {}) {
  return {
    activationControlId: 'control-1',
    challengeId: 'challenge-1',
    clickNonce: 'click-1',
    generation: 3,
    instanceId: 'instance-1',
    method: 'host.openTerminal',
    requestPayload: entityIds(),
    sessionId: launchGrantId,
    ...overrides
  }
}

test('redeems a single-use bound grant into only an opaque resource session', async () => {
  for (const [intent, resourceKind] of [
    ['file.readonly', 'file'],
    ['review.open', 'review']
  ]) {
    const harness = createHarness()
    const launchGrantId = issue(harness, intent)
    const result = await harness.broker.redeemGrant({ launchGrantId, expectedIntent: intent }, owner)
    assert.deepEqual(result, { resourceSessionId: 'opaque-2', resourceKind })
    assert.doesNotMatch(JSON.stringify(result), /private|path|cwd|shell|command|token|env/i)
    await assert.rejects(
      harness.broker.redeemGrant({ launchGrantId, expectedIntent: intent }, owner),
      (error) => error?.code === 'HOST_RESOURCE_GRANT_INVALID'
    )
  }
})

test('requires atomic private activation before terminal grant redemption', async () => {
  const harness = createHarness()
  const launchGrantId = issue(harness, 'terminal.pending')
  await assert.rejects(
    harness.broker.redeemGrant(
      { launchGrantId, expectedIntent: 'terminal.pending' },
      owner
    ),
    (error) => error?.code === 'HOST_RESOURCE_ACTIVATION_REQUIRED'
  )
  assert.equal(
    harness.broker.consumeTerminalActivation(activationInput(launchGrantId), owner),
    true
  )
  assert.equal(
    harness.broker.consumeTerminalActivation(activationInput(launchGrantId), owner),
    false
  )
  const result = await harness.broker.redeemGrant(
    { launchGrantId, expectedIntent: 'terminal.pending' },
    owner
  )
  assert.deepEqual(result, { resourceSessionId: 'opaque-2', resourceKind: 'terminal' })
  assert.equal(harness.terminalCalls[0].method, 'open')
  assert.equal(harness.terminalCalls[0].binding.terminalAuthority.cwd, '/private/worktree')
  assert.doesNotMatch(JSON.stringify(result), /\/private|zsh/)
})

test('rejects challenge, click nonce, control, intent, owner, expiry, and public nonce replay', async () => {
  for (const invalid of [
    { challengeId: 'challenge-other' },
    { clickNonce: '' },
    { activationControlId: 'control-other' },
    { instanceId: 'instance-other' },
    { generation: 4 },
    { requestPayload: entityIds({ workspaceId: 'workspace-other' }) }
  ]) {
    const harness = createHarness()
    const launchGrantId = issue(harness, 'terminal.pending')
    assert.equal(
      harness.broker.consumeTerminalActivation(activationInput(launchGrantId, invalid), owner),
      false
    )
  }

  const swap = createHarness()
  const grant = issue(swap, 'file.readonly')
  await assert.rejects(
    swap.broker.redeemGrant({ launchGrantId: grant, expectedIntent: 'review.open' }, owner),
    (error) => error?.code === 'HOST_RESOURCE_GRANT_INVALID'
  )
  await assert.rejects(
    swap.broker.redeemGrant(
      { launchGrantId: grant, expectedIntent: 'file.readonly', clickNonce: 'public' },
      owner
    ),
    (error) => error?.code === 'HOST_RESOURCE_INPUT_INVALID'
  )
  await assert.rejects(
    swap.broker.redeemGrant(
      { launchGrantId: grant, expectedIntent: 'file.readonly' },
      { ...owner, tabId: 'tab-other' }
    ),
    (error) => error?.code === 'HOST_RESOURCE_OWNER_INVALID'
  )
  swap.advance(5001)
  await assert.rejects(
    swap.broker.redeemGrant({ launchGrantId: grant, expectedIntent: 'file.readonly' }, owner),
    (error) => error?.code === 'HOST_RESOURCE_GRANT_INVALID'
  )
})

test('re-queries workspace identity for every resource call and rejects revision drift', async () => {
  const harness = createHarness()
  const grant = issue(harness, 'file.readonly')
  const { resourceSessionId } = await harness.broker.redeemGrant(
    { launchGrantId: grant, expectedIntent: 'file.readonly' }, owner
  )
  await harness.broker.listFiles({ resourceSessionId, limit: 10 }, owner)
  assert.equal(harness.bindingQueries.length, 2)
  harness.setRevision(6)
  await assert.rejects(
    harness.broker.listFiles({ resourceSessionId, limit: 10 }, owner),
    (error) => error?.code === 'HOST_RESOURCE_SESSION_INVALID'
  )
})

test('keeps file authority private and prevents opaque IDs crossing sessions', async () => {
  const first = createHarness()
  const firstGrant = issue(first, 'file.readonly')
  const firstSession = await first.broker.redeemGrant(
    { launchGrantId: firstGrant, expectedIntent: 'file.readonly' }, owner
  )
  const page = await first.broker.listFiles(
    { resourceSessionId: firstSession.resourceSessionId, limit: 10 },
    owner
  )
  assert.deepEqual(page, {
    entries: [{
      fileEntryId: 'opaque-3',
      displayName: 'index.js',
      displayRelativeName: 'src/index.js',
      kind: 'file',
      mimeType: 'text/javascript',
      size: 12
    }],
    nextCursor: null
  })
  assert.doesNotMatch(JSON.stringify(page), /\/private|absolutePath|authority/)
  const chunk = await first.broker.readFileChunk({
    resourceSessionId: firstSession.resourceSessionId,
    fileEntryId: page.entries[0].fileEntryId,
    offset: 0,
    limit: 10
  }, owner)
  assert.equal(chunk.fileEntryId, 'opaque-3')
  assert.equal(first.fileCalls.at(-1).authority.absolutePath, '/private/worktree/src/index.js')

  const second = createHarness()
  const secondGrant = issue(second, 'file.readonly')
  const secondSession = await second.broker.redeemGrant(
    { launchGrantId: secondGrant, expectedIntent: 'file.readonly' }, owner
  )
  await assert.rejects(
    second.broker.readFileChunk({
      resourceSessionId: secondSession.resourceSessionId,
      fileEntryId: page.entries[0].fileEntryId,
      offset: 0,
      limit: 10
    }, owner),
    (error) => error?.code === 'HOST_RESOURCE_FILE_INVALID'
  )
})

test('orders terminal events and tears down terminal/file/review sessions', async () => {
  const harness = createHarness()
  const grant = issue(harness, 'terminal.pending')
  assert.equal(harness.broker.consumeTerminalActivation(activationInput(grant), owner), true)
  const session = await harness.broker.redeemGrant(
    { launchGrantId: grant, expectedIntent: 'terminal.pending' }, owner
  )
  const events = []
  const dispose = await harness.broker.onTerminalEvent(
    { resourceSessionId: session.resourceSessionId },
    owner,
    (event) => events.push(event)
  )
  const providerListener = harness.terminalListeners.get('terminal-handle-1')
  providerListener({ type: 'data', data: 'one' })
  providerListener({ type: 'exit', exitCode: 0, signal: null })
  assert.deepEqual(events.map((event) => event.eventSequence), [1, 2])
  assert.deepEqual(events.map((event) => event.type), ['data', 'exit'])
  dispose()
  assert.equal(
    (await harness.broker.closeSession({ resourceSessionId: session.resourceSessionId }, owner)).closed,
    true
  )
  assert.equal(
    (await harness.broker.closeSession({ resourceSessionId: session.resourceSessionId }, owner)).closed,
    false
  )

  const reviewHarness = createHarness()
  const reviewGrant = issue(reviewHarness, 'review.open')
  const reviewSession = await reviewHarness.broker.redeemGrant(
    { launchGrantId: reviewGrant, expectedIntent: 'review.open' }, owner
  )
  const document = await reviewHarness.broker.getReviewDocument(
    { resourceSessionId: reviewSession.resourceSessionId }, owner
  )
  assert.deepEqual(document, reviewDocument())
  assert.doesNotMatch(JSON.stringify(document), /workspacePath|authorityPath|\/private/)
  await reviewHarness.broker.destroyOwner(owner)
  await assert.rejects(
    reviewHarness.broker.getReviewDocument(
      { resourceSessionId: reviewSession.resourceSessionId }, owner
    ),
    (error) => error?.code === 'HOST_RESOURCE_SESSION_INVALID'
  )
})

test('uses stable redacted broker errors', async () => {
  const harness = createHarness()
  await assert.rejects(
    harness.broker.redeemGrant({ launchGrantId: '/tmp/grant', expectedIntent: 'file.readonly' }, owner),
    (error) => {
      assert.equal(error instanceof HostResourceBrokerError, true)
      assert.equal(error.message, 'Paperclip resource request was rejected')
      assert.doesNotMatch(error.message, /path|cwd|shell|command|native|stack|token|env/i)
      return true
    }
  )
})
