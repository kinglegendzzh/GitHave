import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochEightPath = path.join(sourceLockDirectory, 'epoch-8.json')
const epochNinePath = path.join(sourceLockDirectory, 'epoch-9.json')
const epochNineRelativePath = 'vendor/paperclip/source-locks/epoch-9.json'
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const EPOCH_EIGHT_RAW_SHA256 =
  '40d7075efbae14d466323776c14895f563680b489818b1ff4d89ed9e897bd843'
const VERIFIED_CLI_AUTHORITY_PATCH_SHA256 =
  '6ccf36411b5c7f43b61584b6b893069e7ce841cec36b926ae7c1f75c7d5af53e'

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const compareCodePoints = (left, right) => (left < right ? -1 : left > right ? 1 : 0)

test('completes epoch-9 with one verified CLI authority patch appended to immutable epoch-8', async () => {
  assert.equal(
    fs.existsSync(epochNinePath),
    true,
    'vendor/paperclip/source-locks/epoch-9.json must exist'
  )
  const stats = fs.lstatSync(epochNinePath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochEightBytes = fs.readFileSync(epochEightPath)
  assert.equal(sha256(epochEightBytes), EPOCH_EIGHT_RAW_SHA256, 'epoch-8 bytes drifted')
  const epochEight = JSON.parse(epochEightBytes)
  const epochNine = JSON.parse(fs.readFileSync(epochNinePath, 'utf8'))

  assert.equal(epochEight.schemaVersion, 8)
  assert.equal(epochEight.lockEpoch, 8)
  assert.equal(epochEight.state, 'complete')
  assert.equal(epochNine.schemaVersion, 9)
  assert.equal(epochNine.lockEpoch, 9)
  assert.equal(epochNine.state, 'complete')
  assert.deepEqual(
    Object.keys(epochNine).sort(compareCodePoints),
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
  assert.deepEqual(epochNine.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-8.json',
    sha256: EPOCH_EIGHT_RAW_SHA256
  })
  assert.deepEqual(epochNine.source, epochEight.source)
  assert.deepEqual(epochNine.toolchain, epochEight.toolchain)
  assert.deepEqual(epochNine.pristine, epochEight.pristine)
  assert.deepEqual(epochNine.license, epochEight.license)
  assert.deepEqual(epochNine.coreExecutablePlugins, epochEight.coreExecutablePlugins)
  assert.deepEqual(epochNine.anchorManifest, epochEight.anchorManifest)
  assert.deepEqual(epochNine.operationCatalog, epochEight.operationCatalog)
  assert.deepEqual(epochNine.operationSchemaRegistry, epochEight.operationSchemaRegistry)
  assert.deepEqual(epochNine.skillImport, epochEight.skillImport)
  assert.deepEqual(epochNine.patches, [
    ...epochEight.patches,
    {
      file: 'vendor/paperclip/patches/1008-verified-cli-executable-authority.patch',
      sha256: VERIFIED_CLI_AUTHORITY_PATCH_SHA256
    }
  ])
  assert.equal(epochNine.patches.length, 16)
  for (const patch of epochNine.patches) {
    const bytes = fs.readFileSync(path.join(repositoryRoot, patch.file))
    assert.equal(sha256(bytes), patch.sha256, `${patch.file} bytes drifted`)
  }

  assert.equal(Object.hasOwn(epochNine, 'runtimeManifest'), false)

  const verifier = await import(pathToFileURL(verifierPath).href)
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochNine,
      mode,
      repositoryRoot: archiveRoot(9),
      sourceLockPath: epochNineRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.state, 'complete')
    assert.equal(report.patches.length, 16)
  }
})

test('keeps epoch-9 forward-only and has no mutable source-lock pointer', () => {
  const states = ['acquiring', 'patching', 'complete']
  const transitions = new Set(['acquiring:patching', 'patching:complete'])
  for (const [fromIndex, from] of states.entries()) {
    for (const [toIndex, to] of states.entries()) {
      assert.equal(transitions.has(`${from}:${to}`), toIndex === fromIndex + 1)
    }
  }
  const entries = new Set(fs.readdirSync(sourceLockDirectory))
  for (const pointer of ['active', 'active.json', 'current', 'current.json', 'latest', 'latest.json']) {
    assert.equal(entries.has(pointer), false, `mutable pointer is forbidden: ${pointer}`)
  }
})

test('selects only the fixed epoch-9 verified CLI authority successor', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochNineRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochNineRelativePath, through: null }
  )
  const epochNine = JSON.parse(fs.readFileSync(epochNinePath, 'utf8'))
  const report = verifier.validateSourceLock({
    lock: epochNine,
    mode: 'acquisition',
    repositoryRoot: archiveRoot(9),
    sourceLockPath: epochNineRelativePath,
    through: null
  })
  assert.equal(report.status, 'pass')
  assert.equal(report.lockSchemaVersion, 9)
  assert.equal(report.lockEpoch, 9)
  assert.equal(report.state, 'complete')
  assert.deepEqual(report.predecessor, epochNine.predecessor)

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-9.json',
    epochNinePath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})

test('keeps the immutable epoch-8 release replay valid beside its one fixed epoch-9 candidate', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  const epochEight = JSON.parse(fs.readFileSync(epochEightPath, 'utf8'))
  const report = verifier.validateSourceLock({
    lock: epochEight,
    mode: 'release',
    repositoryRoot: archiveRoot(8),
    sourceLockPath: 'vendor/paperclip/source-locks/epoch-8.json',
    through: null
  })
  assert.equal(report.status, 'pass')
  assert.equal(report.lockEpoch, 8)
  assert.equal(report.state, 'complete')
})
