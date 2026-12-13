import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/RepoProjectBindingStore.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P4-07 RED: RepoProjectBindingStore.js must implement the adjacent GREEN'
)

const { RepoProjectBindingStore } = await import(pathToFileURL(implementationPath).href)
const fingerprint = (character) => character.repeat(64)

function binding(overrides = {}) {
  return {
    repoId: 'repo-a',
    companyId: 'company-a',
    projectId: 'project-a',
    remoteFingerprint: fingerprint('a'),
    lastConfirmedRoot: '/repos/alpha',
    ...overrides
  }
}

function withStore(run, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-repo-binding-'))
  const filePath = path.join(directory, 'repo-project-bindings.json')
  try {
    return run({
      directory,
      filePath,
      store: RepoProjectBindingStore.open({ filePath, ...options })
    })
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

test('idempotently persists one default Company and one Project per repo ID', () => {
  withStore(({ filePath, store }) => {
    assert.deepEqual(store.ensureDefaultCompany('company-a'), {
      status: 'created',
      companyId: 'company-a'
    })
    const bytesAfterCompany = fs.readFileSync(filePath, 'utf8')
    assert.deepEqual(store.ensureDefaultCompany('company-a'), {
      status: 'existing',
      companyId: 'company-a'
    })
    assert.equal(fs.readFileSync(filePath, 'utf8'), bytesAfterCompany)

    const first = store.bindProject(binding())
    assert.equal(first.status, 'bound')
    const bytesAfterProject = fs.readFileSync(filePath, 'utf8')
    const second = store.bindProject(binding())
    assert.equal(second.status, 'existing')
    assert.deepEqual(second.binding, first.binding)
    assert.equal(fs.readFileSync(filePath, 'utf8'), bytesAfterProject)
    assert.equal(Object.isFrozen(second.binding), true)
    assert.deepEqual(store.snapshot(), {
      schemaVersion: 2,
      defaultCompanyId: 'company-a',
      bindings: [binding()]
    })
  })
})

test('accepts a path move only for the same repo ID and remote fingerprint', () => {
  withStore(({ store }) => {
    store.ensureDefaultCompany('company-a')
    store.bindProject(binding())
    const moved = store.bindProject(binding({ lastConfirmedRoot: '/moved/alpha' }))
    assert.equal(moved.status, 'moved')
    assert.equal(moved.binding.lastConfirmedRoot, '/moved/alpha')
    assert.equal(store.getBinding('repo-a').lastConfirmedRoot, '/moved/alpha')
  })
})

test('requires manual confirmation for remote drift, Project drift, and fingerprint ambiguity', () => {
  withStore(({ filePath, store }) => {
    store.ensureDefaultCompany('company-a')
    store.bindProject(binding())
    const stableBytes = fs.readFileSync(filePath, 'utf8')

    const remoteConflict = store.bindProject(binding({
      remoteFingerprint: fingerprint('b'),
      lastConfirmedRoot: '/repos/replaced'
    }))
    assert.deepEqual(
      { status: remoteConflict.status, reason: remoteConflict.reason },
      { status: 'needs_confirmation', reason: 'remote_fingerprint_mismatch' }
    )
    const projectConflict = store.bindProject(binding({ projectId: 'project-other' }))
    assert.deepEqual(
      { status: projectConflict.status, reason: projectConflict.reason },
      { status: 'needs_confirmation', reason: 'project_identity_mismatch' }
    )
    const ambiguous = store.bindProject(binding({
      repoId: 'repo-b',
      projectId: 'project-b',
      lastConfirmedRoot: '/repos/beta'
    }))
    assert.deepEqual(ambiguous, {
      status: 'needs_confirmation',
      reason: 'remote_fingerprint_ambiguous',
      candidateRepoIds: ['repo-a']
    })
    assert.equal(fs.readFileSync(filePath, 'utf8'), stableBytes)
    assert.equal(store.getBinding('repo-b'), null)

    const confirmed = store.confirmProjectBinding(binding({
      repoId: 'repo-b',
      projectId: 'project-b',
      lastConfirmedRoot: '/repos/beta'
    }))
    assert.equal(confirmed.status, 'confirmed')
    assert.equal(store.getBinding('repo-b').projectId, 'project-b')
    assert.deepEqual(store.bindingsForFingerprint(fingerprint('a')).map((entry) => entry.repoId), [
      'repo-a',
      'repo-b'
    ])
  })
})

test('does not silently replace the default Company', () => {
  withStore(({ filePath, store }) => {
    store.ensureDefaultCompany('company-a')
    const stableBytes = fs.readFileSync(filePath, 'utf8')
    assert.deepEqual(store.ensureDefaultCompany('company-b'), {
      status: 'needs_confirmation',
      companyId: 'company-a',
      proposedCompanyId: 'company-b'
    })
    assert.equal(fs.readFileSync(filePath, 'utf8'), stableBytes)
  })
})

test('upgrades the closed schema v1 document and rejects newer or open documents', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-repo-binding-v1-'))
  const filePath = path.join(directory, 'repo-project-bindings.json')
  try {
    fs.writeFileSync(filePath, `${JSON.stringify({
      schemaVersion: 1,
      defaultCompanyId: 'company-a',
      projects: [{
        repoId: 'repo-a',
        companyId: 'company-a',
        projectId: 'project-a',
        remoteFingerprint: fingerprint('a'),
        root: '/repos/alpha'
      }]
    })}\n`)
    const upgraded = RepoProjectBindingStore.open({ filePath })
    assert.deepEqual(upgraded.snapshot(), {
      schemaVersion: 2,
      defaultCompanyId: 'company-a',
      bindings: [binding()]
    })
    assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).schemaVersion, 2)

    fs.writeFileSync(filePath, '{"schemaVersion":3,"defaultCompanyId":null,"bindings":[]}\n')
    assert.throws(
      () => RepoProjectBindingStore.open({ filePath }),
      (error) => error?.code === 'BINDING_SCHEMA_UNSUPPORTED'
    )
    fs.writeFileSync(
      filePath,
      '{"schemaVersion":2,"defaultCompanyId":null,"bindings":[],"extra":true}\n'
    )
    assert.throws(
      () => RepoProjectBindingStore.open({ filePath }),
      (error) => error?.code === 'BINDING_DOCUMENT_INVALID'
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('writes every mutation with temp-write, file fsync, rename, and directory fsync', () => {
  const operations = []
  withStore(({ directory, filePath, store }) => {
    store.ensureDefaultCompany('company-a')
    assert.deepEqual(operations, [
      'open-temp-exclusive',
      'write-file',
      'fsync-file',
      'close-file',
      'rename',
      'open-directory',
      'fsync-directory',
      'close-directory'
    ])
    assert.equal(
      fs.readdirSync(directory).filter((entry) => entry.endsWith('.tmp')).length,
      0
    )
    assert.equal(fs.statSync(filePath).mode & 0o777, 0o600)
  }, { observe: (operation) => operations.push(operation) })
})
