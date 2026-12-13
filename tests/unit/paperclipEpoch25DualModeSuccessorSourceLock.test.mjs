import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessor = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-24.json'), 'utf8')
)
const patchRelativePath = 'vendor/paperclip/patches/1032-embedded-dual-mode-shell.patch'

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

test('epoch25 adds a single-root simple/professional embedded shell without authority growth', (t) => {
  const patchPath = path.join(repositoryRoot, patchRelativePath)
  assert.equal(
    fs.existsSync(patchPath),
    true,
    'T071 RED: 1032 dual-mode embedded shell patch does not exist'
  )

  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch25-mode-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const record of predecessor.patches) applyPatch(scratchRoot, record.file)
  applyPatch(scratchRoot, patchRelativePath)

  const read = (relativePath) => fs.readFileSync(path.join(scratchRoot, relativePath), 'utf8')
  const layout = read('ui/src/components/EmbeddedLayout.tsx')
  const stylesheet = read('ui/src/embed.css')
  const zh = read('ui/src/i18n/locales/zh-CN.json')
  const en = read('ui/src/i18n/locales/en.json')

  assert.match(layout, /type EmbeddedWorkspaceMode = "simple" \| "professional"/)
  assert.match(layout, /useState<EmbeddedWorkspaceMode>\("simple"\)/)
  assert.match(layout, /data-paperclip-workspace-mode=\{workspaceMode\}/)
  assert.match(layout, /data-paperclip-professional-chrome="true"/)
  assert.match(layout, /aria-label=\{t\("embedded\.mode\.label"\)\}/)
  assert.match(layout, /aria-pressed=\{workspaceMode === mode\}/)
  assert.equal((layout.match(/<Outlet\s*\/>/g) ?? []).length, 1)
  assert.doesNotMatch(layout, /<Layout\b|<Sidebar\b|from ["']\.\/Layout["']|from ["']\.\/Sidebar["']/)
  assert.doesNotMatch(layout, /fetch\(|https?:\/\/|localStorage|sessionStorage/)

  assert.match(stylesheet, /--githave-paperclip-dual-mode:\s*v1/)
  assert.match(stylesheet, /\[data-paperclip-workspace-mode="professional"\]/)
  assert.match(stylesheet, /prefers-reduced-motion:\s*reduce/)
  for (const locale of [zh, en]) {
    assert.match(locale, /"mode"\s*:/)
    assert.match(locale, /"simple"\s*:/)
    assert.match(locale, /"professional"\s*:/)
  }

  assert.equal(predecessor.operationCatalog.path, 'config/paperclip-transport-operations.json')
  assert.equal(predecessor.operationSchemaRegistry.path, 'config/paperclip-transport-schemas.json')
  assert.equal(predecessor.patches.length, 39)
})
