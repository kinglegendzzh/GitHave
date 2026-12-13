import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const epochFifteenPath = path.join(
  repositoryRoot,
  'vendor/paperclip/source-locks/epoch-15.json'
)
const epochFifteenBytes = fs.readFileSync(epochFifteenPath)
const epochFifteen = JSON.parse(epochFifteenBytes.toString('utf8'))
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

test('epoch16 permits an authority-only replay successor without changing the patch stack', () => {
  const lock = {
    schemaVersion: 16,
    lockEpoch: 16,
    state: 'patching',
    predecessor: {
      path: 'vendor/paperclip/source-locks/epoch-15.json',
      sha256: sha256(epochFifteenBytes)
    },
    source: epochFifteen.source,
    toolchain: epochFifteen.toolchain,
    pristine: epochFifteen.pristine,
    license: epochFifteen.license,
    patches: epochFifteen.patches,
    coreExecutablePlugins: epochFifteen.coreExecutablePlugins,
    operationCatalog: epochFifteen.operationCatalog,
    operationSchemaRegistry: epochFifteen.operationSchemaRegistry
  }

  const report = validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: 'vendor/paperclip/source-locks/epoch-16.json',
    through: '1025-embedded-surface-remediation.patch'
  })

  assert.equal(report.lockEpoch, 16)
  assert.equal(report.lockSchemaVersion, 16)
  assert.equal(report.patches.length, epochFifteen.patches.length)
  assert.deepEqual(report.predecessor, lock.predecessor)
})
