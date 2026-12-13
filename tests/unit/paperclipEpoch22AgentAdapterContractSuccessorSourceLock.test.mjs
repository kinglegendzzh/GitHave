import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { canonicalRegistryDigest } from '../../scripts/paperclip/verify-operation-catalog.mjs'
import { validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'
import { archiveRoot } from './paperclipArchive.test.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessorRelativePath = 'vendor/paperclip/source-locks/epoch-21.json'
const successorRelativePath = 'vendor/paperclip/source-locks/epoch-22.json'
const predecessorBytes = fs.readFileSync(path.join(repositoryRoot, predecessorRelativePath))
const predecessor = JSON.parse(predecessorBytes.toString('utf8'))
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8'))
}

test('epoch22 is an authority-only successor that closes the official Agents adapter contract', () => {
  assert.equal(
    fs.existsSync(path.join(repositoryRoot, successorRelativePath)),
    true,
    'T045-S18 RED: epoch22 agent adapter contract successor does not exist'
  )

  const successor = readJson(successorRelativePath)
  const registry = readJson(path.join(path.dirname(successor.coreAuthority.path), 'paperclip-transport-schemas.json'))
  const active = readJson('vendor/paperclip/source-locks/epoch-30.json')
  const activeRegistry = readJson('config/paperclip-transport-schemas.json')
  assert.equal(successor.schemaVersion, 22)
  assert.equal(successor.lockEpoch, 22)
  assert.equal(successor.state, 'complete')
  assert.deepEqual(successor.predecessor, {
    path: predecessorRelativePath,
    sha256: sha256(predecessorBytes)
  })
  assert.deepEqual(successor.patches, predecessor.patches)
  assert.equal(successor.operationSchemaRegistry.canonicalSha256, canonicalRegistryDigest(registry))
  assert.equal(active.operationSchemaRegistry.canonicalSha256, canonicalRegistryDigest(activeRegistry))
  assert.equal(
    successor.coreAuthority.path,
    'specs/012-paperclip-product-parity/evidence/epoch-22-core-authority/core-authority.json'
  )

  for (const { definitions } of [registry, activeRegistry]) {
    const agentDetail = definitions['paperclip.embedded.agents.get.v2.response.v2']
    const agentList = definitions['paperclip.embedded.agents.list.v2.response.v2']
    assert.ok(agentDetail.required.includes('adapterType'))
    assert.ok(agentList.items.required.includes('adapterType'))
  }

  const report = validateSourceLock({
    lock: successor,
    mode: 'release',
    repositoryRoot: archiveRoot(22),
    sourceLockPath: successorRelativePath,
    through: null
  })
  assert.equal(report.lockEpoch, 22)
  assert.equal(report.state, 'complete')
  assert.deepEqual(report.patches, predecessor.patches)
})
