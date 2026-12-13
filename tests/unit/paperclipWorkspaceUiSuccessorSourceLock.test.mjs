import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochFourPath = path.join(sourceLockDirectory, 'epoch-4.json')
const epochFivePath = path.join(sourceLockDirectory, 'epoch-5.json')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const epochFiveRelativePath = 'vendor/paperclip/source-locks/epoch-5.json'

const EPOCH_FOUR_RAW_SHA256 =
  '56cb7b8ff520716ffa403dbac1edce2d4dacbd3a37cce33967d2ae39a59b32b2'
const EMBEDDED_WORKSPACE_UI_PATCH_SHA256 =
  '50004278879141ec62585574c5b5d8f4a896388e94c54c824f1a922038303579'

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

test('locks the exact workspace UI tail into the complete epoch-5 authority', async () => {
  assert.equal(
    fs.existsSync(epochFivePath),
    true,
    'vendor/paperclip/source-locks/epoch-5.json must exist'
  )

  const stats = fs.lstatSync(epochFivePath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochFourBytes = fs.readFileSync(epochFourPath)
  assert.equal(sha256(epochFourBytes), EPOCH_FOUR_RAW_SHA256, 'epoch-4 bytes drifted')
  const epochFour = JSON.parse(epochFourBytes)
  const epochFive = JSON.parse(fs.readFileSync(epochFivePath, 'utf8'))

  assert.equal(epochFour.schemaVersion, 4)
  assert.equal(epochFour.lockEpoch, 4)
  assert.equal(epochFour.state, 'complete')
  assert.equal(epochFive.state, 'complete')
  assert.deepEqual(
    Object.keys(epochFive).sort(compareCodePoints),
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
  assert.equal(epochFive.schemaVersion, 5)
  assert.equal(epochFive.lockEpoch, 5)
  assert.deepEqual(epochFive.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-4.json',
    sha256: EPOCH_FOUR_RAW_SHA256
  })
  assert.deepEqual(epochFive.source, epochFour.source)
  assert.deepEqual(epochFive.toolchain, epochFour.toolchain)
  assert.deepEqual(epochFive.pristine, epochFour.pristine)
  assert.deepEqual(epochFive.license, epochFour.license)
  assert.deepEqual(epochFive.coreExecutablePlugins, epochFour.coreExecutablePlugins)
  assert.deepEqual(epochFive.anchorManifest, epochFour.anchorManifest)
  assert.deepEqual(epochFive.skillImport, epochFour.skillImport)
  assert.deepEqual(epochFive.operationCatalog, epochFour.operationCatalog)
  assert.deepEqual(epochFive.operationSchemaRegistry, epochFour.operationSchemaRegistry)
  assert.equal(
    epochFive.operationCatalog.coverageEvidenceDigest,
    epochFour.operationCatalog.coverageEvidenceDigest
  )
  assert.deepEqual(epochFive.patches, [
    ...epochFour.patches,
    {
      file: 'vendor/paperclip/patches/1004-embedded-workspace-ui.patch',
      sha256: EMBEDDED_WORKSPACE_UI_PATCH_SHA256
    }
  ])
  assert.equal(epochFive.patches.length, 12)
  for (const patchRecord of epochFive.patches) {
    const patchBytes = fs.readFileSync(path.join(repositoryRoot, patchRecord.file))
    assert.equal(sha256(patchBytes), patchRecord.sha256)
  }
  const verifier = await import(pathToFileURL(verifierPath).href)
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochFive,
      mode,
      repositoryRoot: archiveRoot(5),
      sourceLockPath: epochFiveRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.lockSchemaVersion, 5)
    assert.equal(report.lockEpoch, 5)
    assert.deepEqual(report.predecessor, epochFive.predecessor)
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

test('selects and validates only the fixed complete epoch-5 workspace UI successor', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments([`--source-lock=${epochFiveRelativePath}`]),
    { mode: 'default', sourceLockPath: epochFiveRelativePath, through: null }
  )
  assert.deepEqual(
    verifier.parseArguments(['--mode=release', `--source-lock=${epochFiveRelativePath}`]),
    { mode: 'release', sourceLockPath: epochFiveRelativePath, through: null }
  )
  const epochFive = JSON.parse(fs.readFileSync(epochFivePath, 'utf8'))
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochFive,
      mode,
      repositoryRoot: archiveRoot(5),
      sourceLockPath: epochFiveRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.lockSchemaVersion, 5)
    assert.equal(report.lockEpoch, 5)
    assert.deepEqual(report.predecessor, epochFive.predecessor)
  }

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-5.json',
    epochFivePath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
