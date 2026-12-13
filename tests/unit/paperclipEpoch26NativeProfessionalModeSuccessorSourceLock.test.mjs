import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const predecessor = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-25.json'), 'utf8')
)
const patchRelativePath =
  'vendor/paperclip/patches/1033-embedded-native-professional-mode.patch'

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

test('epoch26 professional mode mounts the native Paperclip layout while simple mode stays embedded', (t) => {
  const patchPath = path.join(repositoryRoot, patchRelativePath)
  assert.equal(fs.existsSync(patchPath), true, '1033 native professional mode patch does not exist')

  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-epoch26-mode-'))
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
  const embed = read('ui/src/embed.tsx')

  assert.match(layout, /import \{ Layout as PaperclipLayout \} from "\.\/Layout"/)
  assert.match(layout, /if \(workspaceMode === "professional"\)/)
  assert.match(layout, /<PaperclipLayout\s*\/>/)
  assert.match(layout, /data-paperclip-native-professional="true"/)
  assert.match(layout, /data-paperclip-embedded-layout="v2"/)
  assert.equal((layout.match(/<Outlet\s*\/>/g) ?? []).length, 1)
  assert.doesNotMatch(layout, /fetch\(|https?:\/\/|localStorage|sessionStorage/)

  assert.match(stylesheet, /\.githave-paperclip-native-professional\s*\{/)
  assert.match(stylesheet, /\.githave-paperclip-native-mode-switch\s*\{/)
  assert.match(embed, /import\("\.\/plugins\/launchers"\)/)
  assert.match(embed, /<PluginLauncherProvider>/)
  assert.match(embed, /<App layout=\{EmbeddedLayout\} runtimeUiPlugins=\{false\}\s*\/>/)

  assert.equal(predecessor.operationCatalog.path, 'config/paperclip-transport-operations.json')
  assert.equal(predecessor.operationSchemaRegistry.path, 'config/paperclip-transport-schemas.json')
  assert.equal(predecessor.patches.length, 40)
})
