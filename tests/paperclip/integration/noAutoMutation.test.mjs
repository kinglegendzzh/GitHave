import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
const runtimeManifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
const policyPath = path.join(runtimeRoot, 'server/dist/no-auto-workspace-policy.js')
const embeddedPolicyPath = path.join(runtimeRoot, 'server/dist/embedded-policy.js')
const cacheRoot = path.join(repositoryRoot, '.cache')
const gitPath = '/usr/bin/git'
const automaticTriggers = Object.freeze([
  'run-end',
  'issue-terminal',
  'scheduler-reaper',
  'update-restart'
])

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function createTaskRoot() {
  try {
    return fs.mkdtempSync(path.join(cacheRoot, 'p6-16-no-auto-mutation-'))
  } catch (error) {
    if (error?.code !== 'EPERM') throw error
    return fs.mkdtempSync(path.join(os.tmpdir(), 'p6-16-no-auto-mutation-'))
  }
}

function runGit(cwd, args) {
  const result = childProcess.spawnSync(gitPath, args, {
    cwd,
    encoding: 'utf8',
    env: {
      HOME: cwd,
      LANG: 'C',
      LC_ALL: 'C',
      PATH: '/usr/bin:/bin'
    },
    maxBuffer: 4 * 1024 * 1024,
    shell: false
  })
  assert.equal(result.error, undefined)
  assert.equal(result.signal, null, result.stderr)
  assert.equal(result.status, 0, `git ${args.join(' ')}\n${result.stderr}`)
  return result.stdout
}

function repositorySnapshot({ archivePath, linkedWorktree, repository }) {
  const trackedMain = fs.readFileSync(path.join(repository, 'tracked.txt'))
  const trackedLinked = fs.readFileSync(path.join(linkedWorktree, 'tracked.txt'))
  return Object.freeze({
    archiveDigest: sha256(fs.readFileSync(archivePath)),
    index: runGit(repository, ['ls-files', '--stage']),
    linkedStatus: runGit(linkedWorktree, ['status', '--porcelain=v2']),
    mainStatus: runGit(repository, ['status', '--porcelain=v2']),
    refs: runGit(repository, ['show-ref', '--head']),
    trackedLinkedDigest: sha256(trackedLinked),
    trackedMainDigest: sha256(trackedMain),
    worktrees: runGit(repository, ['worktree', 'list', '--porcelain'])
  })
}

function assertRuntimePolicyIdentity() {
  const manifest = JSON.parse(fs.readFileSync(runtimeManifestPath, 'utf8'))
  const policyEntry = manifest.files.find(
    (entry) => entry.path === 'server/dist/no-auto-workspace-policy.js'
  )
  const embeddedEntry = manifest.files.find(
    (entry) => entry.path === 'server/dist/embedded-policy.js'
  )
  assert.ok(policyEntry)
  assert.ok(embeddedEntry)
  assert.equal(policyEntry.sha256, sha256(fs.readFileSync(policyPath)))
  assert.equal(embeddedEntry.sha256, sha256(fs.readFileSync(embeddedPolicyPath)))
  assert.equal(
    manifest.sourceLockDigest,
    'aeec5b085744a14dae477a4cd48ced4f06ff24c3992c742b917a12a67a6288eb'
  )
}

test(
  'keeps refs, index, worktrees, archive state, and Git write audit unchanged for every automatic trigger',
  async () => {
    assertRuntimePolicyIdentity()
    const policyModule = await import(pathToFileURL(policyPath).href)
    const embeddedModule = await import(pathToFileURL(embeddedPolicyPath).href)
    assert.deepEqual(policyModule.AUTOMATIC_WORKSPACE_TRIGGERS, automaticTriggers)
    const embeddedPolicy = embeddedModule.resolveEmbeddedPolicy({
      GITHAVE_PAPERCLIP_EMBEDDED_PROFILE: 'githave-embedded-v1'
    })
    const noAutoPolicy = policyModule.resolveNoAutoWorkspacePolicy(embeddedPolicy)
    assert.equal(noAutoPolicy.profile, 'embedded')

    const taskRoot = createTaskRoot()
    const repository = path.join(taskRoot, 'repository')
    const linkedWorktree = path.join(taskRoot, 'linked-worktree')
    const archivePath = path.join(taskRoot, 'archive.json')
    fs.mkdirSync(repository, { recursive: true })
    fs.writeFileSync(path.join(repository, 'tracked.txt'), 'immutable sentinel\n')
    fs.writeFileSync(archivePath, '[]\n')
    runGit(repository, ['init', '--initial-branch=main'])
    runGit(repository, ['config', 'user.email', 'paperclip@example.invalid'])
    runGit(repository, ['config', 'user.name', 'Paperclip Integration'])
    runGit(repository, ['add', '--', 'tracked.txt'])
    runGit(repository, ['commit', '-m', 'initial sentinel'])
    runGit(repository, ['worktree', 'add', '--detach', linkedWorktree, 'HEAD'])

    const gitWriteChildAudit = []
    const receipts = []
    const before = repositorySnapshot({ archivePath, linkedWorktree, repository })
    try {
      for (const trigger of automaticTriggers) {
        assert.equal(
          policyModule.automaticWorkspaceMutationEnabled(noAutoPolicy, trigger),
          false
        )
        const receipt = await policyModule.executeAutomaticWorkspaceMutation(
          noAutoPolicy,
          trigger,
          async () => {
            fs.appendFileSync(path.join(repository, 'tracked.txt'), `${trigger}\n`)
            const writeArgs = ['add', '--', 'tracked.txt']
            gitWriteChildAudit.push(Object.freeze({
              executable: gitPath,
              shell: false,
              trigger,
              writeArgs: Object.freeze([...writeArgs])
            }))
            runGit(repository, writeArgs)
            runGit(repository, ['commit', '-m', `automatic ${trigger}`])
            fs.writeFileSync(archivePath, `${JSON.stringify([{ trigger }])}\n`)
            runGit(repository, ['worktree', 'remove', '--force', linkedWorktree])
            return 'must-not-run'
          }
        )
        receipts.push(receipt)
      }

      const after = repositorySnapshot({ archivePath, linkedWorktree, repository })
      assert.deepEqual(receipts, automaticTriggers.map((trigger) => ({
        status: 'disabled',
        trigger
      })))
      assert.deepEqual(gitWriteChildAudit, [])
      assert.deepEqual(after, before)
    } finally {
      fs.rmSync(taskRoot, { force: true, recursive: true })
    }
  }
)
