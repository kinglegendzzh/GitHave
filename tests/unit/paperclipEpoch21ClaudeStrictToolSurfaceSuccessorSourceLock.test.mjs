import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'
import { archiveRoot } from './paperclipArchive.test.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessorRelativePath = 'vendor/paperclip/source-locks/epoch-20.json'
const successorRelativePath = 'vendor/paperclip/source-locks/epoch-21.json'
const patchRelativePath = 'vendor/paperclip/patches/1028-embedded-claude-strict-tool-surface.patch'
const predecessorPath = path.join(repositoryRoot, predecessorRelativePath)
const predecessorBytes = fs.readFileSync(predecessorPath)
const predecessor = JSON.parse(predecessorBytes.toString('utf8'))
const patchPath = path.join(repositoryRoot, patchRelativePath)
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function applyPatch(root, relativePath) {
  const result = spawnSync(
    'git',
    ['apply', '--whitespace=nowarn', path.join(repositoryRoot, relativePath)],
    { cwd: root, encoding: 'utf8', shell: false }
  )
  assert.equal(
    result.status,
    0,
    `patch replay failed for ${path.basename(relativePath)}: ${result.stderr || result.stdout}`
  )
}

test('epoch21 permits only the embedded Claude strict tool-surface successor patch', (t) => {
  assert.equal(
    fs.existsSync(patchPath),
    true,
    'T045-S15 RED: 1028 embedded Claude strict tool-surface patch does not exist'
  )

  const lock = {
    schemaVersion: 21,
    lockEpoch: 21,
    state: 'patching',
    predecessor: {
      path: predecessorRelativePath,
      sha256: sha256(predecessorBytes)
    },
    source: predecessor.source,
    toolchain: predecessor.toolchain,
    pristine: predecessor.pristine,
    license: predecessor.license,
    patches: [
      ...predecessor.patches,
      { file: patchRelativePath, sha256: sha256(fs.readFileSync(patchPath)) }
    ],
    coreExecutablePlugins: predecessor.coreExecutablePlugins,
    operationCatalog: predecessor.operationCatalog,
    operationSchemaRegistry: predecessor.operationSchemaRegistry
  }

  const report = validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: successorRelativePath,
    through: path.basename(patchRelativePath)
  })
  assert.equal(report.lockEpoch, 21)
  assert.deepEqual(report.predecessor, lock.predecessor)
  assert.equal(report.patches.at(-1).file, patchRelativePath)

  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch21-tools-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const patch of lock.patches) applyPatch(scratchRoot, patch.file)

  const permissions = fs.readFileSync(
    path.join(scratchRoot, 'packages/adapters/claude-local/src/server/permissions.ts'),
    'utf8'
  )
  const execute = fs.readFileSync(
    path.join(scratchRoot, 'packages/adapters/claude-local/src/server/execute.ts'),
    'utf8'
  )
  assert.match(permissions, /compileEmbeddedClaudeToolSurface/u)
  assert.match(permissions, /"--tools"/u)
  assert.match(permissions, /"--disallowedTools",\s*"mcp__\*"/u)
  assert.match(execute, /compileEmbeddedClaudeToolSurface\(\{/u)
  assert.match(execute, /runtimeMcpServers\.length > 0/u)
  assert.doesNotMatch(permissions, /compiled\.push\([^)]*--bare/u)

  const patchRunner = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/test-patches.mjs'),
    'utf8'
  )
  const acquisition = fs.readFileSync(
    path.join(repositoryRoot, 'scripts/paperclip/acquire-upstream.mjs'),
    'utf8'
  )
  assert.match(
    patchRunner,
    /ACTIVE_SOURCE_LOCK_PATH = 'vendor\/paperclip\/source-locks\/epoch-30\.json'/u
  )
  assert.match(
    patchRunner,
    /PREDECESSOR_SOURCE_LOCK_PATH = 'vendor\/paperclip\/source-locks\/epoch-29\.json'/u
  )
  const epoch23 = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-23.json'))
  )
  assert.deepEqual(epoch23.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-22.json',
    sha256: sha256(fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-22.json')))
  })
  assert.deepEqual(epoch23.patches.slice(0, -1), lock.patches)
  assert.match(patchRunner, /EPOCH_TWENTY_TWO_PATCH_ORDER/u)
  assert.match(acquisition, /EPOCH_TWENTY_TWO_SOURCE_LOCK_PATH/u)
  assert.match(acquisition, /sourceLock\.schemaVersion === 22/u)
})

test('epoch21 complete locks preserve the frozen core authority contract', () => {
  const completeLock = {
    ...predecessor,
    schemaVersion: 21,
    lockEpoch: 21,
    state: 'complete',
    predecessor: {
      path: predecessorRelativePath,
      sha256: sha256(predecessorBytes)
    },
    patches: [
      ...predecessor.patches,
      { file: patchRelativePath, sha256: sha256(fs.readFileSync(patchPath)) }
    ]
  }

  const report = validateSourceLock({
    lock: completeLock,
    mode: 'default',
    repositoryRoot: archiveRoot(21),
    sourceLockPath: successorRelativePath,
    through: null
  })

  assert.equal(report.lockEpoch, 21)
  assert.equal(report.state, 'complete')
  assert.equal(completeLock.coreAuthority.sha256, predecessor.coreAuthority.sha256)
})

test('repository epoch21 closes by reusing unchanged epoch20 Core authority evidence', () => {
  const successor = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, successorRelativePath), 'utf8')
  )

  assert.equal(successor.state, 'complete')
  assert.deepEqual(successor.anchorManifest, predecessor.anchorManifest)
  assert.deepEqual(successor.skillImport, predecessor.skillImport)
  assert.deepEqual(successor.coreAuthority, predecessor.coreAuthority)

  const report = validateSourceLock({
    lock: successor,
    mode: 'release',
    repositoryRoot: archiveRoot(21),
    sourceLockPath: successorRelativePath,
    through: null
  })
  assert.equal(report.lockEpoch, 21)
  assert.equal(report.state, 'complete')
  assert.equal(report.patches.at(-1).file, patchRelativePath)
  // An archived lock must still reject the additional patches in a live checkout.
  assert.throws(
    () => validateSourceLock({
      lock: successor,
      mode: 'release',
      repositoryRoot,
      sourceLockPath: successorRelativePath,
      through: null
    }),
    { code: 'INVALID_PATCH_PREFIX' }
  )
})
