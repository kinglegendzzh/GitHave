import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createProductionPaperclipServices } from '../../../src/main/paperclip/ProductionPaperclipServices.js'

test('composes closed GitHave repository, git_worktree admin, and ID-only Host services', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-production-services-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  fs.mkdirSync(path.join(root, '.git'))
  fs.writeFileSync(path.join(root, 'proof.txt'), 'packaged host proof\n')
  const canonicalRoot = fs.realpathSync(root)

  const companies = []
  const projects = new Map()
  const issues = new Map()
  const sidecarCalls = []
  const experimentalSettings = { enableBuiltInAgents: false }
  const managerDriver = {
    requestSidecar(descriptor) {
      sidecarCalls.push(structuredClone({
        body: descriptor.body,
        method: descriptor.method,
        path: descriptor.path
      }))
      let response
      if (descriptor.method === 'GET' && descriptor.path === '/instance/settings/experimental') {
        response = experimentalSettings
      } else if (
        descriptor.method === 'PATCH' &&
        descriptor.path === '/instance/settings/experimental'
      ) {
        experimentalSettings.enableBuiltInAgents = descriptor.body.enableBuiltInAgents
        response = experimentalSettings
      } else if (descriptor.method === 'GET' && descriptor.path === '/companies') response = companies
      else if (descriptor.method === 'POST' && descriptor.path === '/companies') {
        response = { id: 'company-a', ...descriptor.body }
        companies.push(response)
      } else {
        const projectList = /^\/companies\/([^/]+)\/projects$/u.exec(descriptor.path)
        const issueList = /^\/companies\/([^/]+)\/issues$/u.exec(descriptor.path)
        if (projectList && descriptor.method === 'GET') response = projects.get(projectList[1]) ?? []
        else if (projectList && descriptor.method === 'POST') {
          response = {
            id: 'project-a',
            companyId: projectList[1],
            updatedAt: '2026-08-20T00:00:00.000Z',
            workspaces: [{ id: 'workspace-a', ...descriptor.body.workspace }],
            ...descriptor.body
          }
          projects.set(projectList[1], [response])
        } else if (issueList && descriptor.method === 'GET') {
          response = issues.get(issueList[1]) ?? []
        } else throw new Error(`unexpected sidecar request ${descriptor.method} ${descriptor.path}`)
      }
      return { cancel() {}, response: Promise.resolve(structuredClone(response)) }
    }
  }
  const ptyCalls = []
  const fakePty = {
    spawn(executable, argv, options) {
      ptyCalls.push({ argv, executable, options })
      return {
        kill() {},
        onData() { return { dispose() {} } },
        onExit() { return { dispose() {} } },
        resize() {},
        write() {}
      }
    }
  }
  const services = createProductionPaperclipServices({
    arch: 'arm64',
    filesystem: 'apfs',
    gitHaveRequest: async ({ path: requestPath }) => {
      if (requestPath === '/repos/list') return [{ id: 7, name: 'Fixture', local_path: root, repo_url: '' }]
      if (requestPath === '/repos/7') return { id: 7, name: 'Fixture', local_path: root, repo_url: '' }
      throw new Error('unexpected GitHave request')
    },
    managerDriver,
    platform: 'darwin',
    pty: fakePty
  })

  assert.equal(await services.repositoryLookup.getActiveRepoId(), '7')
  const company = await services.paperclipAdmin.ensureDefaultCompany({
    externalKey: 'githave-default-company'
  })
  assert.deepEqual(sidecarCalls.slice(0, 2), [
    { body: null, method: 'GET', path: '/instance/settings/experimental' },
    {
      body: { enableBuiltInAgents: true },
      method: 'PATCH',
      path: '/instance/settings/experimental'
    }
  ])
  assert.deepEqual(
    await services.paperclipAdmin.ensureDefaultCompany({ externalKey: 'githave-default-company' }),
    company
  )
  assert.equal(
    sidecarCalls.filter(
      (call) => call.method === 'PATCH' && call.path === '/instance/settings/experimental'
    ).length,
    1
  )
  const project = await services.paperclipAdmin.ensureProject({
    companyId: company.companyId,
    displayName: 'Fixture',
    expectedProjectId: null,
    externalRepoId: '7',
    workspaceProfile: {
      strategy: 'git_worktree',
      autoArchive: false,
      autoCommit: false,
      autoDeleteBranch: false,
      autoDeleteWorktree: false,
      autoMerge: false,
      autoPush: false,
      autoReconcile: false,
      autoRepair: false
    }
  })
  const creation = sidecarCalls.find((call) => call.method === 'POST' && call.path.endsWith('/projects'))
  assert.deepEqual(creation.body.executionWorkspacePolicy, {
    allowIssueOverride: false,
    defaultMode: 'isolated_workspace',
    enabled: true,
    workspaceStrategy: { baseRef: 'HEAD', type: 'git_worktree' }
  })
  assert.deepEqual(creation.body.workspace, {
    cwd: canonicalRoot,
    isPrimary: true,
    name: 'GitHave Primary',
    sourceType: 'local_path'
  })

  issues.set(company.companyId, [{
    id: 'issue-a',
    projectId: project.projectId,
    projectWorkspaceId: 'workspace-a'
  }])
  const ids = {
    companyId: company.companyId,
    projectId: project.projectId,
    issueId: 'issue-a',
    workspaceId: 'workspace-a'
  }
  const binding = await services.hostAuthority.resolveWorkspaceBinding(ids)
  assert.deepEqual(
    Object.fromEntries(Object.keys(ids).map((key) => [key, binding[key]])),
    ids
  )
  assert.equal(binding.authorityPath, canonicalRoot)
  assert.equal(binding.fileAuthority.fileId, 'workspace-root')
  assert.equal(binding.snapshotAuthority.snapshotRequestId, 'snapshot-workspace')

  const tabId = await services.hostAuthority.resolveTabId({
    generation: 1,
    instanceId: 'githave-paperclip-bootstrap',
    webContentsId: 11
  })
  assert.equal(tabId, 'paperclip-tab-11')
  assert.deepEqual(
    await services.hostAuthority.resolveGrantOwner({
      frameRoutingId: 3,
      launchGrantId: 'grant-a',
      webContentsId: 11
    }),
    {
      frameRoutingId: 3,
      generation: 1,
      instanceId: 'githave-paperclip-bootstrap',
      tabId,
      webContentsId: 11
    }
  )

  const terminal = await services.hostResources.terminalAdapter.open(binding)
  assert.equal(ptyCalls[0].executable, '/bin/zsh')
  assert.deepEqual(ptyCalls[0].argv, ['-l'])
  assert.deepEqual(Object.keys(ptyCalls[0].options.env).sort(), [
    'HOME', 'LANG', 'LC_ALL', 'PATH', 'TERM', 'TMPDIR'
  ])
  await services.hostResources.terminalAdapter.close(terminal)

  const listing = await services.hostResources.opaqueFileResolver.list(
    binding,
    binding.fileAuthority,
    null,
    20
  )
  const proof = listing.entries.find((entry) => entry.displayName === 'proof.txt')
  assert.ok(proof)
  const chunk = await services.hostResources.opaqueFileResolver.read(binding, proof.authority, 0, 1024)
  assert.equal(Buffer.from(chunk.bytesBase64, 'base64').toString(), 'packaged host proof\n')
  assert.equal(chunk.contentDigest, crypto.createHash('sha256').update('packaged host proof\n').digest('hex'))

  const reviewInput = await services.hostResources.reviewResolver.resolve(binding)
  assert.equal(reviewInput.snapshotRequest.workspaceRoot, canonicalRoot)
  assert.equal(reviewInput.verificationPolicy.requirements.length, 1)
  assert.deepEqual(reviewInput.evidence, [])
})

