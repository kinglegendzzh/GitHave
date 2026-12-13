import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/renderer/src/platform/paperclipAdapterCapabilities.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P5-02 RED: paperclipAdapterCapabilities.js must implement the adjacent GREEN'
)

const {
  resolvePaperclipAdapterCapabilities,
  validateAdapterCapabilityRegistrySnapshot
} = await import(pathToFileURL(implementationPath).href)

function capabilities(overrides = {}) {
  return {
    managedRun: true,
    workspace: true,
    file: true,
    review: true,
    skills: true,
    hand: false,
    boardChat: false,
    ...overrides
  }
}

function registrySnapshot() {
  return {
    schemaVersion: 1,
    registryRevision: 7,
    adapters: [
      {
        adapterId: 'adapter-a',
        displayName: 'Claude Code',
        integrationClass: 'managed',
        compatibilityStatus: 'verified',
        capabilities: capabilities()
      },
      {
        adapterId: 'adapter-b',
        displayName: 'Codex',
        integrationClass: 'managed',
        compatibilityStatus: 'external_prerequisite',
        capabilities: capabilities({ review: false })
      },
      {
        adapterId: 'adapter-c',
        displayName: 'Cursor upstream',
        integrationClass: 'upstream_passthrough',
        compatibilityStatus: 'partial',
        capabilities: capabilities({ managedRun: false, file: false, review: false })
      }
    ]
  }
}

test('projects managed Claude/Codex labels only from the registry snapshot', () => {
  const snapshot = validateAdapterCapabilityRegistrySnapshot(registrySnapshot())
  assert.equal(Object.isFrozen(snapshot), true)
  assert.deepEqual(resolvePaperclipAdapterCapabilities(snapshot, 'adapter-a'), {
    adapterId: 'adapter-a',
    displayName: 'Claude Code',
    integrationLabel: 'managed',
    compatibilityStatus: 'verified',
    visibility: {
      managedRun: true,
      workspace: true,
      file: true,
      review: true,
      skills: true,
      hand: false,
      boardChat: false
    }
  })
  assert.deepEqual(resolvePaperclipAdapterCapabilities(snapshot, 'adapter-b'), {
    adapterId: 'adapter-b',
    displayName: 'Codex',
    integrationLabel: 'managed_external_prerequisite',
    compatibilityStatus: 'external_prerequisite',
    visibility: {
      managedRun: true,
      workspace: true,
      file: true,
      review: false,
      skills: true,
      hand: false,
      boardChat: false
    }
  })
})

test('keeps other upstream adapters explicitly passthrough and unknown IDs fail closed', () => {
  const snapshot = registrySnapshot()
  assert.deepEqual(resolvePaperclipAdapterCapabilities(snapshot, 'adapter-c'), {
    adapterId: 'adapter-c',
    displayName: 'Cursor upstream',
    integrationLabel: 'upstream_passthrough',
    compatibilityStatus: 'partial',
    visibility: {
      managedRun: false,
      workspace: true,
      file: false,
      review: false,
      skills: true,
      hand: false,
      boardChat: false
    }
  })
  assert.deepEqual(resolvePaperclipAdapterCapabilities(snapshot, 'not-registered'), {
    adapterId: 'not-registered',
    displayName: 'Unknown adapter',
    integrationLabel: 'unknown',
    compatibilityStatus: 'unknown',
    visibility: {
      managedRun: false,
      workspace: false,
      file: false,
      review: false,
      skills: false,
      hand: false,
      boardChat: false
    }
  })
})

test('does not guess managed support from Claude or Codex-like names', () => {
  const snapshot = registrySnapshot()
  snapshot.adapters = [
    {
      adapterId: 'claude_local',
      displayName: 'Claude Code',
      integrationClass: 'upstream_passthrough',
      compatibilityStatus: 'unknown',
      capabilities: capabilities({ managedRun: false, workspace: false, file: false, review: false })
    }
  ]
  const result = resolvePaperclipAdapterCapabilities(snapshot, 'claude_local')
  assert.equal(result.integrationLabel, 'upstream_passthrough')
  assert.equal(result.visibility.managedRun, false)

  const renamed = registrySnapshot()
  renamed.adapters[0].displayName = 'Opaque adapter'
  assert.equal(
    resolvePaperclipAdapterCapabilities(renamed, 'adapter-a').integrationLabel,
    'managed'
  )
})

test('rejects policy drift, unknown fields and unverified capability shapes', () => {
  const mutations = [
    (snapshot) => { snapshot.extra = true },
    (snapshot) => { snapshot.adapters[0].extra = true },
    (snapshot) => { snapshot.adapters[0].capabilities.extra = true },
    (snapshot) => { snapshot.adapters[0].capabilities.hand = true },
    (snapshot) => { snapshot.adapters[0].capabilities.boardChat = true },
    (snapshot) => { snapshot.adapters[0].capabilities.review = 'yes' },
    (snapshot) => { snapshot.adapters[1].adapterId = snapshot.adapters[0].adapterId },
    (snapshot) => { snapshot.adapters[0].compatibilityStatus = 'passed' },
    (snapshot) => { snapshot.adapters[0].integrationClass = 'auto' }
  ]
  for (const mutate of mutations) {
    const snapshot = registrySnapshot()
    mutate(snapshot)
    assert.throws(
      () => validateAdapterCapabilityRegistrySnapshot(snapshot),
      (error) => error?.code === 'ADAPTER_CAPABILITY_SNAPSHOT_INVALID'
    )
  }
})
