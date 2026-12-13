import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { validateSourceLock } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const epochNineteenPath = path.join(
  repositoryRoot,
  'vendor/paperclip/source-locks/epoch-19.json'
)
const epochNineteenBytes = fs.readFileSync(epochNineteenPath)
const epochNineteen = JSON.parse(epochNineteenBytes.toString('utf8'))
const patchRelativePath = 'vendor/paperclip/patches/1027-embedded-issue-dialog-close.patch'
const patchPath = path.join(repositoryRoot, patchRelativePath)
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function applyPatch(root, relativePath) {
  const result = spawnSync(
    'git',
    ['apply', '--whitespace=nowarn', path.join(repositoryRoot, relativePath)],
    { cwd: root, encoding: 'utf8', shell: false }
  )
  assert.equal(
    result.status,
    0,
    `patch replay failed for ${path.basename(relativePath)}: ${result.stderr || result.stdout}`
  )
}

test('epoch20 permits only the embedded issue-dialog close successor patch', (t) => {
  const patchRecord = {
    file: patchRelativePath,
    sha256: fs.existsSync(patchPath) ? sha256(fs.readFileSync(patchPath)) : '0'.repeat(64)
  }
  const lock = {
    schemaVersion: 20,
    lockEpoch: 20,
    state: 'patching',
    predecessor: {
      path: 'vendor/paperclip/source-locks/epoch-19.json',
      sha256: sha256(epochNineteenBytes)
    },
    source: epochNineteen.source,
    toolchain: epochNineteen.toolchain,
    pristine: epochNineteen.pristine,
    license: epochNineteen.license,
    patches: [...epochNineteen.patches, patchRecord],
    coreExecutablePlugins: epochNineteen.coreExecutablePlugins,
    operationCatalog: epochNineteen.operationCatalog,
    operationSchemaRegistry: epochNineteen.operationSchemaRegistry
  }

  const report = validateSourceLock({
    lock,
    mode: 'patch-prefix',
    repositoryRoot,
    sourceLockPath: 'vendor/paperclip/source-locks/epoch-20.json',
    through: '1027-embedded-issue-dialog-close.patch'
  })
  assert.equal(report.lockEpoch, 20)
  assert.deepEqual(report.predecessor, lock.predecessor)
  assert.equal(report.patches.at(-1).file, patchRelativePath)

  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch20-dialog-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const patch of lock.patches) applyPatch(scratchRoot, patch.file)

  const dialog = fs.readFileSync(
    path.join(scratchRoot, 'ui/src/embed/EmbeddedCoreIssueDialog.tsx'),
    'utf8'
  )
  const closeIndex = dialog.indexOf('closeNewIssue();')
  const invalidateIndex = dialog.indexOf('void queryClient.invalidateQueries')
  assert.notEqual(closeIndex, -1)
  assert.notEqual(invalidateIndex, -1)
  assert.equal(closeIndex < invalidateIndex, true)
  assert.doesNotMatch(dialog, /await queryClient\.invalidateQueries/)
})
