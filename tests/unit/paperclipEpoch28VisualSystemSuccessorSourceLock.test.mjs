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
  'vendor/paperclip/source-locks/epoch-27.json'
)
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-28.json')
const visualPatch = 'vendor/paperclip/patches/1037-embedded-simple-mode-visual-system-v4.patch'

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

test('epoch28 makes the simple-mode visual successor explicit and replayable', (t) => {
  const predecessor = JSON.parse(fs.readFileSync(predecessorPath, 'utf8'))
  const sourceLock = JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch28-v4-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })

  for (const record of sourceLock.patches) applyPatch(scratchRoot, record.file)

  assert.equal(sourceLock.schemaVersion, 28)
  assert.equal(sourceLock.lockEpoch, 28)
  assert.equal(sourceLock.predecessor.path, 'vendor/paperclip/source-locks/epoch-27.json')
  assert.equal(sourceLock.predecessor.sha256, sha256(fs.readFileSync(predecessorPath)))
  assert.deepEqual(sourceLock.patches.slice(0, -1), predecessor.patches)
  assert.deepEqual(sourceLock.patches.at(-1), {
    file: visualPatch,
    sha256: sha256(fs.readFileSync(path.join(repositoryRoot, visualPatch)))
  })

  const readUi = (relativePath) =>
    fs.readFileSync(path.join(scratchRoot, 'ui/src', relativePath), 'utf8')
  const layout = readUi('components/EmbeddedLayout.tsx')
  const issues = readUi('components/IssuesList.tsx')
  const styles = readUi('embed.css')
  const english = readUi('i18n/locales/en.json')
  const chinese = readUi('i18n/locales/zh-CN.json')

  assert.match(layout, /data-paperclip-embedded-layout="v4"/)
  assert.match(layout, /data-paperclip-visual-system="v4"/)
  assert.match(layout, /githave-paperclip-workspace-frame/)
  assert.match(issues, /data-paperclip-issues-list=\{embedded \? "v4" : undefined\}/)
  assert.match(issues, /embedded\.tasks\.overviewTitle/)
  assert.match(issues, /githave-paperclip-issues-metrics/)
  assert.match(styles, /--githave-paperclip-visual-system: v4/)
  assert.match(styles, /githave-paperclip-issues-overview/)
  assert.match(styles, /\[data-paperclip-issues-list="v4"\] \[data-issue-row-id\]/)
  assert.match(english, /"overviewTitle": "Task command center"/)
  assert.match(chinese, /"overviewTitle": "任务指挥中心"/)
  assert.doesNotMatch(layout, /data-paperclip-visual-system="v3"/)
})
