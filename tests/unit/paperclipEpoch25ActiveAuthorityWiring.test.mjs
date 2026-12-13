import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { canonicalSourceLockDigest } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const activeSourceLockPath = 'vendor/paperclip/source-locks/epoch-30.json'

function read(relativePath) {
  return fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8')
}

test('active Paperclip production wiring selects complete epoch30 dashboard successor authority', () => {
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
    assert.match(
      read(relativePath),
      new RegExp(activeSourceLockPath.replaceAll('/', '\\/')),
      `T081-S30 RED: ${relativePath} does not select epoch30`
    )
  }

  const lock = JSON.parse(read(activeSourceLockPath))
  assert.equal(lock.state, 'complete')
  assert.equal(lock.patches.length, 47)
  assert.equal(
    lock.coreAuthority.path,
    'specs/012-paperclip-product-parity/evidence/epoch-27-core-authority/core-authority.json'
  )
})

test('active isolated-world manifest is exactly bound to the epoch30 runtime authority', () => {
  const lock = JSON.parse(read(activeSourceLockPath))
  const catalog = JSON.parse(read(lock.operationCatalog.path))
  const registry = JSON.parse(read(lock.operationSchemaRegistry.path))
  const worldManifest = JSON.parse(read('config/paperclip-world-capabilities.json'))
  const runtimeRoot = path.join(
    repositoryRoot,
    `.paperclip-dist/darwin-${process.arch}/runtime`
  )
  const runtimeManifestBytes = fs.readFileSync(path.join(runtimeRoot, 'runtime-manifest.json'))
  const runtimeManifest = JSON.parse(runtimeManifestBytes)
  const iife = runtimeManifest.files.find((artifact) => artifact.kind === 'ui-iife')
  const iifeBytes = fs.readFileSync(path.join(runtimeRoot, iife.path))
  const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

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
  assert.deepEqual(worldManifest.operations, catalog.operations.map(({ operationId }) => operationId))
  assert.deepEqual(
    worldManifest.schemas['transport.request.v2'].oneOf.map(
      ({ properties }) => properties.operationId.enum[0]
    ),
    catalog.operations
      .filter(({ capabilityMethod }) => capabilityMethod === 'transport.request')
      .map(({ operationId }) => operationId)
  )
})
