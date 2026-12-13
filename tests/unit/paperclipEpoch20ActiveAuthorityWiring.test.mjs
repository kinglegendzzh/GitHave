import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')

function read(relativePath) {
  return fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8')
}

test('epoch20 remains the immutable serialized single-root predecessor authority', () => {
  const bytes = fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-20.json')
  )
  assert.equal(
    crypto.createHash('sha256').update(bytes).digest('hex'),
    '4d4f776a3356fcb989069c4c0eaab2f81d30301a154f70fea7ee11ed0b55dcc1'
  )
  const lock = JSON.parse(bytes.toString('utf8'))
  assert.equal(lock.state, 'complete')
  assert.equal(lock.patches.at(-1).file, 'vendor/paperclip/patches/1027-embedded-issue-dialog-close.patch')

  const freezer = read('scripts/paperclip/freeze-core-authority.mjs')
  assert.match(freezer, /evidence\/epoch-\$\{epoch\}-core-authority/u)
  assert.match(freezer, /githave-paperclip-core-epoch\$\{epoch\}/u)
})