test('selects the newest available repository without letting stale GitHave records block startup', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-production-repository-list-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  fs.mkdirSync(path.join(root, '.git'))
  const missingRoot = path.join(root, 'removed-repository')
  const olderRepository = {
    id: 3,
    name: 'Removed',
    repo_url: 'https://example.invalid/removed.git',
    get local_path() {
      throw new Error('older repository roots must not be inspected after an active match')
    }
  }
  const repositories = [
    { id: 9, name: 'Available', local_path: root, repo_url: 'https://example.invalid/available.git' },
    olderRepository
  ]
  const services = createProductionPaperclipServices({
    arch: 'arm64',
    filesystem: 'apfs',
    gitHaveRequest: async ({ path: requestPath }) => {
      if (requestPath === '/repos/list') return repositories
      const repository = repositories.find((candidate) => requestPath === `/repos/${candidate.id}`)
      if (repository) return repository
      throw new Error('unexpected GitHave request')
    },
    managerDriver: { requestSidecar() { throw new Error('sidecar must remain unused') } },
    platform: 'darwin',
    pty: {
      spawn() {
        throw new Error('terminal must remain unused')
      }
    }
  })

  assert.equal(await services.repositoryLookup.getActiveRepoId(), '9')
  assert.deepEqual(await services.repositoryLookup.listAvailableRepoIds(), ['9'])
  Object.defineProperty(olderRepository, 'local_path', { value: missingRoot })
  await assert.rejects(
    services.repositoryLookup.getById('3'),
    (error) => error.code === 'PRODUCTION_REPOSITORY_INVALID'
  )
})

test('enumerates every valid GitHave repository for zero-configuration Paperclip project bootstrap', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-production-repositories-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const newestRoot = path.join(root, 'newest')
  const olderRoot = path.join(root, 'older')
  fs.mkdirSync(path.join(newestRoot, '.git'), { recursive: true })
  fs.mkdirSync(path.join(olderRoot, '.git'), { recursive: true })
  const repositories = [
    { id: 12, name: 'Newest', local_path: newestRoot, repo_url: 'https://example.invalid/newest.git' },
    { id: 7, name: 'Older', local_path: olderRoot, repo_url: 'https://example.invalid/older.git' },
    { id: 3, name: 'Removed', local_path: path.join(root, 'missing') }
  ]
  const services = createProductionPaperclipServices({
    arch: 'arm64',
    filesystem: 'apfs',
    gitHaveRequest: async ({ path: requestPath }) => {
      if (requestPath === '/repos/list') return repositories
      const repository = repositories.find((candidate) => requestPath === `/repos/${candidate.id}`)
      if (repository) return repository
      throw new Error('unexpected GitHave request')
    },
    managerDriver: { requestSidecar() { throw new Error('sidecar must remain unused') } },
    platform: 'darwin',
    pty: { spawn() { throw new Error('terminal must remain unused') } }
  })

  assert.deepEqual(await services.repositoryLookup.listAvailableRepoIds(), ['12', '7'])
})
