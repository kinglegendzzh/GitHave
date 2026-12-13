import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/bootstrapRepository.js')
const storePath = path.join(repositoryRoot, 'src/main/paperclip/RepoProjectBindingStore.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P4-09 RED: bootstrapRepository.js must implement the adjacent GREEN'
)

const { bootstrapRepository, GIT_WORKTREE_WORKSPACE_PROFILE } = await import(
  pathToFileURL(implementationPath).href
)
const { RepoProjectBindingStore } = await import(pathToFileURL(storePath).href)
const fingerprint = (character) => character.repeat(64)

function createFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-bootstrap-repo-'))
  const repositories = new Map([
    ['repo-a', {
      repoId: 'repo-a',
      displayName: 'Alpha repository',
      remoteFingerprint: fingerprint('a'),
      root: '/repos/alpha'
    }]
  ])
  const lookupIds = []
  const companyCalls = []
  const projectCalls = []
  const createdCompanies = new Set()
  const createdProjects = new Set()
  let companyId = 'company-a'
  let projectId = 'project-a'
  const bindingStore = RepoProjectBindingStore.open({
    filePath: path.join(directory, 'repo-project-bindings.json')
  })
  const repositoryLookup = {
    async getById(repoId) {
      lookupIds.push(repoId)
      return structuredClone(repositories.get(repoId) ?? null)
    }
  }
  const paperclipAdmin = {
    async ensureDefaultCompany(input) {
      companyCalls.push(structuredClone(input))
      createdCompanies.add(companyId)
      return { companyId }
    },
    async ensureProject(input) {
      projectCalls.push(structuredClone(input))
      createdProjects.add(projectId)
      return { projectId }
    }
  }
  return {
    bindingStore,
    cleanup: () => fs.rmSync(directory, { recursive: true, force: true }),
    companyCalls,
    createdCompanies,
    createdProjects,
    lookupIds,
    paperclipAdmin,
    projectCalls,
    repositories,
    repositoryLookup,
    setCompanyId(value) { companyId = value },
    setProjectId(value) { projectId = value }
  }
}

function dependencies(fixture) {
  return {
    bindingStore: fixture.bindingStore,
    paperclipAdmin: fixture.paperclipAdmin,
    repositoryLookup: fixture.repositoryLookup
  }
}

test('looks up by Main-owned repo ID and idempotently reuses Company and Project', async () => {
  const fixture = createFixture()
  try {
    const first = await bootstrapRepository({ repoId: 'repo-a' }, dependencies(fixture))
    const second = await bootstrapRepository({ repoId: 'repo-a' }, dependencies(fixture))
    assert.deepEqual(first, {
      status: 'ready',
      repoId: 'repo-a',
      companyId: 'company-a',
      projectId: 'project-a',
      bindingStatus: 'bound',
      workspaceStrategy: 'git_worktree'
    })
    assert.deepEqual(second, { ...first, bindingStatus: 'existing' })
    assert.deepEqual(fixture.lookupIds, ['repo-a', 'repo-a'])
    assert.equal(fixture.createdCompanies.size, 1)
    assert.equal(fixture.createdProjects.size, 1)
    assert.equal(fixture.companyCalls.length, 2)
    assert.equal(fixture.projectCalls.length, 2)
    assert.deepEqual(fixture.companyCalls[0], { externalKey: 'githave-default-company' })
    assert.deepEqual(fixture.projectCalls[0], {
      companyId: 'company-a',
      externalRepoId: 'repo-a',
      displayName: 'Alpha repository',
      expectedProjectId: null,
      workspaceProfile: GIT_WORKTREE_WORKSPACE_PROFILE
    })
    assert.equal(Object.isFrozen(GIT_WORKTREE_WORKSPACE_PROFILE), true)
    assert.deepEqual(GIT_WORKTREE_WORKSPACE_PROFILE, {
      strategy: 'git_worktree',
      autoArchive: false,
      autoCommit: false,
      autoDeleteBranch: false,
      autoDeleteWorktree: false,
      autoMerge: false,
      autoPush: false,
      autoReconcile: false,
      autoRepair: false
    })
    assert.doesNotMatch(JSON.stringify(first), /root|remote|displayName|entities|path/i)
  } finally {
    fixture.cleanup()
  }
})

