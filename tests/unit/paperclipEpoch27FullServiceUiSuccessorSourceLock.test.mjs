import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessorPath = path.join(
  repositoryRoot,
  'vendor/paperclip/source-locks/epoch-26.json'
)
const predecessor = JSON.parse(fs.readFileSync(predecessorPath, 'utf8'))
const localePatchRelativePath =
  'vendor/paperclip/patches/1034-professional-ui-locale-bootstrap.patch'
const simpleModePatchRelativePath =
  'vendor/paperclip/patches/1035-embedded-simple-mode-hardening.patch'
const simpleModeIsolationPatchRelativePath =
  'vendor/paperclip/patches/1036-embedded-simple-mode-isolation.patch'

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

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

test('epoch27 full-service UI selects only the host-bridged initial locale', (t) => {
  const lockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-27.json')
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch27-ui-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const record of predecessor.patches) applyPatch(scratchRoot, record.file)
  applyPatch(scratchRoot, localePatchRelativePath)
  applyPatch(scratchRoot, simpleModePatchRelativePath)
  applyPatch(scratchRoot, simpleModeIsolationPatchRelativePath)

  const i18n = fs.readFileSync(path.join(scratchRoot, 'ui/src/i18n/index.ts'), 'utf8')
  assert.match(i18n, /__GITHAVE_PAPERCLIP_LOCALE__/)
  assert.match(i18n, /supportedLocales\.includes\(requested\)/)
  assert.match(i18n, /lng:\s*resolveInitialLocale\(\)/)
  assert.doesNotMatch(i18n, /fetch\(|ipcRenderer|x-githave-paperclip-session/)

  assert.equal(lock.schemaVersion, 27)
  assert.equal(lock.lockEpoch, 27)
  assert.equal(lock.predecessor.path, 'vendor/paperclip/source-locks/epoch-26.json')
  assert.equal(lock.predecessor.sha256, sha256(fs.readFileSync(predecessorPath)))
  assert.deepEqual(lock.patches.slice(0, -3), predecessor.patches)
  assert.deepEqual(lock.patches.slice(-3), [
    {
      file: localePatchRelativePath,
      sha256: sha256(fs.readFileSync(path.join(repositoryRoot, localePatchRelativePath)))
    },
    {
      file: simpleModePatchRelativePath,
      sha256: sha256(fs.readFileSync(path.join(repositoryRoot, simpleModePatchRelativePath)))
    },
    {
      file: simpleModeIsolationPatchRelativePath,
      sha256: sha256(fs.readFileSync(path.join(repositoryRoot, simpleModeIsolationPatchRelativePath)))
    }
  ])
})
