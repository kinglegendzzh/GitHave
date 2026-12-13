import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessorRelativePath = 'vendor/paperclip/source-locks/epoch-22.json'
const successorRelativePath = 'vendor/paperclip/source-locks/epoch-23.json'
const patchRelativePath = 'vendor/paperclip/patches/1029-embedded-core-ux-polish.patch'
const predecessorBytes = fs.readFileSync(path.join(repositoryRoot, predecessorRelativePath))
const predecessor = JSON.parse(predecessorBytes.toString('utf8'))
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

test('epoch23 is a UX-only successor with one clear localized Core path', (t) => {
  const patchPath = path.join(repositoryRoot, patchRelativePath)
  assert.equal(
    fs.existsSync(patchPath),
    true,
    'T055 RED: 1029 embedded Core UX patch does not exist'
  )

  const patch = fs.readFileSync(patchPath, 'utf8')
  assert.doesNotMatch(
    patch,
    /(?:^\+\+\+ b\/|^--- a\/)(?:server|packages|ui\/src\/api)\//mu,
    'UX successor must not change server, adapter, or embedded API authority'
  )

  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch23-ux-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const record of predecessor.patches) applyPatch(scratchRoot, record.file)
  applyPatch(scratchRoot, patchRelativePath)

  const read = (relativePath) => fs.readFileSync(path.join(scratchRoot, relativePath), 'utf8')
  const zh = JSON.parse(read('ui/src/i18n/locales/zh-CN.json'))
  const en = JSON.parse(read('ui/src/i18n/locales/en.json'))
  assert.deepEqual(Object.keys(zh.embedded.ux).sort(), Object.keys(en.embedded.ux).sort())
  assert.equal(zh.embedded.nav.agents, '智能体')
  assert.equal(zh.embedded.ux.newTask, '新建任务')
  assert.equal(zh.embedded.ux.searchTasks, '搜索任务…')
  assert.equal(zh.embedded.ux.projectsTitle, '项目')
  assert.equal(zh.embedded.ux.agentsTitle, '智能体')
  assert.equal(zh.embedded.unsupportedCapability.title, '当前为安全浏览模式')
  assert.doesNotMatch(JSON.stringify(zh.embedded), /精确操作闭包|高级能力暂不可用/)

  const issues = read('ui/src/components/IssuesList.tsx')
  const projects = read('ui/src/pages/Projects.tsx')
  const agents = read('ui/src/pages/Agents.tsx')
  const actions = read('ui/src/components/AgentActionButtons.tsx')
  const detail = read('ui/src/embed/EmbeddedCoreEntityDetail.tsx')
  const capability = read('ui/src/context/EmbeddedCapabilityContext.tsx')

  assert.doesNotMatch(issues, /placeholder="Search tasks\.\.\."|"New Task"/)
  assert.doesNotMatch(projects, />\s*Add Project\s*</)
  assert.doesNotMatch(agents, />\s*New Agent\s*</)
  assert.doesNotMatch(actions, />\s*(?:Duplicate Agent|Copy Agent ID|Reset Sessions|Terminate)\s*</)
  assert.match(detail, /data-paperclip-core-detail-card="true"/)
  assert.match(capability, /data-paperclip-capability-guidance="true"/)
  assert.match(capability, /bg-primary\/5/)

  const successor = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, successorRelativePath), 'utf8')
  )
  assert.equal(successor.schemaVersion, 23)
  assert.equal(successor.lockEpoch, 23)
  assert.deepEqual(successor.predecessor, {
    path: predecessorRelativePath,
    sha256: sha256(predecessorBytes)
  })
})
