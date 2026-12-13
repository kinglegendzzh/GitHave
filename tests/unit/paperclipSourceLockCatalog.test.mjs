import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  collectOperationCoverage,
  validateOperationCatalog
} from '../../scripts/paperclip/verify-operation-catalog.mjs'
import { validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLockRelativePath = 'vendor/paperclip/source-locks/epoch-1.json'
const sourceLockPath = path.join(repositoryRoot, sourceLockRelativePath)
const catalogPath = path.join(
  repositoryRoot,
  'vendor/paperclip/source-locks/epoch-1.operation-catalog.json'
)
const anchorManifestPath = path.join(
  repositoryRoot,
  'vendor/paperclip/paperclip.anchor-manifest.json'
)
const expectedBindingKeys = [
  'canonicalSha256',
  'catalogVersion',
  'coverageEvidenceDigest',
  'path'
]

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function assertBinding(lock, catalogResult) {
  assert.deepEqual(Object.keys(lock.operationCatalog).sort(), expectedBindingKeys)
  assert.equal(lock.operationCatalog.path, 'config/paperclip-transport-operations.json')
  assert.equal(lock.operationCatalog.catalogVersion, catalogResult.catalogVersion)
  assert.equal(lock.operationCatalog.canonicalSha256, catalogResult.canonicalDigest)
  assert.equal(
    lock.operationCatalog.coverageEvidenceDigest,
    catalogResult.coverageEvidenceDigest
  )
}

test('source lock binds the final operation catalog and exact coverage evidence', async () => {
  const lock = JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  assert.ok(
    lock.state === 'patching' || lock.state === 'complete',
    'catalog binding is valid only after acquisition and must survive completion'
  )
  assert.ok(
    lock.operationCatalog,
    'source lock is not yet bound to the P0-32D operation catalog'
  )

  const patchPaths = lock.patches.map(({ file }) => path.join(repositoryRoot, file))
  assert.equal(
    path.basename(patchPaths.at(-1)),
    '0008-skill-import-copy.patch',
    'catalog coverage must use the final locked patch prefix'
  )

  const sourceReport = validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: sourceLockRelativePath,
    through: '0008-skill-import-copy.patch'
  })
  assert.equal(sourceReport.status, 'pass')
  assert.deepEqual(sourceReport.operationCatalog, lock.operationCatalog)

  const coverage = await collectOperationCoverage({
    anchorManifestPath,
    patchPaths,
    sourceRoot: path.join(repositoryRoot, 'vendor/paperclip/upstream')
  })
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
  const catalogResult = validateOperationCatalog(catalog, {
    coverage,
    expectedProtocolVersion: 1,
    expectedSourceTree: coverage.sourceTree
  })
  assertBinding(lock, catalogResult)

  const catalogBytesDrift = clone(catalog)
  catalogBytesDrift.catalogVersion += 1
  const driftedCatalogResult = validateOperationCatalog(catalogBytesDrift, {
    coverage,
    expectedProtocolVersion: 1,
    expectedSourceTree: coverage.sourceTree
  })
  assert.throws(() => assertBinding(lock, driftedCatalogResult))

  const coverageDigestDrift = clone(lock)
  coverageDigestDrift.operationCatalog.coverageEvidenceDigest = '0'.repeat(64)
  assert.throws(() => assertBinding(coverageDigestDrift, catalogResult))

  const catalogBindingDrift = clone(lock)
  catalogBindingDrift.operationCatalog.canonicalSha256 = '0'.repeat(64)
  assert.throws(
    () =>
      validateSourceLock({
        lock: catalogBindingDrift,
        mode: 'patch-prefix',
        repositoryRoot,
        sourceLockPath: sourceLockRelativePath,
        through: '0008-skill-import-copy.patch'
      }),
    (error) => error?.code === 'SOURCE_LOCK_CATALOG_MISMATCH'
  )

  const patchDigestDrift = clone(lock)
  patchDigestDrift.patches.at(-1).sha256 = '0'.repeat(64)
  assert.throws(
    () =>
      validateSourceLock({
        lock: patchDigestDrift,
        mode: 'patch-prefix',
        repositoryRoot,
        sourceLockPath: sourceLockRelativePath,
        through: '0008-skill-import-copy.patch'
      }),
    (error) => error?.code === 'PATCH_DIGEST_MISMATCH'
  )

  const missingFinalPatch = clone(lock)
  missingFinalPatch.patches.pop()
  assert.throws(
    () =>
      validateSourceLock({
        lock: missingFinalPatch,
        mode: 'patch-prefix',
        repositoryRoot,
        sourceLockPath: sourceLockRelativePath,
        through: '0008-skill-import-copy.patch'
      }),
    (error) => error?.code === 'PATCH_PREFIX_MISMATCH'
  )

  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paperclip-catalog-anchor-drift-'))
  try {
    const driftedAnchorManifest = JSON.parse(fs.readFileSync(anchorManifestPath, 'utf8'))
    driftedAnchorManifest.anchors[0].sha256 = '0'.repeat(64)
    const driftedAnchorPath = path.join(temporaryRoot, 'paperclip.anchor-manifest.json')
    fs.writeFileSync(driftedAnchorPath, `${JSON.stringify(driftedAnchorManifest)}\n`)
    await assert.rejects(
      collectOperationCoverage({
        anchorManifestPath: driftedAnchorPath,
        patchPaths,
        sourceRoot: path.join(repositoryRoot, 'vendor/paperclip/upstream')
      }),
      (error) => error?.code === 'INVALID_ANCHOR_MANIFEST'
    )
  } finally {
    fs.rmSync(temporaryRoot, { force: true, recursive: true })
  }
})
