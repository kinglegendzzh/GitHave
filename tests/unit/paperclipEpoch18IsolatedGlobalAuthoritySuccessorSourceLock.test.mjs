import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { canonicalSourceLockDigest, validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const epochSeventeenPath = path.join(
  repositoryRoot,
  'vendor/paperclip/source-locks/epoch-17.json'
)
const epochSeventeenBytes = fs.readFileSync(epochSeventeenPath)
const epochSeventeen = JSON.parse(epochSeventeenBytes.toString('utf8'))
const epochEighteenPath = path.join(
  repositoryRoot,
  'vendor/paperclip/source-locks/epoch-18.json'
)
const epochEighteenBytes = fs.readFileSync(epochEighteenPath)
const epochEighteen = JSON.parse(epochEighteenBytes.toString('utf8'))
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const freezerSource = fs.readFileSync(
  path.join(repositoryRoot, 'scripts/paperclip/freeze-core-authority.mjs'),
  'utf8'
)
const activeAuthoritySources = Object.fromEntries(
  [
    'acquire-upstream.mjs',
    'assemble-runtime.mjs',
    'build-embed.mjs',
    'test-patches.mjs',
    'verify-operation-catalog.mjs'
  ].map((name) => [
    name,
    fs.readFileSync(path.join(repositoryRoot, 'scripts/paperclip', name), 'utf8')
  ])
)
const productionRuntimeSources = Object.fromEntries(
  [
    'src/main/index.js',
    'src/main/paperclip/runtimeManifest.js'
  ].map((name) => [name, fs.readFileSync(path.join(repositoryRoot, name), 'utf8')])
)
const worldCapabilities = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-world-capabilities.json'), 'utf8')
)

