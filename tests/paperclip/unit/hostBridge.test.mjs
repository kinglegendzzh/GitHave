import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/HostBridge.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P6-01 RED: HostBridge.js must implement the adjacent GREEN ID-only Host bridge'
)

const { HostBridge, HOST_BRIDGE_METHODS } = await import(pathToFileURL(implementationPath).href)

const owner = Object.freeze({
  webContentsId: 71,
  tabId: 'tab-paperclip-1',
  instanceId: 'instance-paperclip-1',
  generation: 9
})

function createHarness({ bindingOverride = {}, grantId = 'grant-opaque-1' } = {}) {
  const resolutionQueries = []
  const grantInputs = []
  const emitted = []
  let nextIntent = 0
  const bridge = new HostBridge({
    async resolveWorkspaceBinding(query) {
      resolutionQueries.push(structuredClone(query))
      return {
        companyId: query.companyId,
        projectId: query.projectId,
        issueId: query.issueId,
        runId: query.runId ?? null,
        workspaceId: query.workspaceId,
        workspaceRevision: 14,
        authorityPath: '/private/host-only/worktree',
        fileAuthority:
          query.fileId === undefined
            ? null
            : { fileId: query.fileId, absolutePath: '/private/host-only/worktree/file.txt' },
        snapshotAuthority:
          query.snapshotRequestId === undefined
            ? null
            : {
                snapshotRequestId: query.snapshotRequestId,
                workspacePath: '/private/host-only/worktree'
              },
        ...bindingOverride
      }
    },
    issueLaunchGrant(input) {
      grantInputs.push(input)
      return grantId
    },
    emitHostIntent(intent, trustedOwner) {
      emitted.push({ intent, owner: trustedOwner })
    },
    createIntentId() {
      nextIntent += 1
      return `intent-opaque-${nextIntent}`
    }
  })
  return { bridge, resolutionQueries, grantInputs, emitted }
}

function baseIds() {
  return {
    companyId: 'company-1',
    projectId: 'project-1',
    issueId: 'issue-1',
    runId: 'run-1',
    workspaceId: 'workspace-1'
  }
}

test('re-queries ID-only bindings and emits only typed pending Host intents', async () => {
  assert.deepEqual(
    HOST_BRIDGE_METHODS,
    Object.freeze({
      'host.openTerminal': 'terminal.pending',
      'host.openFile': 'file.readonly',
      'host.openReview': 'review.open'
    })
  )

  const terminalHarness = createHarness({ grantId: 'grant-terminal' })
  const terminal = await terminalHarness.bridge.handle({
    method: 'host.openTerminal',
    payload: baseIds(),
    owner
  })
  assert.deepEqual(terminalHarness.resolutionQueries, [baseIds()])
  assert.deepEqual(terminal, {
    schemaVersion: 1,
    intentId: 'intent-opaque-1',
    intent: 'terminal.pending',
    launchGrantId: 'grant-terminal',
    entityIds: baseIds()
  })
  assert.equal(
    terminalHarness.grantInputs[0].workspaceBinding.authorityPath,
    '/private/host-only/worktree'
  )
  assert.deepEqual(terminalHarness.emitted, [{ intent: terminal, owner }])

  const fileHarness = createHarness({ grantId: 'grant-file' })
  const file = await fileHarness.bridge.handle({
    method: 'host.openFile',
    payload: { ...baseIds(), fileId: 'file-entry-1' },
    owner
  })
  assert.deepEqual(fileHarness.resolutionQueries, [{ ...baseIds(), fileId: 'file-entry-1' }])
  assert.deepEqual(file, {
    schemaVersion: 1,
    intentId: 'intent-opaque-1',
    intent: 'file.readonly',
    launchGrantId: 'grant-file',
    entityIds: { ...baseIds(), fileId: 'file-entry-1' }
  })

  const reviewHarness = createHarness({ grantId: 'grant-review' })
  const review = await reviewHarness.bridge.handle({
    method: 'host.openReview',
    payload: { ...baseIds(), snapshotRequestId: 'snapshot-request-1' },
    owner
  })
  assert.deepEqual(reviewHarness.resolutionQueries, [
    { ...baseIds(), snapshotRequestId: 'snapshot-request-1' }
  ])
  assert.deepEqual(review, {
    schemaVersion: 1,
    intentId: 'intent-opaque-1',
    intent: 'review.open',
    launchGrantId: 'grant-review',
    entityIds: { ...baseIds(), snapshotRequestId: 'snapshot-request-1' }
  })

  for (const publicValue of [terminal, file, review, terminalHarness.emitted]) {
    assert.doesNotMatch(
      JSON.stringify(publicValue),
      /(?:\/private\/|absolutePath|authorityPath|workspacePath|cwd|shell|command|https?:|token|env)/i
    )
  }
})

