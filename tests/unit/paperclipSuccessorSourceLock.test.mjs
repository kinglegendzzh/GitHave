import { archiveRoot } from './paperclipArchive.test.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockRoot = path.join(repositoryRoot, 'vendor/paperclip')
const legacyLockPath = path.join(sourceLockRoot, 'paperclip.source-lock.json')
const epochOnePath = path.join(sourceLockRoot, 'source-locks/epoch-1.json')
const epochTwoPath = path.join(sourceLockRoot, 'source-locks/epoch-2.json')
const verifierPath = path.join(repositoryRoot, 'scripts/paperclip/verify-source-lock.mjs')
const operationVerifierPath = path.join(
  repositoryRoot,
  'scripts/paperclip/verify-operation-catalog.mjs'
)
const epochOneRelativePath = 'vendor/paperclip/source-locks/epoch-1.json'
const epochTwoRelativePath = 'vendor/paperclip/source-locks/epoch-2.json'
const epochOneCatalogArchiveRelativePath =
  'vendor/paperclip/source-locks/epoch-1.operation-catalog.json'
const epochTwoThroughThirteenCatalogArchiveRelativePath =
  'vendor/paperclip/source-locks/epoch-2-through-13.operation-catalog.json'
const epochTwoThroughThirteenSchemaArchiveRelativePath =
  'vendor/paperclip/source-locks/epoch-2-through-13.operation-schemas.json'

const PAPERCLIP_REMOTE = 'https://github.com/paperclipai/paperclip.git'
const PAPERCLIP_COMMIT = '6a4e2e1b8c7129f6f913ae458ab0be9cba50bd6a'
const PAPERCLIP_TREE = '43c60f4c1a0b1610070ce407addbed2482d9ee68'
const EPOCH_ONE_SHA256 =
  '78bacaf54d9ef5e084c93de5bf54ec59902ebb5778d2bd12cf2905689a294ce6'
const EPOCH_TWO_CATALOG_SHA256 =
  'fa64c49e83ec36b275db6cf7cac88d8006e70dffdfec5c15110e07201a17fee3'
const EPOCH_TWO_REGISTRY_SHA256 =
  '17fdb1c2ffe861973370f874d324ca4034a221cd4b2831b3325a430c8318c55c'
const EPOCH_TWO_COVERAGE_SHA256 =
  'ee74e6312342287004a5a80e7e82884e38d1d272f2560ef2947c03f9e4034116'
