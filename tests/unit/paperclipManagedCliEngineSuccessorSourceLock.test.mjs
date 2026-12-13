import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochSevenPath = path.join(sourceLockDirectory, 'epoch-7.json')
const epochEightPath = path.join(sourceLockDirectory, 'epoch-8.json')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const epochEightRelativePath = 'vendor/paperclip/source-locks/epoch-8.json'

const EPOCH_SEVEN_RAW_SHA256 =
  '2399de6c55e440436aaf1b0893565df866ccbaf462a2af23a11c3a235c61eec7'
const EMBEDDED_MANAGED_CLI_ENGINE_PATCH_SHA256 =
  'ab8ad35c9fd9feb7b46b6a14b5aad56b3819affe3e08ac37f0f22726a6f8fc22'

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

test('completes epoch-8 with one embedded managed CLI engine patch appended to immutable epoch-7', async () => {
  assert.equal(
    fs.existsSync(epochEightPath),
    true,
    'vendor/paperclip/source-locks/epoch-8.json must exist'
  )

  const stats = fs.lstatSync(epochEightPath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochSevenBytes = fs.readFileSync(epochSevenPath)
  assert.equal(sha256(epochSevenBytes), EPOCH_SEVEN_RAW_SHA256, 'epoch-7 bytes drifted')
  const epochSeven = JSON.parse(epochSevenBytes)
  const epochEight = JSON.parse(fs.readFileSync(epochEightPath, 'utf8'))

  assert.equal(epochSeven.schemaVersion, 7)
  assert.equal(epochSeven.lockEpoch, 7)
  assert.equal(epochSeven.state, 'complete')
  assert.equal(epochEight.schemaVersion, 8)
  assert.equal(epochEight.lockEpoch, 8)
  assert.equal(epochEight.state, 'complete')
  assert.deepEqual(
    Object.keys(epochEight).sort(compareCodePoints),
    [
      'anchorManifest',
      'coreExecutablePlugins',
      'license',
      'lockEpoch',
      'operationCatalog',
      'operationSchemaRegistry',
      'patches',
      'predecessor',
      'pristine',
      'schemaVersion',
      'skillImport',
      'source',
      'state',
      'toolchain'
    ].sort(compareCodePoints)
  )
  assert.deepEqual(epochEight.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-7.json',
    sha256: EPOCH_SEVEN_RAW_SHA256
  })
  assert.deepEqual(epochEight.source, epochSeven.source)
  assert.deepEqual(epochEight.toolchain, epochSeven.toolchain)
  assert.deepEqual(epochEight.pristine, epochSeven.pristine)
  assert.deepEqual(epochEight.license, epochSeven.license)
  assert.deepEqual(epochEight.coreExecutablePlugins, epochSeven.coreExecutablePlugins)
  assert.deepEqual(epochEight.anchorManifest, epochSeven.anchorManifest)
  assert.deepEqual(epochEight.operationCatalog, epochSeven.operationCatalog)
  assert.deepEqual(epochEight.operationSchemaRegistry, epochSeven.operationSchemaRegistry)
  assert.deepEqual(epochEight.skillImport, epochSeven.skillImport)
  assert.deepEqual(epochEight.patches, [
    ...epochSeven.patches,
    {
      file: 'vendor/paperclip/patches/1007-embedded-managed-cli-engine-policy.patch',
      sha256: EMBEDDED_MANAGED_CLI_ENGINE_PATCH_SHA256
    }
  ])
  assert.equal(epochEight.patches.length, 15)
  for (const patch of epochEight.patches) {
    const patchBytes = fs.readFileSync(path.join(repositoryRoot, patch.file))
    assert.equal(sha256(patchBytes), patch.sha256, `${patch.file} bytes drifted`)
  }

  for (const forbiddenRootKey of ['runtimeManifest']) {
    assert.equal(Object.hasOwn(epochEight, forbiddenRootKey), false)
  }

  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(verifier.parseArguments([`--source-lock=${epochEightRelativePath}`]), {
    mode: 'default',
    sourceLockPath: epochEightRelativePath,
    through: null
  })
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochEight,
      mode,
      repositoryRoot: archiveRoot(8),
      sourceLockPath: epochEightRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.state, 'complete')
  }
})

test('keeps successor states forward-only and forbids mutable source-lock pointers', () => {
  const states = ['acquiring', 'patching', 'complete']
  const allowed = new Set(['acquiring:patching', 'patching:complete'])
  for (const [fromIndex, from] of states.entries()) {
    for (const [toIndex, to] of states.entries()) {
      assert.equal(allowed.has(`${from}:${to}`), toIndex === fromIndex + 1)
    }
  }

  const entries = fs.readdirSync(sourceLockDirectory)
  for (const pointer of [
    'active',
    'active.json',
    'current',
    'current.json',
    'latest',
    'latest.json'
  ]) {
    assert.equal(entries.includes(pointer), false, `mutable pointer is forbidden: ${pointer}`)
  }
})

test('selects and validates only the fixed epoch-8 managed CLI engine successor', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochEightRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochEightRelativePath, through: null }
  )
  const epochEight = JSON.parse(fs.readFileSync(epochEightPath, 'utf8'))
  const report = verifier.validateSourceLock({
    lock: epochEight,
    mode: 'acquisition',
    repositoryRoot: archiveRoot(8),
    sourceLockPath: epochEightRelativePath,
    through: null
  })
  assert.equal(report.status, 'pass')
  assert.equal(report.lockSchemaVersion, 8)
  assert.equal(report.lockEpoch, 8)
  assert.deepEqual(report.predecessor, epochEight.predecessor)

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-8.json',
    epochEightPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})

test('uses fixed epoch-30 as the default release authority', () => {
  const result = spawnSync(process.execPath, [verifierPath, '--mode=release'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    shell: false
  })

  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.status, 'pass')
  assert.equal(report.mode, 'release')
  assert.equal(report.lockSchemaVersion, 30)
  assert.equal(report.lockEpoch, 30)
  assert.equal(report.patches.length, 47)
})
