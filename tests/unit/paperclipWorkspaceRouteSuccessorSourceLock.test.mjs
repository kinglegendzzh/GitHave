import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochFivePath = path.join(sourceLockDirectory, 'epoch-5.json')
const epochSixPath = path.join(sourceLockDirectory, 'epoch-6.json')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const epochSixRelativePath = 'vendor/paperclip/source-locks/epoch-6.json'

const EPOCH_FIVE_RAW_SHA256 =
  'e1ac09026a585a1c27acd9a98eca84983c2d9dec26c6c3fc8849a25cfc6e06f2'
const WORKSPACE_ROUTE_ISOLATION_PATCH_SHA256 =
  'd6389b37769413af44ebf8fe8334380fcd27995c9336c61e46c6c45e4185c78f'

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

test('locks the workspace route tail into the complete epoch-6 authority', async () => {
  assert.equal(
    fs.existsSync(epochSixPath),
    true,
    'vendor/paperclip/source-locks/epoch-6.json must exist'
  )

  const stats = fs.lstatSync(epochSixPath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochFiveBytes = fs.readFileSync(epochFivePath)
  assert.equal(sha256(epochFiveBytes), EPOCH_FIVE_RAW_SHA256, 'epoch-5 bytes drifted')
  const epochFive = JSON.parse(epochFiveBytes)
  const epochSix = JSON.parse(fs.readFileSync(epochSixPath, 'utf8'))

  assert.equal(epochFive.schemaVersion, 5)
  assert.equal(epochFive.lockEpoch, 5)
  assert.equal(epochFive.state, 'complete')
  assert.equal(epochSix.state, 'complete')
  assert.deepEqual(
    Object.keys(epochSix).sort(compareCodePoints),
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
  assert.equal(epochSix.schemaVersion, 6)
  assert.equal(epochSix.lockEpoch, 6)
  assert.deepEqual(epochSix.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-5.json',
    sha256: EPOCH_FIVE_RAW_SHA256
  })
  assert.deepEqual(epochSix.source, epochFive.source)
  assert.deepEqual(epochSix.toolchain, epochFive.toolchain)
  assert.deepEqual(epochSix.pristine, epochFive.pristine)
  assert.deepEqual(epochSix.license, epochFive.license)
  assert.deepEqual(epochSix.coreExecutablePlugins, epochFive.coreExecutablePlugins)
  assert.deepEqual(epochSix.anchorManifest, epochFive.anchorManifest)
  assert.deepEqual(epochSix.skillImport, epochFive.skillImport)
  assert.deepEqual(epochSix.operationCatalog, epochFive.operationCatalog)
  assert.deepEqual(epochSix.operationSchemaRegistry, epochFive.operationSchemaRegistry)
  assert.equal(
    epochSix.operationCatalog.coverageEvidenceDigest,
    epochFive.operationCatalog.coverageEvidenceDigest
  )
  assert.deepEqual(epochSix.patches, [
    ...epochFive.patches,
    {
      file: 'vendor/paperclip/patches/1005-workspace-route-isolation.patch',
      sha256: WORKSPACE_ROUTE_ISOLATION_PATCH_SHA256
    }
  ])
  assert.equal(epochSix.patches.length, 13)
  for (const patchRecord of epochSix.patches) {
    assert.equal(sha256(fs.readFileSync(path.join(repositoryRoot, patchRecord.file))), patchRecord.sha256)
  }

  assert.equal(Object.hasOwn(epochSix, 'runtimeManifest'), false)

  const verifier = await import(pathToFileURL(verifierPath).href)
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochSix,
      mode,
      repositoryRoot: archiveRoot(6),
      sourceLockPath: epochSixRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.lockSchemaVersion, 6)
    assert.equal(report.lockEpoch, 6)
    assert.equal(report.state, 'complete')
    assert.deepEqual(report.predecessor, epochSix.predecessor)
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

test('selects and validates the fixed epoch-6 workspace route archive path', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochSixRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochSixRelativePath, through: null }
  )
  const epochSix = JSON.parse(fs.readFileSync(epochSixPath, 'utf8'))
  const report = verifier.validateSourceLock({
    lock: epochSix,
    mode: 'acquisition',
    repositoryRoot: archiveRoot(6),
    sourceLockPath: epochSixRelativePath,
    through: null
  })
  assert.equal(report.status, 'pass')
  assert.equal(report.lockSchemaVersion, 6)
  assert.equal(report.lockEpoch, 6)
  assert.deepEqual(report.predecessor, epochSix.predecessor)

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-6.json',
    epochSixPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