test('epoch18 is an authority-only successor with the exact epoch17 patch closure', () => {
  const lock = {
    schemaVersion: 18,
    lockEpoch: 18,
    state: 'patching',
    predecessor: {
      path: 'vendor/paperclip/source-locks/epoch-17.json',
      sha256: sha256(epochSeventeenBytes)
    },
    source: epochSeventeen.source,
    toolchain: epochSeventeen.toolchain,
    pristine: epochSeventeen.pristine,
    license: epochSeventeen.license,
    patches: epochSeventeen.patches,
    coreExecutablePlugins: epochSeventeen.coreExecutablePlugins,
    operationCatalog: epochSeventeen.operationCatalog,
    operationSchemaRegistry: epochSeventeen.operationSchemaRegistry
  }

  const report = validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: 'vendor/paperclip/source-locks/epoch-18.json',
    through: '1026-embedded-locale-fallback.patch'
  })

  assert.equal(report.lockEpoch, 18)
  assert.equal(report.lockSchemaVersion, 18)
  assert.deepEqual(report.predecessor, lock.predecessor)
  assert.deepEqual(report.patches, epochSeventeen.patches)
  assert.match(freezerSource, /evidence\/epoch-\$\{epoch\}-core-authority/)
  assert.doesNotMatch(freezerSource, /epoch-18-core-authority/)
  assert.match(
    activeAuthoritySources['test-patches.mjs'],
    /ACTIVE_SOURCE_LOCK_PATH = 'vendor\/paperclip\/source-locks\/epoch-30\.json'/
  )
  assert.match(
    activeAuthoritySources['build-embed.mjs'],
    /sourceLock\.schemaVersion === 30 && sourceLock\.lockEpoch === 30\s*\? EPOCH_THIRTY_SOURCE_LOCK_PATH/
  )
  assert.match(
    activeAuthoritySources['assemble-runtime.mjs'],
    /sourceLock\.schemaVersion !== 30 \|\|\s*sourceLock\.lockEpoch !== 30 \|\|\s*sourceLock\.state !== 'complete'/
  )
  assert.match(
    activeAuthoritySources['acquire-upstream.mjs'],
    /sourceLock\.schemaVersion === 30\s*\? EPOCH_THIRTY_SOURCE_LOCK_PATH/
  )
  assert.match(
    activeAuthoritySources['acquire-upstream.mjs'],
    /\[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29\]\.includes\(\s*authority\.predecessor\.schemaVersion/
  )
  assert.match(
    activeAuthoritySources['verify-operation-catalog.mjs'],
    /ACTIVE_SOURCE_LOCK_PATH = 'vendor\/paperclip\/source-locks\/epoch-30\.json'/
  )
  for (const [name, source] of Object.entries(productionRuntimeSources)) {
    assert.match(
      source,
      /vendor\/paperclip\/source-locks\/epoch-30\.json/,
      name
    )
    assert.doesNotMatch(source, /vendor\/paperclip\/source-locks\/epoch-18\.json/, name)
  }
  assert.match(
    productionRuntimeSources['src/main/paperclip/runtimeManifest.js'],
    /sourceLock\.schemaVersion !== 30 \|\|\s*sourceLock\.lockEpoch !== 30 \|\|\s*sourceLock\.state !== 'complete'/
  )

  // The E2E host follows the current runtime. T059 remains frozen at epoch 23.
  const read = (file) => fs.readFileSync(path.join(repositoryRoot, file))
  const fixture = read('tests/paperclip/e2e/isolatedEmbed.test.mjs').toString('utf8')
  assert.match(fixture, /vendor\/paperclip\/source-locks\/epoch-30\.json/)
  assert.doesNotMatch(fixture, /vendor\/paperclip\/source-locks\/epoch-18\.json/)
  const archived = JSON.parse(read('vendor/paperclip/source-locks/epoch-23.json'))
  assert.equal(
    canonicalSourceLockDigest(archived),
    'f37557ddfe077b3fa24e77dfff7bbdd8898b0e1cef5ed04db583b54e8ff602e0'
  )
  const archivedCore = JSON.parse(read(archived.coreAuthority.path))
  const archivedIife = read(archivedCore.artifacts.find((artifact) => artifact.kind === 'iife').path)
  assert.equal(sha256(archivedIife), 'b94bb4848be20ebe1425c76897d42cc2cb2a563045a96c584291e4219474ee1b')
  assert.equal(archivedIife.byteLength, 11628305)
  const handoff = read('specs/012-paperclip-product-parity/evidence/t059-epoch23-development-handoff.md')
  assert.ok(handoff.includes('6517a1c8133a9132bd0374f0b6461e4d9be39af855478fb08f6af2852073b6d2'))

  const active = JSON.parse(read('vendor/paperclip/source-locks/epoch-30.json'))
  assert.equal(worldCapabilities.bundle.sourceLockDigest, canonicalSourceLockDigest(active))
  assert.equal(
    worldCapabilities.bundle.sourceLockDigest,
    'adbd188417c9f43e909247948b7b7317fc8ad1a1afb40ae425b7c953afbc58b3'
  )
  assert.equal(
    worldCapabilities.operationCatalog.sourceLockDigest,
    worldCapabilities.bundle.sourceLockDigest
  )
  assert.equal(
    worldCapabilities.bundle.runtimeManifestDigest,
    '230549b0a01d8f6368624af0ae3bfbd449bdceba58e5f6433443aae0f21ff789'
  )
  assert.equal(
    worldCapabilities.bundle.sha256,
    '7efc5a15b2eba6eba6535cf5b08f0867d8dd102ab462720dfc3d9d931d4bcdc7'
  )
  assert.equal(worldCapabilities.bundle.size, 11671878)
})

test('epoch19 is an authority-only successor with the exact epoch18 patch closure', () => {
  const lock = {
    schemaVersion: 19,
    lockEpoch: 19,
    state: 'patching',
    predecessor: {
      path: 'vendor/paperclip/source-locks/epoch-18.json',
      sha256: sha256(epochEighteenBytes)
    },
    source: epochEighteen.source,
    toolchain: epochEighteen.toolchain,
    pristine: epochEighteen.pristine,
    license: epochEighteen.license,
    patches: epochEighteen.patches,
    coreExecutablePlugins: epochEighteen.coreExecutablePlugins,
    operationCatalog: epochEighteen.operationCatalog,
    operationSchemaRegistry: epochEighteen.operationSchemaRegistry
  }

  const report = validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: 'vendor/paperclip/source-locks/epoch-19.json',
    through: '1026-embedded-locale-fallback.patch'
  })

  assert.equal(report.lockEpoch, 19)
  assert.equal(report.lockSchemaVersion, 19)
  assert.deepEqual(report.predecessor, lock.predecessor)
  assert.deepEqual(report.patches, epochEighteen.patches)
  assert.match(freezerSource, /githave-paperclip-core-epoch\$\{epoch\}/)
  assert.match(freezerSource, /:epoch\$\{epoch\}/)
})
