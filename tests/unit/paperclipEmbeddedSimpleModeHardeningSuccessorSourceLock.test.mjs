import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const sourceLockPath = path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-27.json')
const hardeningPatch = 'vendor/paperclip/patches/1035-embedded-simple-mode-hardening.patch'
const isolationPatch = 'vendor/paperclip/patches/1036-embedded-simple-mode-isolation.patch'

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

test('simple mode refreshes shared data and exposes only complete, localized core actions', (t) => {
  const lock = JSON.parse(fs.readFileSync(sourceLockPath, 'utf8'))
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-simple-hardening-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const record of lock.patches) applyPatch(scratchRoot, record.file)

  assert.deepEqual(lock.patches.slice(-2), [
    {
      file: hardeningPatch,
      sha256: sha256(fs.readFileSync(path.join(repositoryRoot, hardeningPatch)))
    },
    {
      file: isolationPatch,
      sha256: sha256(fs.readFileSync(path.join(repositoryRoot, isolationPatch)))
    }
  ])

  const readUi = (relativePath) =>
    fs.readFileSync(path.join(scratchRoot, 'ui/src', relativePath), 'utf8')
  const embed = readUi('embed.tsx')
  const breadcrumbs = readUi('components/BreadcrumbBar.tsx')
  const layout = readUi('components/EmbeddedLayout.tsx')
  const projects = readUi('pages/Projects.tsx')
  const agents = readUi('pages/Agents.tsx')
  const agentActions = readUi('components/AgentActionButtons.tsx')
  const approvals = readUi('pages/Approvals.tsx')
  const details = readUi('embed/EmbeddedCoreEntityDetail.tsx')
  const issueDialog = readUi('embed/EmbeddedCoreIssueDialog.tsx')
  const styles = readUi('embed.css')

  assert.match(embed, /activeQueryClient\?\.invalidateQueries\(\{ refetchType: "active" \}\)/)
  assert.doesNotMatch(embed, /PluginLauncherProvider/)
  assert.match(breadcrumbs, /const embedded = useEmbeddedCapabilityProfile\(\) !== null/)
  assert.match(breadcrumbs, /const globalToolbarSlots = embedded\s*\? null/)
  assert.match(
    issueDialog,
    /projectId:\s*newIssueDefaults\.projectId\s*\?\?\s*embeddedBootstrap\?\.bootstrapProjectId/
  )
  assert.match(layout, /<NewAgentDialog\s*\/>/)
  assert.match(layout, /queryClient\.invalidateQueries\(\{ refetchType: "active" \}\)/)
  assert.doesNotMatch(layout, /PaperclipLayout|EmbeddedWorkspaceMode|WORKSPACE_MODES/)
  assert.match(layout, /data-paperclip-embedded-layout="v3"/)
  assert.match(layout, /data-paperclip-visual-system="v3"/)

  assert.match(projects, /const canCreateProject = !embedded/)
  assert.match(projects, /canCreateProject\s*\?/)
  assert.match(projects, /t\("embedded\.ux\.taskCount", \{ count: project\.taskCount \?\? 0 \}\)/)
  assert.match(projects, /!embedded\s*\?\s*<MembershipAction/)
  assert.match(projects, /!embedded\s*\?\s*<StarToggle/)

  assert.match(agents, /!embedded\s*&&\s*!forceListView/)
  assert.match(agents, /!embedded\s*\?\s*<StarToggle/)
  assert.match(agents, /!embedded\s*\?\s*<MembershipAction/)
  assert.match(agentActions, /useEmbeddedCapability\(\)/)
  assert.match(agentActions, /agentsApi\.wakeup\(/)
  assert.match(agentActions, /embedded\s*\?\s*null\s*:/)

  assert.match(approvals, /useTranslation\(\)/)
  assert.match(approvals, /embedded\.approvals\.title/)
  assert.doesNotMatch(
    approvals,
    /"(?:Approvals|Failed to approve|Failed to reject|Pending|All|Select a company first|No pending approvals|No approvals yet)"/
  )

  assert.match(details, /rounded-2xl bg-card p-5 ring-1 ring-border\/55/)
  assert.doesNotMatch(details, /<main className="[^"]*border border-border/)
  assert.match(styles, /--githave-paperclip-visual-system: v3/)
  assert.match(styles, /--radius: 0\.75rem/)
  assert.doesNotMatch(styles, /(?:^|\n)\.githave-paperclip-(?:workspace-toolbar|refresh)(?:\b|:)/)
})