test('updates a moved root only when repo ID and remote fingerprint remain stable', async () => {
  const fixture = createFixture()
  try {
    await bootstrapRepository({ repoId: 'repo-a' }, dependencies(fixture))
    fixture.repositories.set('repo-a', {
      ...fixture.repositories.get('repo-a'),
      root: '/moved/alpha'
    })
    const moved = await bootstrapRepository({ repoId: 'repo-a' }, dependencies(fixture))
    assert.equal(moved.status, 'ready')
    assert.equal(moved.bindingStatus, 'moved')
    assert.equal(fixture.bindingStore.getBinding('repo-a').lastConfirmedRoot, '/moved/alpha')
  } finally {
    fixture.cleanup()
  }
})

test('fails closed on remote ambiguity and existing Project identity drift', async () => {
  const fixture = createFixture()
  try {
    await bootstrapRepository({ repoId: 'repo-a' }, dependencies(fixture))
    const callsBeforeConflict = fixture.projectCalls.length
    fixture.repositories.set('repo-a', {
      ...fixture.repositories.get('repo-a'),
      remoteFingerprint: fingerprint('b'),
      root: '/repos/replaced'
    })
    assert.deepEqual(
      await bootstrapRepository({ repoId: 'repo-a' }, dependencies(fixture)),
      {
        status: 'needs_confirmation',
        repoId: 'repo-a',
        reason: 'remote_fingerprint_mismatch'
      }
    )
    assert.equal(fixture.projectCalls.length, callsBeforeConflict)
    assert.equal(fixture.bindingStore.getBinding('repo-a').remoteFingerprint, fingerprint('a'))

    fixture.repositories.set('repo-b', {
      repoId: 'repo-b',
      displayName: 'Beta repository',
      remoteFingerprint: fingerprint('a'),
      root: '/repos/beta'
    })
    assert.deepEqual(
      await bootstrapRepository({ repoId: 'repo-b' }, dependencies(fixture)),
      {
        status: 'needs_confirmation',
        repoId: 'repo-b',
        reason: 'remote_fingerprint_ambiguous',
        candidateRepoIds: ['repo-a']
      }
    )
    assert.equal(fixture.projectCalls.length, callsBeforeConflict)

    fixture.repositories.set('repo-a', {
      repoId: 'repo-a',
      displayName: 'Alpha repository',
      remoteFingerprint: fingerprint('a'),
      root: '/repos/alpha'
    })
    fixture.setProjectId('project-drift')
    assert.deepEqual(
      await bootstrapRepository({ repoId: 'repo-a' }, dependencies(fixture)),
      {
        status: 'needs_confirmation',
        repoId: 'repo-a',
        reason: 'project_identity_mismatch'
      }
    )
    assert.equal(fixture.bindingStore.getBinding('repo-a').projectId, 'project-a')
  } finally {
    fixture.cleanup()
  }
})

test('rejects renderer-shaped authority input before repository lookup', async () => {
  const fixture = createFixture()
  try {
    for (const extra of [
      { root: '/repos/alpha' },
      { path: '/repos/alpha' },
      { remoteFingerprint: fingerprint('a') },
      { companyId: 'company-a' },
      { workspaceStrategy: 'directory' }
    ]) {
      await assert.rejects(
        bootstrapRepository({ repoId: 'repo-a', ...extra }, dependencies(fixture)),
        (error) => error?.code === 'BOOTSTRAP_INPUT_INVALID'
      )
    }
    assert.deepEqual(fixture.lookupIds, [])
  } finally {
    fixture.cleanup()
  }
})
