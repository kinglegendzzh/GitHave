import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessor = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-23.json'), 'utf8')
)
const productionPatch = 'vendor/paperclip/patches/1030-embedded-production-core.patch'
const visualPatch = 'vendor/paperclip/patches/1031-embedded-core-visual-system.patch'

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

test('epoch24 presents one modern responsive GitHave visual system', (t) => {
  const visualPatchPath = path.join(repositoryRoot, visualPatch)
  assert.equal(
    fs.existsSync(visualPatchPath),
    true,
    'T064 RED: 1031 embedded Core visual system patch does not exist'
  )

  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch24-visual-'))
  t.after(() => fs.rmSync(scratchRoot, { force: true, recursive: true }))
  fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
    mode: fs.constants.COPYFILE_FICLONE,
    recursive: true,
    verbatimSymlinks: true
  })
  for (const record of predecessor.patches) applyPatch(scratchRoot, record.file)
  applyPatch(scratchRoot, productionPatch)
  applyPatch(scratchRoot, visualPatch)

  const read = (relativePath) => fs.readFileSync(path.join(scratchRoot, relativePath), 'utf8')
  const stylesheet = read('ui/src/embed.css')
  const layout = read('ui/src/components/EmbeddedLayout.tsx')
  const detail = read('ui/src/embed/EmbeddedCoreEntityDetail.tsx')

  assert.match(stylesheet, /--githave-paperclip-visual-system:\s*v2/)
  assert.match(stylesheet, /--primary:\s*oklch\([^;]+\)/)
  assert.match(stylesheet, /data-paperclip-theme="dark"/)
  assert.match(stylesheet, /color-scheme:\s*dark/)
  assert.match(stylesheet, /:focus-visible/)
  assert.match(stylesheet, /prefers-reduced-motion:\s*reduce/)
  assert.match(stylesheet, /max-width:\s*720px/)
  assert.doesNotMatch(stylesheet, /linear-gradient|radial-gradient/)

  assert.match(layout, /data-paperclip-visual-system="v2"/)
  assert.match(layout, /data-paperclip-workspace-sidebar="true"/)
  assert.match(layout, /data-paperclip-workspace-content="true"/)
  assert.match(detail, /data-paperclip-visual-density="comfortable"/)
  assert.doesNotMatch(layout, /Unknown workspace view/)
})