const OPERATION_TRANSPORT_PATCH_SHA256 =
  '30cc22739ebeb463a2c8e96999dc96d13780c5db6e5c2554077f44a34bc03f77'

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function exactKeys(value, expected, label) {
  assert.equal(value !== null && typeof value === 'object' && !Array.isArray(value), true, label)
  assert.deepEqual(Object.keys(value).sort(compareCodePoints), [...expected].sort(compareCodePoints))
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function expectCode(code) {
  return (error) => error?.code === code
}

test('holds the closed predecessor-bound epoch-2 complete authority', () => {
  assert.equal(
    fs.existsSync(epochTwoPath),
    true,
    'vendor/paperclip/source-locks/epoch-2.json must exist'
  )

  const epochTwoStats = fs.lstatSync(epochTwoPath)
  assert.equal(epochTwoStats.isFile(), true, 'epoch-2 source lock must be a regular file')
  assert.equal(epochTwoStats.isSymbolicLink(), false, 'epoch-2 source lock must not be a symlink')

  const legacyBytes = fs.readFileSync(legacyLockPath)
  const epochOneBytes = fs.readFileSync(epochOnePath)
  assert.equal(sha256(legacyBytes), EPOCH_ONE_SHA256)
  assert.equal(sha256(epochOneBytes), EPOCH_ONE_SHA256)
  assert.deepEqual(epochOneBytes, legacyBytes, 'creating epoch 2 must not rewrite epoch 1')

  const epochOne = JSON.parse(epochOneBytes)
  const epochTwo = JSON.parse(fs.readFileSync(epochTwoPath, 'utf8'))
  exactKeys(
    epochTwo,
    [
      'schemaVersion',
      'lockEpoch',
      'state',
      'predecessor',
      'source',
      'toolchain',
      'pristine',
      'license',
      'coreExecutablePlugins',
      'anchorManifest',
      'operationCatalog',
      'operationSchemaRegistry',
      'skillImport',
      'patches'
    ],
    'epoch-2 complete root must be a closed object'
  )
  assert.equal(epochTwo.schemaVersion, 2)
  assert.equal(epochTwo.lockEpoch, 2)
  assert.equal(epochTwo.state, 'complete')

  exactKeys(epochTwo.predecessor, ['path', 'sha256'], 'predecessor must be closed')
  assert.deepEqual(epochTwo.predecessor, {
    path: 'vendor/paperclip/source-locks/epoch-1.json',
    sha256: EPOCH_ONE_SHA256
  })
  exactKeys(epochTwo.source, ['remote', 'commit', 'tree'], 'source must be closed')
  assert.deepEqual(epochTwo.source, {
    remote: PAPERCLIP_REMOTE,
    commit: PAPERCLIP_COMMIT,
    tree: PAPERCLIP_TREE
  })
  exactKeys(epochTwo.toolchain, ['node', 'pnpm'], 'toolchain must be closed')
  assert.deepEqual(epochTwo.toolchain, { node: '>=20', pnpm: '9.15.4' })
  assert.deepEqual(epochTwo.pristine, epochOne.pristine)
  assert.deepEqual(epochTwo.license, epochOne.license)
  assert.deepEqual(epochTwo.coreExecutablePlugins, [])
  assert.deepEqual(epochTwo.anchorManifest, epochOne.anchorManifest)
  assert.deepEqual(epochTwo.skillImport, epochOne.skillImport)
  assert.deepEqual(epochTwo.patches, [
    ...epochOne.patches,
    {
      file: 'vendor/paperclip/patches/1001-locked-operation-transport.patch',
      sha256: OPERATION_TRANSPORT_PATCH_SHA256
    }
  ])
  assert.deepEqual(epochTwo.operationCatalog, {
    path: 'config/paperclip-transport-operations.json',
    catalogVersion: 2,
    canonicalSha256: EPOCH_TWO_CATALOG_SHA256,
    coverageEvidenceDigest: EPOCH_TWO_COVERAGE_SHA256
  })
  assert.deepEqual(epochTwo.operationSchemaRegistry, {
    path: 'config/paperclip-transport-schemas.json',
    schemaVersion: 1,
    catalogVersion: 2,
    canonicalSha256: EPOCH_TWO_REGISTRY_SHA256
  })
})

test('defines a forward-only successor state sequence without mutable discovery', () => {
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

  const entries = fs.readdirSync(path.dirname(epochTwoPath))
  for (const pointer of ['active', 'active.json', 'current', 'current.json', 'latest', 'latest.json']) {
    assert.equal(entries.includes(pointer), false, `mutable source-lock pointer is forbidden: ${pointer}`)
  }
})

test('selects only fixed epoch source-lock paths without discovery', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  assert.deepEqual(
    verifier.parseArguments(['--mode=acquisition', `--source-lock=${epochTwoRelativePath}`]),
    { mode: 'acquisition', sourceLockPath: epochTwoRelativePath, through: null }
  )
  assert.deepEqual(
    verifier.parseArguments([`--source-lock=${epochTwoRelativePath}`]),
    { mode: 'default', sourceLockPath: epochTwoRelativePath, through: null }
  )
  assert.deepEqual(
    verifier.parseArguments(['--mode=release', `--source-lock=${epochOneRelativePath}`]),
    { mode: 'release', sourceLockPath: epochOneRelativePath, through: null }
  )
  assert.deepEqual(
    verifier.parseArguments([
      '--mode=patch-prefix',
      '--through=0008-skill-import-copy.patch',
      `--source-lock=${epochTwoRelativePath}`
    ]),
    {
      mode: 'patch-prefix',
      sourceLockPath: epochTwoRelativePath,
      through: '0008-skill-import-copy.patch'
    }
  )

  for (const sourceLockPath of [
    'vendor/paperclip/paperclip.source-lock.json',
    'vendor/paperclip/source-locks',
    'vendor/paperclip/source-locks/epoch-31.json',
    '../epoch-2.json',
    epochTwoPath
  ]) {
    assert.throws(
      () => verifier.parseArguments([`--source-lock=${sourceLockPath}`]),
      expectCode('INVALID_ARGUMENTS')
    )
  }
})

