import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/PackagedHostE2EControl.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7-12B requires a Main-only inherited-FD packaged Host seed control'
)

const { createPackagedHostE2ESeeder, readPackagedHostE2EControl } = await import(
  pathToFileURL(implementationPath).href
)

const ids = Object.freeze({
  companyId: '11111111-1111-4111-8111-111111111111',
  issueId: '44444444-4444-4444-8444-444444444444',
  projectId: '22222222-2222-4222-8222-222222222222',
  workspaceId: '33333333-3333-4333-8333-333333333333'
})

function control(repositoryRootValue) {
  return {
    nonce: 'packaged-host-nonce-1',
    operation: 'seed-packaged-host',
    repositoryRoot: repositoryRootValue,
    schemaVersion: 1
  }
}

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-packaged-control-'))
  const workspaceRoot = path.join(root, 'repository')
  const receiptPath = path.join(root, 'user-data', 'paperclip', 'packaged-e2e-seed.json')
  fs.mkdirSync(workspaceRoot)
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const requests = []
  const managerDriver = {
    requestSidecar(request) {
      requests.push(structuredClone({ ...request, signal: null }))
      if (request.method === 'GET') {
        return {
          cancel() {},
          response: Promise.resolve([
            {
              id: ids.projectId,
              workspaces: [
                {
                  cwd: workspaceRoot,
                  id: ids.workspaceId,
                  isPrimary: true,
                  sourceType: 'local_path'
                }
              ]
            }
          ])
        }
      }
      return {
        cancel() {},
        response: Promise.resolve({
          id: ids.issueId,
          projectId: ids.projectId,
          projectWorkspaceId: ids.workspaceId
        })
      }
    }
  }
  const repositoryLookup = {
    async getById(repoId) {
      assert.equal(repoId, 'repo-1')
      return {
        displayName: 'GitHave',
        remoteFingerprint: 'a'.repeat(64),
        repoId,
        root: workspaceRoot
      }
    }
  }
  return { managerDriver, receiptPath, repositoryLookup, requests, root, workspaceRoot }
}

test('reads only the exact fd3 one-shot control and rejects malformed or oversized bytes', () => {
  let readCount = 0
  assert.equal(
    readPackagedHostE2EControl(['GitHave'], () => {
      readCount += 1
      return Buffer.alloc(0)
    }),
    null
  )
  assert.equal(readCount, 0)

  const expected = control('/absolute/repository')
  const parsed = readPackagedHostE2EControl(
    ['GitHave', '--githave-packaged-host-e2e-control-fd=3'],
    (fd, maximumBytes) => {
      assert.equal(fd, 3)
      assert.equal(maximumBytes, 8192)
      return Buffer.from(JSON.stringify(expected))
    }
  )
  assert.deepEqual(parsed, expected)
  assert.equal(Object.isFrozen(parsed), true)

  for (const [argv, bytes] of [
    [['GitHave', '--githave-packaged-host-e2e-control-fd=4'], expected],
    [[
      'GitHave',
      '--githave-packaged-host-e2e-control-fd=3',
      '--githave-packaged-host-e2e-control-fd=3'
    ], expected],
    [['GitHave', '--githave-packaged-host-e2e-control-fd=3'], { ...expected, extra: true }],
    [['GitHave', '--githave-packaged-host-e2e-control-fd=3'], { ...expected, schemaVersion: 2 }]
  ]) {
    assert.throws(() =>
      readPackagedHostE2EControl(argv, () => Buffer.from(JSON.stringify(bytes)))
    )
  }
  assert.throws(() =>
    readPackagedHostE2EControl(
      ['GitHave', '--githave-packaged-host-e2e-control-fd=3'],
      () => Buffer.alloc(8193, 0x61)
    )
  )
})

test('creates one real Sidecar issue and writes only its closed ID receipt', async (t) => {
  const fixture = createFixture(t)
  const seeder = createPackagedHostE2ESeeder({
    control: control(fixture.workspaceRoot),
    managerDriver: fixture.managerDriver,
    now: () => 1_000,
    receiptPath: fixture.receiptPath,
    repositoryLookup: fixture.repositoryLookup
  })
  const result = await seeder.seed({
    bindingStatus: 'bound',
    companyId: ids.companyId,
    projectId: ids.projectId,
    repoId: 'repo-1',
    status: 'ready',
    workspaceStrategy: 'git_worktree'
  })
  assert.deepEqual(result, ids)
  assert.deepEqual(JSON.parse(fs.readFileSync(fixture.receiptPath, 'utf8')), ids)
  const receiptBytes = fs.readFileSync(fixture.receiptPath, 'utf8')
  assert.doesNotMatch(receiptBytes, /repository|nonce|path|cwd/iu)
  assert.deepEqual(
    fixture.requests.map(({ body, method, path: requestPath }) => ({ body, method, requestPath })),
    [
      {
        body: null,
        method: 'GET',
        requestPath: `/companies/${ids.companyId}/projects`
      },
      {
        body: {
          allowDuplicate: false,
          description: 'Ephemeral installed-app proof; never assigned or executed.',
          idempotencyKey: 'githave-packaged-host-e2e-v1',
          projectId: ids.projectId,
          projectWorkspaceId: ids.workspaceId,
          status: 'backlog',
          title: 'GitHave Packaged Host E2E'
        },
        method: 'POST',
        requestPath: `/companies/${ids.companyId}/issues`
      }
    ]
  )
  await assert.rejects(() => seeder.seed({}), (error) => error?.code === 'PACKAGED_E2E_CONSUMED')
  assert.equal(fixture.requests.length, 2)
})

test('does nothing without the private control and rejects repository binding drift', async (t) => {
  const fixture = createFixture(t)
  const disabled = createPackagedHostE2ESeeder({
    control: null,
    managerDriver: fixture.managerDriver,
    now: () => 1_000,
    receiptPath: fixture.receiptPath,
    repositoryLookup: fixture.repositoryLookup
  })
  assert.equal(await disabled.seed({}), null)
  assert.equal(fixture.requests.length, 0)
  assert.equal(fs.existsSync(fixture.receiptPath), false)

  const otherRoot = path.join(fixture.root, 'other')
  fs.mkdirSync(otherRoot)
  const drifted = createPackagedHostE2ESeeder({
    control: control(otherRoot),
    managerDriver: fixture.managerDriver,
    now: () => 1_000,
    receiptPath: fixture.receiptPath,
    repositoryLookup: fixture.repositoryLookup
  })
  await assert.rejects(
    () =>
      drifted.seed({
        bindingStatus: 'bound',
        companyId: ids.companyId,
        projectId: ids.projectId,
        repoId: 'repo-1',
        status: 'ready',
        workspaceStrategy: 'git_worktree'
      }),
    (error) => error?.code === 'PACKAGED_E2E_REPOSITORY_MISMATCH'
  )
  assert.equal(fixture.requests.length, 0)
  assert.equal(fs.existsSync(fixture.receiptPath), false)
})
