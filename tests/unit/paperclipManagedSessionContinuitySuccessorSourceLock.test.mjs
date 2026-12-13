import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochNinePath = path.join(sourceLockDirectory, 'epoch-9.json')
const epochTenPath = path.join(sourceLockDirectory, 'epoch-10.json')
const epochTenRelativePath = 'vendor/paperclip/source-locks/epoch-10.json'
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const patchRunnerPath = path.join(repositoryRoot, 'scripts/paperclip/test-patches.mjs')
const acquisitionPath = path.join(repositoryRoot, 'scripts/paperclip/acquire-upstream.mjs')
const EPOCH_NINE_RAW_SHA256 =
  '77472556fdd6c6f5afa491739caf5121b149fd7e72e92d9dc4e1b6806ab8a1b7'
const MANAGED_SESSION_CONTINUITY_PATCH_SHA256 =
  '20401a092e5593a142b60994dcdb3a607891036e4c19886440c98c99e7a21838'

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const compareCodePoints = (left, right) => (left < right ? -1 : left > right ? 1 : 0)

test('completes epoch-10 with one managed session continuity patch appended to immutable epoch-9', async () => {
  const epochNineBytes = fs.readFileSync(epochNinePath)
  assert.equal(sha256(epochNineBytes), EPOCH_NINE_RAW_SHA256, 'epoch-9 bytes drifted')
  const epochNine = JSON.parse(epochNineBytes)
  assert.equal(epochNine.schemaVersion, 9)
  assert.equal(epochNine.lockEpoch, 9)
  assert.equal(epochNine.state, 'complete')

  assert.equal(
    fs.existsSync(epochTenPath),
    true,
    'P5-H16 RED: vendor/paperclip/source-locks/epoch-10.json does not exist'
  )
  const stats = fs.lstatSync(epochTenPath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochTen = JSON.parse(fs.readFileSync(epochTenPath, 'utf8'))
  assert.equal(epochTen.schemaVersion, 10)
  assert.equal(epochTen.lockEpoch, 10)
  assert.equal(epochTen.state, 'complete')
  assert.deepEqual(
    Object.keys(epochTen).sort(compareCodePoints),
    [
      'anchorManifest',
      'schemaVersion',
      'lockEpoch',
      'state',
      'predecessor',
      'source',
      'toolchain',
      'pristine',
      'license',
      'coreExecutablePlugins',
      'operationCatalog',
      'operationSchemaRegistry',
      'patches',
      'skillImport'
    ].sort(compareCodePoints)
  )
  assert.deepEqual(epochTen.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-9.json',
    sha256: EPOCH_NINE_RAW_SHA256
  })
  assert.deepEqual(epochTen.source, epochNine.source)
  assert.deepEqual(epochTen.toolchain, epochNine.toolchain)
  assert.deepEqual(epochTen.pristine, epochNine.pristine)
  assert.deepEqual(epochTen.license, epochNine.license)
  assert.deepEqual(epochTen.coreExecutablePlugins, epochNine.coreExecutablePlugins)
  assert.deepEqual(epochTen.anchorManifest, epochNine.anchorManifest)
  assert.deepEqual(epochTen.operationCatalog, epochNine.operationCatalog)
  assert.deepEqual(epochTen.operationSchemaRegistry, epochNine.operationSchemaRegistry)
  assert.deepEqual(epochTen.skillImport, epochNine.skillImport)
  assert.deepEqual(epochTen.patches, [
    ...epochNine.patches,
    {
      file: 'vendor/paperclip/patches/1009-managed-workspace-session-continuity.patch',
      sha256: MANAGED_SESSION_CONTINUITY_PATCH_SHA256
    }
  ])
  assert.equal(epochTen.patches.length, 17)
  for (const patch of epochTen.patches) {
    const bytes = fs.readFileSync(path.join(repositoryRoot, patch.file))
    assert.equal(sha256(bytes), patch.sha256, `${patch.file} bytes drifted`)
  }
  assert.equal(Object.hasOwn(epochTen, 'runtimeManifest'), false)

  const verifier = await import(pathToFileURL(verifierPath).href)
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochTen,
      mode,
      repositoryRoot: archiveRoot(10),
      sourceLockPath: epochTenRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.lockEpoch, 10)
    assert.equal(report.state, 'complete')
    assert.equal(report.patches.length, 17)
  }
})

test('retains epoch-10 archive validation and the closed continuity suite in successor tooling', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochTenRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochTenRelativePath, through: null }
  )
  const patchRunner = await import(pathToFileURL(patchRunnerPath).href)
  assert.equal(
    patchRunner.ACTIVE_SOURCE_LOCK_PATH,
    'vendor/paperclip/source-locks/epoch-30.json'
  )
  assert.equal(
    patchRunner.SUPPORTED_PATCH_TESTS.includes('managed-workspace-session-continuity'),
    true
  )

  const acquisition = await import(pathToFileURL(acquisitionPath).href)
  assert.deepEqual(
    acquisition.parseArguments([
      `--source-lock=${epochTenRelativePath}`,
      '--promote-predecessor-store',
      '--offline'
    ]),
    {
      action: 'promote-predecessor-store',
      mode: 'offline',
      sourceLockPath: epochTenRelativePath
    }
  )

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-10.json',
    epochTenPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
