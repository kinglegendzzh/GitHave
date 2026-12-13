import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessorPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-29.json')
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json')
const dashboardPatch = 'vendor/paperclip/patches/1039-embedded-simple-dashboard-i18n-v6.patch'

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

test('epoch30 adds the localized dashboard and one-click repository task flow', (t) => {
  const predecessor = JSON.parse(fs.readFileSync(predecessorPath, 'utf8'))
  const sourceLock = JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch30-v6-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })

  for (const record of sourceLock.patches) applyPatch(scratchRoot, record.file)

  assert.equal(sourceLock.schemaVersion, 30)
  assert.equal(sourceLock.lockEpoch, 30)
  assert.equal(sourceLock.predecessor.path, 'vendor/paperclip/source-locks/epoch-29.json')
  assert.equal(sourceLock.predecessor.sha256, sha256(fs.readFileSync(predecessorPath)))
  assert.deepEqual(sourceLock.patches.slice(0, -1), predecessor.patches)
  assert.deepEqual(sourceLock.patches.at(-1), {
    file: dashboardPatch,
    sha256: sha256(fs.readFileSync(path.join(repositoryRoot, dashboardPatch)))
  })

  const readUi = (relativePath) =>
    fs.readFileSync(path.join(scratchRoot, 'ui/src', relativePath), 'utf8')
  const app = readUi('App.tsx')
  const lifecycle = readUi('embed.tsx')
  const profile = readUi('embed/core-capability-profile.ts')
  const layout = readUi('components/EmbeddedLayout.tsx')
  const dashboard = readUi('embed/EmbeddedDashboard.tsx')
  const issueDialog = readUi('embed/EmbeddedCoreIssueDialog.tsx')
  const styles = readUi('embed.css')
  const en = JSON.parse(readUi('i18n/locales/en.json'))
  const zh = JSON.parse(readUi('i18n/locales/zh-CN.json'))

  assert.match(app, /path="dashboard" element=\{<EmbeddedDashboard \/>\}/)
  assert.match(app, /<Navigate to="\/dashboard" replace \/>/)
  assert.match(lifecycle, /\? "\/dashboard"/)
  assert.match(profile, /"\/dashboard"/)
  assert.match(layout, /data-paperclip-embedded-layout="v6"/)
  assert.match(layout, /embedded\.nav\.dashboard/)
  assert.match(dashboard, /queryKeys\.projects\.list/)
  assert.match(dashboard, /queryKeys\.agents\.list/)
  assert.match(dashboard, /queryKeys\.approvals\.list/)
  assert.match(dashboard, /openNewIssue\(\{ projectId: project\.id \}\)/)
  assert.match(dashboard, /openNewIssue\(\{ assigneeAgentId: agent\.id \}\)/)
  assert.match(issueDialog, /projectId: projectId \|\| undefined/)
  assert.match(issueDialog, /assigneeAgentId: assigneeAgentId \|\| undefined/)
  assert.match(styles, /--githave-paperclip-visual-system: v6/)
  assert.equal(typeof en.embedded.dashboard.title, 'string')
  assert.equal(typeof zh.embedded.dashboard.title, 'string')
  assert.deepEqual(Object.keys(zh.embedded.dashboard).sort(), Object.keys(en.embedded.dashboard).sort())
})
