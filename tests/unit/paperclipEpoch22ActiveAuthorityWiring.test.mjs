import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'
import { archiveRoot } from './paperclipArchive.test.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const archivedSourceLockPath = 'vendor/paperclip/source-locks/epoch-23.json'
const activeSourceLockPath = 'vendor/paperclip/source-locks/epoch-30.json'

function read(relativePath) {
  return fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8')
}

test('retains the complete epoch23 UX authority while production selects epoch30', () => {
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
    const source = read(relativePath)
    assert.ok(source.includes(activeSourceLockPath), relativePath)
  }

  const lock = JSON.parse(read(archivedSourceLockPath))
  assert.equal(lock.state, 'complete')
  assert.equal(lock.patches.length, 37)
  assert.equal(
    lock.coreAuthority.path,
    'specs/012-paperclip-product-parity/evidence/epoch-23-core-authority/core-authority.json'
  )
  const report = validateSourceLock({
    lock,
    mode: 'release',
    repositoryRoot: archiveRoot(23),
    sourceLockPath: archivedSourceLockPath,
    through: null
  })
  assert.equal(report.lockEpoch, 23)
  assert.equal(report.sourceLockDigest, 'f37557ddfe077b3fa24e77dfff7bbdd8898b0e1cef5ed04db583b54e8ff602e0')
  const active = JSON.parse(read(activeSourceLockPath))
  assert.equal(active.lockEpoch, 30)
  assert.equal(active.state, 'complete')
  assert.equal(active.patches.length, 47)
  assert.deepEqual(active.patches.slice(0, 37), lock.patches)
})
