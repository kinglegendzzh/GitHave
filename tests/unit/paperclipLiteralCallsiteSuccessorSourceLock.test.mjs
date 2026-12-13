import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochSixPath = path.join(sourceLockDirectory, 'epoch-6.json')
const epochSevenPath = path.join(sourceLockDirectory, 'epoch-7.json')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const epochSevenRelativePath = 'vendor/paperclip/source-locks/epoch-7.json'

const EPOCH_SIX_RAW_SHA256 =
  '574be0c70cef4627039347b6e9107437c52974d91ea6d6899f7540078cfbda1d'
const LITERAL_CALLSITE_PATCH_SHA256 =
  'eb0dae550edbe594063aa320e2e93d56ceb77779d725aa734841f632b91de573'

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

test('completes epoch-7 with one literal-callsite patch appended to immutable epoch-6', async () => {
  assert.equal(
    fs.existsSync(epochSevenPath),
    true,
    'vendor/paperclip/source-locks/epoch-7.json must exist'
  )

  const stats = fs.lstatSync(epochSevenPath)
  assert.equal(stats.isFile(), true)
  assert.equal(stats.isSymbolicLink(), false)

  const epochSixBytes = fs.readFileSync(epochSixPath)
  assert.equal(sha256(epochSixBytes), EPOCH_SIX_RAW_SHA256, 'epoch-6 bytes drifted')
  const epochSix = JSON.parse(epochSixBytes)
  const epochSeven = JSON.parse(fs.readFileSync(epochSevenPath, 'utf8'))

  assert.equal(epochSix.schemaVersion, 6)
  assert.equal(epochSix.lockEpoch, 6)
  assert.equal(epochSix.state, 'complete')
  assert.equal(epochSeven.schemaVersion, 7)
  assert.equal(epochSeven.lockEpoch, 7)
  assert.equal(epochSeven.state, 'complete')
  assert.deepEqual(
    Object.keys(epochSeven).sort(compareCodePoints),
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
  assert.deepEqual(epochSeven.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-6.json',
    sha256: EPOCH_SIX_RAW_SHA256
  })
  assert.deepEqual(epochSeven.source, epochSix.source)
  assert.deepEqual(epochSeven.toolchain, epochSix.toolchain)
  assert.deepEqual(epochSeven.pristine, epochSix.pristine)
  assert.deepEqual(epochSeven.license, epochSix.license)
  assert.deepEqual(epochSeven.coreExecutablePlugins, epochSix.coreExecutablePlugins)
  assert.deepEqual(epochSeven.anchorManifest, epochSix.anchorManifest)
  assert.deepEqual(epochSeven.operationCatalog, epochSix.operationCatalog)
  assert.deepEqual(epochSeven.operationSchemaRegistry, epochSix.operationSchemaRegistry)
  assert.deepEqual(epochSeven.skillImport, epochSix.skillImport)
  assert.deepEqual(epochSeven.patches, [
    ...epochSix.patches,
    {
      file: 'vendor/paperclip/patches/1006-literal-operation-callsites.patch',
      sha256: LITERAL_CALLSITE_PATCH_SHA256
    }
  ])
  assert.equal(epochSeven.patches.length, 14)
  for (const patch of epochSeven.patches) {
    const patchBytes = fs.readFileSync(path.join(repositoryRoot, patch.file))
    assert.equal(sha256(patchBytes), patch.sha256, `${patch.file} bytes drifted`)
  }

  for (const forbiddenRootKey of ['runtimeManifest']) {
    assert.equal(Object.hasOwn(epochSeven, forbiddenRootKey), false)
  }

  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(verifier.parseArguments([`--source-lock=${epochSevenRelativePath}`]), {
    mode: 'default',
    sourceLockPath: epochSevenRelativePath,
    through: null
  })
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochSeven,
      mode,
      repositoryRoot: archiveRoot(7),
      sourceLockPath: epochSevenRelativePath,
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

test('selects and validates only the fixed epoch-7 literal-callsite successor', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochSevenRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochSevenRelativePath, through: null }
  )
  const epochSeven = JSON.parse(fs.readFileSync(epochSevenPath, 'utf8'))
  const report = verifier.validateSourceLock({
    lock: epochSeven,
    mode: 'acquisition',
    repositoryRoot: archiveRoot(7),
    sourceLockPath: epochSevenRelativePath,
    through: null
  })
  assert.equal(report.status, 'pass')
  assert.equal(report.lockSchemaVersion, 7)
  assert.equal(report.lockEpoch, 7)
  assert.deepEqual(report.predecessor, epochSeven.predecessor)

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-7.json',
    epochSevenPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})

test('keeps immutable epoch-1 release authority valid beside the one fixed epoch-7 candidate', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  const epochOne = JSON.parse(
    fs.readFileSync(path.join(sourceLockDirectory, 'epoch-1.json'), 'utf8')
  )

  assert.doesNotThrow(() =>
    verifier.validateSourceLock({
      lock: epochOne,
      mode: 'release',
      repositoryRoot: archiveRoot(1),
      sourceLockPath: 'vendor/paperclip/source-locks/epoch-1.json',
      through: null
    })
  )
})
