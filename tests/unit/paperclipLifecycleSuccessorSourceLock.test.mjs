import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochTwoPath = path.join(sourceLockDirectory, 'epoch-2.json')
const epochThreePath = path.join(sourceLockDirectory, 'epoch-3.json')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const epochTwoRelativePath = 'vendor/paperclip/source-locks/epoch-2.json'
const epochThreeRelativePath = 'vendor/paperclip/source-locks/epoch-3.json'
const epochFourRelativePath = 'vendor/paperclip/source-locks/epoch-4.json'

const PAPERCLIP_REMOTE = 'https://github.com/paperclipai/paperclip.git'
const PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const EPOCH_TWO_RAW_SHA256 = '0772284fb9e87f77a038e8db41bf1c8aba58f4d77a75384bab29dd9ad0b49695'
const WORLD_LIFECYCLE_PATCH_SHA256 =
  '22644cca64c7651644435ec3d1e47ea14cc46ab5ef1d28003d6adab01e379c57'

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

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function expectCode(...codes) {
  return (error) => codes.includes(error?.code)
}

test('locks the exact lifecycle patch tail into the complete epoch-3 authority', async () => {
  assert.equal(
    fs.existsSync(epochThreePath),
    true,
    'vendor/paperclip/source-locks/epoch-3.json must exist'
  )

  const epochThreeStats = fs.lstatSync(epochThreePath)
  assert.equal(epochThreeStats.isFile(), true, 'epoch-3 source lock must be a regular file')
  assert.equal(epochThreeStats.isSymbolicLink(), false, 'epoch-3 source lock must not be a symlink')

  const epochTwoBytes = fs.readFileSync(epochTwoPath)
  assert.equal(sha256(epochTwoBytes), EPOCH_TWO_RAW_SHA256, 'epoch-2 predecessor bytes drifted')

  const epochTwo = JSON.parse(epochTwoBytes)
  const epochThree = JSON.parse(fs.readFileSync(epochThreePath, 'utf8'))
  assert.equal(epochThree.schemaVersion, 3)
  assert.equal(epochThree.lockEpoch, 3)
  assert.equal(epochThree.state, 'complete')
  exactKeys(
    epochThree,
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
    'epoch-3 complete root must be closed'
  )
  assert.deepEqual(epochThree.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-2.json',
    sha256: EPOCH_TWO_RAW_SHA256
  })
  assert.deepEqual(epochThree.source, {
    remote: PAPERCLIP_REMOTE,
    commit: PAPERCLIP_COMMIT,
    tree: PAPERCLIP_TREE
  })
  assert.deepEqual(epochThree.toolchain, { node: '>=20', pnpm: '9.15.4' })
  assert.deepEqual(epochThree.pristine, epochTwo.pristine)
  assert.deepEqual(epochThree.license, epochTwo.license)
  assert.deepEqual(epochThree.coreExecutablePlugins, epochTwo.coreExecutablePlugins)
  assert.deepEqual(epochThree.anchorManifest, epochTwo.anchorManifest)
  assert.deepEqual(epochThree.skillImport, epochTwo.skillImport)
  assert.deepEqual(epochThree.operationCatalog, epochTwo.operationCatalog)
  assert.deepEqual(epochThree.operationSchemaRegistry, epochTwo.operationSchemaRegistry)
  assert.deepEqual(epochThree.patches, [
    ...epochTwo.patches,
    {
      file: 'vendor/paperclip/patches/1002-world-lifecycle-adapter.patch',
      sha256: WORLD_LIFECYCLE_PATCH_SHA256
    }
  ])
  assert.equal(
    sha256(
      fs.readFileSync(
        path.join(repositoryRoot, 'vendor/paperclip/patches/1002-world-lifecycle-adapter.patch')
      )
    ),
    WORLD_LIFECYCLE_PATCH_SHA256
  )

  const verifier = await import(pathToFileURL(verifierPath).href)
  for (const mode of ['default', 'release']) {
    const report = verifier.validateSourceLock({
      lock: epochThree,
      mode,
      repositoryRoot: archiveRoot(3),
      sourceLockPath: epochThreeRelativePath,
      through: null
    })
    assert.equal(report.status, 'pass')
    assert.equal(report.lockSchemaVersion, 3)
    assert.equal(report.lockEpoch, 3)
    assert.deepEqual(report.predecessor, epochThree.predecessor)
    assert.deepEqual(report.operationCatalog, epochTwo.operationCatalog)
  }
})

