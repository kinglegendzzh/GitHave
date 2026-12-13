import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { canonicalCatalogDigest } from '../../scripts/paperclip/verify-operation-catalog.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const legacyLockPath = path.join(
  repositoryRoot,
  'vendor/paperclip/paperclip.source-lock.json'
)
const epochDirectory = path.join(repositoryRoot, 'vendor/paperclip/source-locks')
const epochOnePath = path.join(epochDirectory, 'epoch-1.json')
const epochOneCatalogPath = path.join(epochDirectory, 'epoch-1.operation-catalog.json')
const expectedEpochOneSha256 =
  '78bacaf54d9ef5e084c93de5bf54ec59902ebb5778d2bd12cf2905689a294ce6'
const expectedEpochOneCatalogRawSha256 =
  '869531260a5b3325e3b0018288acfa73b2dadc6032ef074a002dc5f59304978e'
const forbiddenMutablePointers = new Set([
  'active',
  'active.json',
  'current',
  'current.json',
  'latest',
  'latest.json'
])

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

test('archives the complete epoch-1 source lock as immutable exact bytes', () => {
  assert.equal(
    fs.existsSync(epochOnePath),
    true,
    'vendor/paperclip/source-locks/epoch-1.json must archive the complete epoch-1 bytes'
  )

  const legacyStats = fs.lstatSync(legacyLockPath)
  const archiveStats = fs.lstatSync(epochOnePath)
  assert.equal(legacyStats.isFile(), true, 'legacy epoch-1 lock must remain a regular file')
  assert.equal(legacyStats.isSymbolicLink(), false, 'legacy epoch-1 lock must not be a symlink')
  assert.equal(archiveStats.isFile(), true, 'epoch-1 archive must be a regular file')
  assert.equal(archiveStats.isSymbolicLink(), false, 'epoch-1 archive must not be a symlink')

  const legacyBytes = fs.readFileSync(legacyLockPath)
  const archiveBytes = fs.readFileSync(epochOnePath)
  assert.equal(sha256(legacyBytes), expectedEpochOneSha256)
  assert.equal(sha256(archiveBytes), expectedEpochOneSha256)
  assert.deepEqual(archiveBytes, legacyBytes, 'epoch-1 archive must preserve exact source bytes')

  const mutablePointers = fs
    .readdirSync(epochDirectory)
    .filter((entry) => forbiddenMutablePointers.has(entry))
  assert.deepEqual(mutablePointers, [], 'mutable active/latest/current pointers are forbidden')
})

test('archives the epoch-1 catalog authority before the active catalog advances', () => {
  assert.equal(
    fs.existsSync(epochOneCatalogPath),
    true,
    'epoch-1 catalog bytes must be archived before the shared active path advances to v2'
  )
  const stats = fs.lstatSync(epochOneCatalogPath)
  assert.equal(stats.isFile(), true, 'epoch-1 catalog archive must be a regular file')
  assert.equal(stats.isSymbolicLink(), false, 'epoch-1 catalog archive must not be a symlink')
  const bytes = fs.readFileSync(epochOneCatalogPath)
  assert.equal(sha256(bytes), expectedEpochOneCatalogRawSha256)
  const catalog = JSON.parse(bytes.toString('utf8'))
  const epochOneLock = JSON.parse(fs.readFileSync(epochOnePath, 'utf8'))
  assert.equal(catalog.catalogVersion, 1)
  assert.equal(catalog.operations.length, 561)
  assert.equal(catalog.disabled.length, 191)
  assert.equal(
    canonicalCatalogDigest(catalog),
    epochOneLock.operationCatalog.canonicalSha256,
    'archive canonical bytes must remain bound by the immutable epoch-1 lock'
  )
})
