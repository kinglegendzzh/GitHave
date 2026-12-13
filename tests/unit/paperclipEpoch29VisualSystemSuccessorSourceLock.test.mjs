import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessorPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-28.json')
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-29.json')
const visualPatch = 'vendor/paperclip/patches/1038-embedded-simple-mode-visual-system-v5.patch'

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

test('epoch29 binds shared primitives and overlays to the GitHave visual contract', (t) => {
  const predecessor = JSON.parse(fs.readFileSync(predecessorPath, 'utf8'))
  const sourceLock = JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch29-v5-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })

  for (const record of sourceLock.patches) applyPatch(scratchRoot, record.file)

  assert.equal(sourceLock.schemaVersion, 29)
  assert.equal(sourceLock.lockEpoch, 29)
  assert.equal(sourceLock.predecessor.path, 'vendor/paperclip/source-locks/epoch-28.json')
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
  const issueDialog = readUi('embed/EmbeddedCoreIssueDialog.tsx')
  const entityDetail = readUi('embed/EmbeddedCoreEntityDetail.tsx')
  const newAgentDialog = readUi('components/NewAgentDialog.tsx')
  const approvals = readUi('pages/Approvals.tsx')

  assert.match(layout, /data-paperclip-embedded-layout="v5"/)
  assert.match(layout, /data-paperclip-visual-system="v5"/)
  assert.match(issues, /data-paperclip-issues-list=\{embedded \? "v5" : undefined\}/)
  assert.match(styles, /--githave-paperclip-visual-system: v5/)
  assert.match(styles, /--background: var\(--gh-bg-0/)
  assert.match(styles, /\[data-slot="dialog-content"\]/)
  assert.match(styles, /\[data-slot="select-content"\]/)
  assert.match(styles, /\[data-slot="dropdown-menu-content"\]/)
  assert.match(styles, /prefers-reduced-motion: reduce/)
  assert.match(styles, /--gh-duration-normal, 200ms/)
  assert.doesNotMatch(styles, /radial-gradient/)
  assert.doesNotMatch(styles, /linear-gradient/)
  assert.doesNotMatch(layout, /rounded-(?:xl|2xl)/)
  assert.doesNotMatch(entityDetail, /<select\b/)
  assert.doesNotMatch(entityDetail, /rounded-(?:xl|2xl)/)
  assert.match(entityDetail, /SelectTrigger/)
  assert.doesNotMatch(newAgentDialog.match(/function EmbeddedNewAgentDialog[\s\S]*?export function NewAgentDialog/)?.[0] ?? '', /<select\b/)
  assert.match(newAgentDialog, /DialogTitle/)
  assert.match(newAgentDialog, /DialogDescription/)
  assert.match(issueDialog, /data-paperclip-dialog-header="true"/)
  assert.match(issueDialog, /data-paperclip-dialog-body="true"/)
  assert.match(issueDialog, /data-paperclip-dialog-footer="true"/)
  assert.match(issueDialog, /DialogTitle/)
  assert.match(issueDialog, /DialogDescription/)
  assert.match(approvals, /approveMutation\.variables === approval\.id/)
  assert.match(approvals, /rejectMutation\.variables === approval\.id/)
  assert.match(approvals, /isPending=\{approving \|\| rejecting\}/)

  for (const relativePath of [
    'components/ui/alert-dialog.tsx',
    'components/ui/dropdown-menu.tsx',
    'components/ui/popover.tsx',
    'components/ui/select.tsx',
    'components/ui/sheet.tsx',
    'components/ui/tooltip.tsx'
  ]) {
    const primitive = readUi(relativePath)
    assert.match(primitive, /usePortalHost/)
    assert.match(primitive, /container=/)
  }
})