test('fails closed on epoch-3 predecessor, lifecycle patch, and operation authority drift', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  const epochThree = JSON.parse(fs.readFileSync(epochThreePath, 'utf8'))
  if (epochThree.state !== 'complete') return
  const mutations = [
    (lock) => {
      lock.predecessor.sha256 = '0'.repeat(64)
    },
    (lock) => {
      lock.patches.at(-1).sha256 = '0'.repeat(64)
    },
    (lock) => {
      lock.operationCatalog.canonicalSha256 = '0'.repeat(64)
    },
    (lock) => {
      lock.operationSchemaRegistry.canonicalSha256 = '0'.repeat(64)
    }
  ]
  for (const mutate of mutations) {
    const drifted = clone(epochThree)
    mutate(drifted)
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: drifted,
          mode: 'release',
          repositoryRoot: archiveRoot(3),
          sourceLockPath: epochThreeRelativePath,
          through: null
        }),
      expectCode(
        'INVALID_SOURCE_LOCK',
        'PATCH_DIGEST_MISMATCH',
        'SOURCE_LOCK_PREDECESSOR_MISMATCH',
        'SOURCE_LOCK_CATALOG_MISMATCH',
        'SOURCE_LOCK_SCHEMA_REGISTRY_MISMATCH'
      )
    )
  }
})

test('keeps lifecycle successor state transitions forward-only without mutable discovery', () => {
  const states = ['acquiring', 'patching', 'complete']
  const allowedTransitions = new Set(['acquiring:patching', 'patching:complete'])
  for (const [fromIndex, from] of states.entries()) {
    for (const [toIndex, to] of states.entries()) {
      assert.equal(
        allowedTransitions.has(`${from}:${to}`),
        toIndex === fromIndex + 1,
        `${from} → ${to} transition policy drifted`
      )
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
    assert.equal(
      entries.includes(pointer),
      false,
      `mutable source-lock pointer is forbidden: ${pointer}`
    )
  }
})

test('selects the fixed epoch-3 archive without blocking its fixed epoch-4 successor', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochThreeRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochThreeRelativePath, through: null }
  )
  assert.deepEqual(verifier.parseArguments([`--source-lock=${epochThreeRelativePath}`]), {
    mode: 'default',
    sourceLockPath: epochThreeRelativePath,
    through: null
  })
  assert.deepEqual(
    verifier.parseArguments(['--mode=release', `--source-lock=${epochThreeRelativePath}`]),
    { mode: 'release', sourceLockPath: epochThreeRelativePath, through: null }
  )
  assert.deepEqual(
    verifier.parseArguments([
      '--mode=patch-prefix',
      '--through=1001-locked-operation-transport.patch',
      `--source-lock=${epochThreeRelativePath}`
    ]),
    {
      mode: 'patch-prefix',
      sourceLockPath: epochThreeRelativePath,
      through: '1001-locked-operation-transport.patch'
    }
  )
  assert.deepEqual(
    verifier.parseArguments(['--mode=release', `--source-lock=${epochTwoRelativePath}`]),
    { mode: 'release', sourceLockPath: epochTwoRelativePath, through: null }
  )
  assert.deepEqual(
    verifier.parseArguments(['--mode=release', `--source-lock=${epochFourRelativePath}`]),
    { mode: 'release', sourceLockPath: epochFourRelativePath, through: null }
  )

  for (const sourceLockPath of [
    'vendor/paperclip/source-locks',
    'vendor/paperclip/source-locks/latest.json',
    '../epoch-3.json',
    epochThreePath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      (error) => error?.code === 'INVALID_ARGUMENTS'
    )
  }
})
