import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { canonicalSourceLockDigest, validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'
import { archiveRoot } from './paperclipArchive.test.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const archivedSourceLockPath = 'vendor/paperclip/source-locks/epoch-24.json'
const activeSourceLockPath = 'vendor/paperclip/source-locks/epoch-30.json'

function read(relativePath) {
  return fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8')
}

test('retains the complete epoch24 production Core authority while production selects epoch30', () => {
  for (const relativePath of [
    'scripts/paperclip/acquire-upstream.mjs',
    'scripts/paperclip/assemble-runtime.mjs',
    'scripts/paperclip/build-embed.mjs',
    'scripts/paperclip/test-patches.mjs',
    'scripts/paperclip/verify-operation-catalog.mjs',
    'scripts/paperclip/verify-source-lock.mjs',
    'src/main/index.js',
    'src/main/paperclip/runtimeManifest.js'
  ]) {
    assert.ok(read(relativePath).includes(activeSourceLockPath), relativePath)
  }

  const lock = JSON.parse(read(archivedSourceLockPath))
  assert.equal(lock.state, 'complete')
  assert.equal(lock.patches.length, 39)
  assert.equal(
    lock.coreAuthority.path,
    'specs/012-paperclip-product-parity/evidence/epoch-24-core-authority/core-authority.json'
  )
  const report = validateSourceLock({
    lock,
    mode: 'release',
    repositoryRoot: archiveRoot(24),
    sourceLockPath: archivedSourceLockPath,
    through: null
  })
  assert.equal(report.lockEpoch, 24)
  assert.equal(report.sourceLockDigest, 'bcc3cb6df06bded35622564c296d43a5f1c7813b6b7a2012ae119545c1a1837f')
  const active = JSON.parse(read(activeSourceLockPath))
  assert.equal(active.lockEpoch, 30)
  assert.equal(active.state, 'complete')
  assert.equal(active.patches.length, 47)
  assert.deepEqual(active.patches.slice(0, 39), lock.patches)
})

test('binds the isolated world to the epoch30 runtime while preserving the epoch24 Core IIFE', () => {
  const lock = JSON.parse(read(activeSourceLockPath))
  const archived = JSON.parse(read(archivedSourceLockPath))
  const catalog = JSON.parse(read(lock.operationCatalog.path))
  const registry = JSON.parse(read(lock.operationSchemaRegistry.path))
  const worldManifest = JSON.parse(read('config/paperclip-world-capabilities.json'))
  const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
  const coreAuthority = JSON.parse(read(archived.coreAuthority.path))
  const archivedIife = coreAuthority.artifacts.find((artifact) => artifact.kind === 'iife')
  const archivedBytes = fs.readFileSync(path.join(repositoryRoot, archivedIife.path))
  assert.equal(digest(archivedBytes), archivedIife.sha256)
  assert.equal(archivedIife.sha256, '515d3e9f7ff5d1e3bdd0b8a23f01ef69014b4fc921c2363284a42059e23fe0db')
  assert.equal(archivedBytes.byteLength, 11649355)
  assert.equal(lock.operationCatalog.canonicalSha256, archived.operationCatalog.canonicalSha256)
  assert.deepEqual(lock.operationSchemaRegistry, archived.operationSchemaRegistry)

  const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
  const runtimeManifestBytes = fs.readFileSync(path.join(runtimeRoot, 'runtime-manifest.json'))
  const runtimeManifest = JSON.parse(runtimeManifestBytes)
  const iifes = runtimeManifest.files.filter((file) => file.kind === 'ui-iife')
  assert.equal(iifes.length, 1)
  assert.equal(iifes[0].path, 'ui/paperclip-core.iife.js')
  assert.equal(runtimeManifest.sourceLockDigest, canonicalSourceLockDigest(lock))
  const iifeBytes = fs.readFileSync(path.join(runtimeRoot, iifes[0].path))
  assert.equal(iifes[0].sha256, digest(iifeBytes))
  assert.equal(iifes[0].size, iifeBytes.byteLength)

  assert.deepEqual(worldManifest.bundle, {
    kind: 'self-contained-iife',
    runtimeScriptLoading: false,
    source: 'immutable-resource',
    sourceLockDigest: canonicalSourceLockDigest(lock),
    runtimeManifestDigest: digest(runtimeManifestBytes),
    sha256: digest(iifeBytes),
    size: iifeBytes.byteLength
  })
  assert.deepEqual(worldManifest.operationCatalog, {
    canonicalSha256: lock.operationCatalog.canonicalSha256,
    catalogVersion: lock.operationCatalog.catalogVersion,
    coverageEvidenceDigest: lock.operationCatalog.coverageEvidenceDigest,
    digestAlgorithm: 'sha256',
    requiredDigestBindings: ['source-lock', 'runtime-manifest'],
    genericFallback: false,
    sourceLockDigest: canonicalSourceLockDigest(lock),
    sourceTree: lock.source.tree
  })
  assert.deepEqual(worldManifest.operationSchemaRegistry, {
    canonicalSha256: lock.operationSchemaRegistry.canonicalSha256,
    catalogVersion: lock.operationSchemaRegistry.catalogVersion,
    dialect: registry.dialect,
    schemaVersion: lock.operationSchemaRegistry.schemaVersion,
    sourceTree: lock.source.tree
  })
  assert.deepEqual(
    worldManifest.operations,
    catalog.operations.map(({ operationId }) => operationId)
  )
  assert.deepEqual(
    worldManifest.schemas['transport.request.v2'].oneOf.map(
      ({ properties }) => properties.operationId.enum[0]
    ),
    catalog.operations
      .filter(({ capabilityMethod }) => capabilityMethod === 'transport.request')
      .map(({ operationId }) => operationId)
  )
})