test('validates the complete epoch-2 authority against immutable predecessor bytes', async () => {
  const verifier = await import(pathToFileURL(verifierPath).href)
  const operationVerifier = await import(pathToFileURL(operationVerifierPath).href)
  const epochOne = JSON.parse(fs.readFileSync(epochOnePath, 'utf8'))
  const epochTwo = JSON.parse(fs.readFileSync(epochTwoPath, 'utf8'))

  assert.equal(typeof verifier.resolveOperationCatalogAuthorityPath, 'function')
  assert.equal(typeof verifier.validateOperationCatalogBinding, 'function')
  assert.equal(
    verifier.resolveOperationCatalogAuthorityPath({
      record: epochOne.operationCatalog,
      sourceLockPath: epochOneRelativePath
    }),
    epochOneCatalogArchiveRelativePath
  )
  assert.equal(
    verifier.resolveOperationCatalogAuthorityPath({
      record: epochOne.operationCatalog,
      sourceLockPath: epochTwoRelativePath
    }),
    epochTwoThroughThirteenCatalogArchiveRelativePath
  )
  for (const sourceLockPath of [
    'vendor/paperclip/paperclip.source-lock.json',
    'vendor/paperclip/source-locks/latest.json',
    'vendor/paperclip/source-locks/epoch-31.json',
    epochOnePath
  ]) {
    assert.throws(
      () =>
        verifier.resolveOperationCatalogAuthorityPath({
          record: epochOne.operationCatalog,
          sourceLockPath
        }),
      expectCode('INVALID_ARGUMENTS')
    )
  }

  const catalogFixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paperclip-epoch-catalog-'))
  try {
    const fixtureArchivePath = path.join(
      catalogFixtureRoot,
      epochOneCatalogArchiveRelativePath
    )
    const fixtureActivePath = path.join(catalogFixtureRoot, epochOne.operationCatalog.path)
    fs.mkdirSync(path.dirname(fixtureArchivePath), { recursive: true })
    fs.mkdirSync(path.dirname(fixtureActivePath), { recursive: true })
    fs.copyFileSync(
      path.join(repositoryRoot, epochOneCatalogArchiveRelativePath),
      fixtureArchivePath
    )
    fs.copyFileSync(
      path.join(repositoryRoot, 'config/paperclip-transport-operations.json'),
      fixtureActivePath
    )
    assert.doesNotThrow(() =>
      verifier.validateOperationCatalogBinding(
        epochOne.operationCatalog,
        catalogFixtureRoot,
        epochOneRelativePath
      )
    )
    fs.writeFileSync(fixtureArchivePath, '{"catalogVersion":2}\n', 'utf8')
    assert.throws(
      () =>
        verifier.validateOperationCatalogBinding(
          epochOne.operationCatalog,
          catalogFixtureRoot,
          epochOneRelativePath
        ),
      expectCode('SOURCE_LOCK_CATALOG_MISMATCH')
    )
  } finally {
    fs.rmSync(catalogFixtureRoot, { recursive: true, force: true })
  }

  const report = verifier.validateSourceLock({
    lock: epochTwo,
    mode: 'release',
    repositoryRoot: archiveRoot(2),
    sourceLockPath: epochTwoRelativePath,
    through: null
  })
  assert.equal(report.status, 'pass')
  assert.equal(report.lockSchemaVersion, 2)
  assert.equal(report.lockEpoch, 2)
  assert.deepEqual(report.predecessor, epochTwo.predecessor)
  assert.deepEqual(report.operationCatalog, epochTwo.operationCatalog)
  assert.deepEqual(report.operationSchemaRegistry, epochTwo.operationSchemaRegistry)

  const catalog = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, epochTwoThroughThirteenCatalogArchiveRelativePath), 'utf8')
  )
  const registry = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, epochTwoThroughThirteenSchemaArchiveRelativePath), 'utf8')
  )
  const authorityReport = await operationVerifier.validateLockedOperationAuthority({
    anchorManifestPath: path.join(repositoryRoot, epochTwo.anchorManifest.path),
    catalog,
    expectedCatalogDigest: epochTwo.operationCatalog.canonicalSha256,
    expectedRegistryDigest: epochTwo.operationSchemaRegistry.canonicalSha256,
    patchPaths: epochTwo.patches.map(({ file }) => path.join(repositoryRoot, file)),
    registry,
    sourceRoot: path.join(repositoryRoot, 'vendor/paperclip/upstream')
  })
  assert.equal(
    authorityReport.coverageEvidenceDigest,
    epochTwo.operationCatalog.coverageEvidenceDigest
  )

  const epochOneReport = verifier.validateSourceLock({
    lock: epochOne,
    mode: 'release',
    repositoryRoot: archiveRoot(1),
    sourceLockPath: epochOneRelativePath,
    through: null
  })
  assert.equal(epochOneReport.status, 'pass')
  assert.equal(epochOneReport.lockSchemaVersion, 1)
  assert.equal(epochOneReport.lockEpoch, 1)

  const drifted = clone(epochTwo)
  drifted.predecessor.sha256 = '0'.repeat(64)
  assert.throws(
    () =>
      verifier.validateSourceLock({
        lock: drifted,
        mode: 'patch-prefix',
        repositoryRoot: archiveRoot(2),
        sourceLockPath: epochTwoRelativePath,
        through: '0008-skill-import-copy.patch'
      }),
    expectCode('SOURCE_LOCK_PREDECESSOR_MISMATCH')
  )

  const patchDrifted = clone(epochTwo)
  patchDrifted.patches.at(-1).sha256 = '0'.repeat(64)
  assert.throws(
    () =>
      verifier.validateSourceLock({
        lock: patchDrifted,
        mode: 'release',
        repositoryRoot: archiveRoot(2),
        sourceLockPath: epochTwoRelativePath,
        through: null
      }),
    expectCode('PATCH_DIGEST_MISMATCH')
  )

  const catalogDrifted = clone(epochTwo)
  catalogDrifted.operationCatalog.canonicalSha256 = '0'.repeat(64)
  assert.throws(
    () =>
      verifier.validateSourceLock({
        lock: catalogDrifted,
        mode: 'release',
        repositoryRoot: archiveRoot(2),
        sourceLockPath: epochTwoRelativePath,
        through: null
      }),
    expectCode('SOURCE_LOCK_CATALOG_MISMATCH')
  )

  const registryDrifted = clone(epochTwo)
  registryDrifted.operationSchemaRegistry.canonicalSha256 = '0'.repeat(64)
  assert.throws(
    () =>
      verifier.validateSourceLock({
        lock: registryDrifted,
        mode: 'release',
        repositoryRoot: archiveRoot(2),
        sourceLockPath: epochTwoRelativePath,
        through: null
      }),
    expectCode('SOURCE_LOCK_SCHEMA_REGISTRY_MISMATCH')
  )

  for (const mode of ['default', 'release']) {
    const incomplete = clone(epochTwo)
    incomplete.state = 'patching'
    assert.throws(
      () =>
        verifier.validateSourceLock({
          lock: incomplete,
          mode,
          repositoryRoot: archiveRoot(2),
          sourceLockPath: epochTwoRelativePath,
          through: null
        }),
      expectCode('INVALID_SOURCE_LOCK')
    )
  }
})

test('uses the explicitly selected complete epoch in the production CLI', () => {
  for (const modeArguments of [[], ['--mode=release']]) {
    const child = spawnSync(
      process.execPath,
      [path.join(archiveRoot(2), 'scripts/paperclip/verify-source-lock.mjs'), ...modeArguments, `--source-lock=${epochTwoRelativePath}`],
      { cwd: repositoryRoot, encoding: 'utf8', shell: false }
    )
    assert.equal(child.status, 0, child.stderr || child.stdout)
    const report = JSON.parse(child.stdout)
    assert.equal(report.status, 'pass')
    assert.equal(report.lockSchemaVersion, 2)
    assert.equal(report.lockEpoch, 2)
    assert.equal(report.state, 'complete')
  }
})
