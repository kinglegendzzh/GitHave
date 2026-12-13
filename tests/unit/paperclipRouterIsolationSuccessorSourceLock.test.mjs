import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochThreePath = path.join(sourceLockDirectory, 'epoch-3.json')
const epochFourPath = path.join(sourceLockDirectory, 'epoch-4.json')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const epochFourRelativePath = 'vendor/paperclip/source-locks/epoch-4.json'

const PAPERCLIP_REMOTE = 'https://github.com/paperclipai/paperclip.git'
const PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const EPOCH_THREE_RAW_SHA256 =
  '49f89aaab6fc2cd26b9dcee7bb65043a34e2c8ef54efeb587674058606b71f9f'
const WORLD_ROUTER_ISOLATION_PATCH_SHA256 =
  '9eb1f43d08c43061e7034ac72fd12ec5ceaefd01dd99ea901340a484e6f8d79f'

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function exactKeys(value, expected, label) {
  assert.equal(value !== null && typeof value === 'object' && !Array.isArray(value), true, label)
  assert.deepEqual(
    Object.keys(value).sort(compareCodePoints),
    [...expected].sort(compareCodePoints)
  )
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

test('locks the exact router isolation tail into the complete epoch-4 authority', async () => {
  assert.equal(
    fs.existsSync(epochFourPath),
    true,
    'vendor/paperclip/source-locks/epoch-4.json must exist'
  )

  const epochFourStats = fs.lstatSync(epochFourPath)
  assert.equal(epochFourStats.isFile(), true, 'epoch-4 source lock must be a regular file')
  assert.equal(epochFourStats.isSymbolicLink(), false, 'epoch-4 source lock must not be a symlink')

  const epochThreeBytes = fs.readFileSync(epochThreePath)
  assert.equal(sha256(epochThreeBytes), EPOCH_THREE_RAW_SHA256, 'epoch-3 predecessor bytes drifted')
  const epochThree = JSON.parse(epochThreeBytes)
  const epochFour = JSON.parse(fs.readFileSync(epochFourPath, 'utf8'))

  assert.equal(epochThree.schemaVersion, 3)
  assert.equal(epochThree.lockEpoch, 3)
  assert.equal(epochThree.state, 'complete')
  assert.equal(epochFour.schemaVersion, 4)
  assert.equal(epochFour.lockEpoch, 4)
  assert.equal(epochFour.state, 'complete')
  exactKeys(
    epochFour,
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
    ],
    'epoch-4 complete root must be closed'
  )
  assert.deepEqual(epochFour.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-3.json',
    sha256: EPOCH_THREE_RAW_SHA256
  })
  assert.deepEqual(epochFour.source, {
    remote: PAPERCLIP_REMOTE,
    commit: PAPERCLIP_COMMIT,
    tree: PAPERCLIP_TREE
  })
  assert.deepEqual(epochFour.toolchain, { node: '>=20', pnpm: '9.15.4' })
  assert.deepEqual(epochFour.pristine, epochThree.pristine)
  assert.deepEqual(epochFour.license, epochThree.license)
  assert.deepEqual(epochFour.coreExecutablePlugins, epochThree.coreExecutablePlugins)
  assert.deepEqual(epochFour.anchorManifest, epochThree.anchorManifest)
  assert.deepEqual(epochFour.skillImport, epochThree.skillImport)
  assert.deepEqual(epochFour.operationCatalog, epochThree.operationCatalog)
  assert.deepEqual(epochFour.operationSchemaRegistry, epochThree.operationSchemaRegistry)
  assert.deepEqual(epochFour.patches, [
    ...epochThree.patches,
    {
      file: 'vendor/paperclip/patches/1003-world-router-isolation.patch',
      sha256: WORLD_ROUTER_ISOLATION_PATCH_SHA256
    }
  ])
  assert.equal(
    sha256(
      fs.readFileSync(
        path.join(repositoryRoot, 'vendor/paperclip/patches/1003-world-router-isolation.patch')
      )
    ),
    WORLD_ROUTER_ISOLATION_PATCH_SHA256
  )

  const verifier = await import(pathToFileURL(verifierPath).href)
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochFour,
      mode,
      repositoryRoot: archiveRoot(4),
      sourceLockPath: epochFourRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.lockSchemaVersion, 4)
    assert.equal(report.lockEpoch, 4)
    assert.deepEqual(report.predecessor, epochFour.predecessor)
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
    assert.equal(entries.includes(pointer), false, `mutable source-lock pointer is forbidden: ${pointer}`)
  }
})

test('selects only the fixed epoch-4 router-isolation successor path', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments([`--source-lock=${epochFourRelativePath}`]),
    {
      mode: 'default',
      sourceLockPath: epochFourRelativePath,
      through: null
    }
  )
  assert.deepEqual(
    verifier.parseArguments(['--mode=release', `--source-lock=${epochFourRelativePath}`]),
    {
      mode: 'release',
      sourceLockPath: epochFourRelativePath,
      through: null
    }
  )

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-4.json',
    epochFourPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
