import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const epochSixteenPath = path.join(
  repositoryRoot,
  'vendor/paperclip/source-locks/epoch-16.json'
)
const epochSixteenBytes = fs.readFileSync(epochSixteenPath)
const epochSixteen = JSON.parse(epochSixteenBytes.toString('utf8'))
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const localeFallbackPatchPath = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1026-embedded-locale-fallback.patch'
)

test('epoch17 permits only the embedded locale fallback patch after complete epoch16', () => {
  const lock = {
    schemaVersion: 17,
    lockEpoch: 17,
    state: 'patching',
    predecessor: {
      path: 'vendor/paperclip/source-locks/epoch-16.json',
      sha256: sha256(epochSixteenBytes)
    },
    source: epochSixteen.source,
    toolchain: epochSixteen.toolchain,
    pristine: epochSixteen.pristine,
    license: epochSixteen.license,
    patches: [
      ...epochSixteen.patches,
      {
        file: 'vendor/paperclip/patches/1026-embedded-locale-fallback.patch',
        sha256: fs.existsSync(localeFallbackPatchPath)
          ? sha256(fs.readFileSync(localeFallbackPatchPath))
          : '0'.repeat(64)
      }
    ],
    coreExecutablePlugins: epochSixteen.coreExecutablePlugins,
    operationCatalog: epochSixteen.operationCatalog,
    operationSchemaRegistry: epochSixteen.operationSchemaRegistry
  }

  const report = validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: 'vendor/paperclip/source-locks/epoch-17.json',
    through: '1026-embedded-locale-fallback.patch'
  })

  assert.equal(report.lockEpoch, 17)
  assert.equal(report.lockSchemaVersion, 17)
  assert.equal(report.patches.length, epochSixteen.patches.length + 1)
  assert.deepEqual(report.predecessor, lock.predecessor)
})