test('rejects unknown methods, non-IDs, forbidden authority aliases, and open objects', async () => {
  const required = baseIds()
  const invalidPayloads = [
    { ...required, companyId: '' },
    { ...required, companyId: '../company' },
    { ...required, companyId: 'x'.repeat(129) },
    { ...required, runId: null },
    { ...required, extra: 'field' },
    { ...required, path: '/tmp/workspace' },
    { ...required, relativePath: 'src/index.js' },
    { ...required, pathHint: 'workspace/file' },
    { ...required, cwd: '/tmp/workspace' },
    { ...required, shell: '/bin/zsh' },
    { ...required, command: 'git status' },
    { ...required, url: 'https://example.invalid' },
    { ...required, env: { SECRET: 'value' } },
    { ...required, token: 'secret' },
    { ...required, workspaceId: { id: 'workspace-1' } }
  ]

  for (const payload of invalidPayloads) {
    const harness = createHarness()
    await assert.rejects(
      harness.bridge.handle({ method: 'host.openTerminal', payload, owner }),
      (error) => error?.code === 'HOST_BRIDGE_INPUT_INVALID'
    )
    assert.deepEqual(harness.resolutionQueries, [])
    assert.deepEqual(harness.grantInputs, [])
    assert.deepEqual(harness.emitted, [])
  }

  const methodHarness = createHarness()
  await assert.rejects(
    methodHarness.bridge.handle({ method: 'host.invoke', payload: required, owner }),
    (error) => error?.code === 'HOST_BRIDGE_INPUT_INVALID'
  )
  await assert.rejects(
    methodHarness.bridge.handle({
      method: 'host.openFile',
      payload: required,
      owner
    }),
    (error) => error?.code === 'HOST_BRIDGE_INPUT_INVALID'
  )
  await assert.rejects(
    methodHarness.bridge.handle({
      method: 'host.openReview',
      payload: { ...required, snapshotRequestId: '/tmp/snapshot' },
      owner
    }),
    (error) => error?.code === 'HOST_BRIDGE_INPUT_INVALID'
  )
})

test('fails closed before grant issuance when the Main re-query binding does not match IDs', async () => {
  const mismatches = [
    { companyId: 'company-other' },
    { projectId: 'project-other' },
    { issueId: 'issue-other' },
    { runId: 'run-other' },
    { workspaceId: 'workspace-other' },
    { fileAuthority: { fileId: 'file-other', absolutePath: '/private/file' } },
    { snapshotAuthority: { snapshotRequestId: 'snapshot-other', workspacePath: '/private/root' } }
  ]
  const requests = [
    { method: 'host.openTerminal', payload: baseIds() },
    { method: 'host.openFile', payload: { ...baseIds(), fileId: 'file-entry-1' } },
    {
      method: 'host.openReview',
      payload: { ...baseIds(), snapshotRequestId: 'snapshot-request-1' }
    }
  ]

  for (const mismatch of mismatches) {
    const request = mismatch.fileAuthority
      ? requests[1]
      : mismatch.snapshotAuthority
        ? requests[2]
        : requests[0]
    const harness = createHarness({ bindingOverride: mismatch })
    await assert.rejects(
      harness.bridge.handle({ ...request, owner }),
      (error) => error?.code === 'HOST_BRIDGE_BINDING_INVALID'
    )
    assert.equal(harness.resolutionQueries.length, 1)
    assert.deepEqual(harness.grantInputs, [])
    assert.deepEqual(harness.emitted, [])
  }
})

test('requires a closed trusted owner and opaque grant/intent identifiers', async () => {
  const ownerMutations = [
    { ...owner, webContentsId: 0 },
    { ...owner, tabId: '/tmp/tab' },
    { ...owner, instanceId: '' },
    { ...owner, generation: -1 },
    { ...owner, extra: true }
  ]
  for (const invalidOwner of ownerMutations) {
    const harness = createHarness()
    await assert.rejects(
      harness.bridge.handle({
        method: 'host.openTerminal',
        payload: baseIds(),
        owner: invalidOwner
      }),
      (error) => error?.code === 'HOST_BRIDGE_INPUT_INVALID'
    )
  }

  const invalidGrant = createHarness({ grantId: '/private/grant' })
  await assert.rejects(
    invalidGrant.bridge.handle({ method: 'host.openTerminal', payload: baseIds(), owner }),
    (error) => error?.code === 'HOST_BRIDGE_GRANT_INVALID'
  )
  assert.deepEqual(invalidGrant.emitted, [])
})
