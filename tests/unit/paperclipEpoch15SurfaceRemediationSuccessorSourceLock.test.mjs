import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-15.json'), 'utf8')
)

function applyPatch(root, patchPath) {
  const result = spawnSync('git', ['apply', '--whitespace=nowarn', patchPath], {
    cwd: root,
    encoding: 'utf8',
    shell: false
  })
  assert.equal(
    result.status,
    0,
    `patch replay failed for ${path.basename(patchPath)}: ${result.stderr || result.stdout}`
  )
}

function read(root, relativePath) {
  return fs.readFileSync(path.join(root, ...relativePath.split('/')), 'utf8')
}

test('epoch15 exposes a localized compact shell and scopes first-use tasks to the trusted project', (t) => {
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch15-surface-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))

  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const patch of sourceLock.patches) {
    applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
  }

  const layout = read(scratchRoot, 'ui/src/components/EmbeddedLayout.tsx')
  assert.match(layout, /data-paperclip-compact-navigation="true"/)
  assert.match(layout, /md:hidden/)
  assert.match(layout, /embedded\.nav\.newTask/)
  assert.match(layout, /embedded\.nav\.tasks/)

  const issues = read(scratchRoot, 'ui/src/pages/Issues.tsx')
  assert.match(issues, /projectId:\s*embeddedBootstrap\?\.bootstrapProjectId/)
  assert.match(issues, /"trusted-project",\s*embeddedBootstrap\?\.bootstrapProjectId/)
  assert.doesNotMatch(issues, /label:\s*"Tasks"/)
  assert.doesNotMatch(issues, /message="Select a company to view tasks\."/)
  assert.match(issues, /t\("embedded\.tasks\.breadcrumb"\)/)
  assert.match(issues, /t\("embedded\.tasks\.selectCompany"\)/)

  const adapter = read(scratchRoot, 'ui/src/embed/api-adapter.ts')
  const issuesListDefinition = adapter.match(
    /operationId: "paperclip\.embedded\.issues\.list\.v2",[\s\S]*?queryKeys: \[([\s\S]*?)\],/
  )
  assert.ok(issuesListDefinition)
  assert.match(issuesListDefinition[1], /"projectId"/)

  const english = JSON.parse(read(scratchRoot, 'ui/src/i18n/locales/en.json'))
  const chinese = JSON.parse(read(scratchRoot, 'ui/src/i18n/locales/zh-CN.json'))
  const requiredKeys = [
    ['embedded', 'common', 'cancel'],
    ['embedded', 'tasks', 'breadcrumb'],
    ['embedded', 'tasks', 'selectCompany'],
    ['embedded', 'issueDialog', 'title'],
    ['embedded', 'issueDialog', 'description']
  ]
  for (const keyPath of requiredKeys) {
    let enValue = english
    let zhValue = chinese
    for (const key of keyPath) {
      enValue = enValue?.[key]
      zhValue = zhValue?.[key]
    }
    assert.equal(typeof enValue, 'string', `missing English key ${keyPath.join('.')}`)
    assert.equal(typeof zhValue, 'string', `missing Chinese key ${keyPath.join('.')}`)
    assert.notEqual(enValue.trim(), '')
    assert.notEqual(zhValue.trim(), '')
    assert.notEqual(enValue, zhValue)
  }

  const dialog = read(scratchRoot, 'ui/src/embed/EmbeddedCoreIssueDialog.tsx')
  assert.match(dialog, /embedded\.common\.cancel/)
  assert.match(dialog, /embedded\.issueDialog\.title/)
  assert.match(dialog, /embedded\.issueDialog\.description/)
  assert.doesNotMatch(dialog, /t\("common\.cancel"\)/)

  const stylesheet = read(scratchRoot, 'ui/src/embed.css')
  assert.match(stylesheet, /data-paperclip-embedded-layout="v2"/)
  assert.doesNotMatch(stylesheet, /data-paperclip-embedded-layout="v1"/)
})
