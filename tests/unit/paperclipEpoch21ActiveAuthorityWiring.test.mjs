import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const sourceLockPath = 'vendor/paperclip/source-locks/epoch-21.json'
const strictToolSurfacePatch =
  'vendor/paperclip/patches/1028-embedded-claude-strict-tool-surface.patch'

test('epoch21 remains the immutable complete predecessor with strict Claude tools', () => {
  const bytes = fs.readFileSync(path.join(repositoryRoot, sourceLockPath))
  assert.equal(
    crypto.createHash('sha256').update(bytes).digest('hex'),
    '2cd72fc0569de93cc37505a8f1df622fba96a5216daea11388f2ae5558effc3e'
  )
  const lock = JSON.parse(bytes.toString('utf8'))
  assert.equal(lock.state, 'complete')
  assert.equal(lock.patches.at(-1).file, strictToolSurfacePatch)
  assert.equal(
    lock.coreAuthority.path,
    'specs/012-paperclip-product-parity/evidence/epoch-20-core-authority/core-authority.json'
  )
})
