import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { PaperclipEmbeddedStylesheet } from '../../src/main/paperclip/PaperclipEmbeddedStylesheet.js'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-14.json'), 'utf8')
)
const themePatch = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/1020-embedded-theme-bridge.patch'
)
const cacheRoot = os.tmpdir()

const CORE_THEME_TOKENS = Object.freeze([
  'background',
  'border',
  'card',
  'card-foreground',
  'foreground',
  'input',
  'muted',
  'muted-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'ring',
  'secondary',
  'secondary-foreground',
  'sidebar',
  'sidebar-foreground'
])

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

function stylesheetFixture(stylesheet) {
  const calls = []
  return {
    calls,
    owner: new PaperclipEmbeddedStylesheet({
      assetProtocol: {
        readStylesheet() {
          calls.push(['readStylesheet'])
          return stylesheet
        }
      },
      webContents: {
        insertCSS(css, options) {
          calls.push(['insertCSS', css, options])
          return Promise.resolve('theme-style-key')
        },
        isDestroyed() {
          return false
        },
        removeInsertedCSS(key) {
          calls.push(['removeInsertedCSS', key])
          return Promise.resolve()
        }
      }
    })
  }
}

test('loads the pinned upstream stylesheet behind one scoped accessible GitHave theme bridge', async () => {
  assert.equal(
    fs.existsSync(themePatch),
    true,
    'T027 RED: 1020 embedded theme bridge and stylesheet authority are not implemented'
  )
  const patchStats = fs.lstatSync(themePatch)
  assert.equal(patchStats.isFile(), true)
  assert.equal(patchStats.isSymbolicLink(), false)

  fs.mkdirSync(cacheRoot, { recursive: true })
  const scratchRoot = fs.mkdtempSync(path.join(cacheRoot, 'epoch14-theme-'))
  try {
    fs.cpSync(path.join(repositoryRoot, 'vendor/paperclip/upstream'), scratchRoot, {
      mode: fs.constants.COPYFILE_FICLONE,
      recursive: true,
      verbatimSymlinks: true
    })
    for (const patch of sourceLock.patches) {
      applyPatch(scratchRoot, path.join(repositoryRoot, ...patch.file.split('/')))
    }

    const entrySource = read(scratchRoot, 'ui/src/embed.tsx')
    const upstreamCss = read(scratchRoot, 'ui/src/index.css')
    const bridgeCss = read(scratchRoot, 'ui/src/embed.css')
    const combinedCss = `${upstreamCss}\n${bridgeCss}`

    assert.equal((entrySource.match(/import\s+["']\.\/index\.css["']/g) ?? []).length, 1)
    assert.equal((entrySource.match(/import\s+["']\.\/embed\.css["']/g) ?? []).length, 1)
    assert.doesNotMatch(entrySource, /import\(\s*["']\.\/embed\.css["']\s*\)/)

    assert.match(upstreamCss, /@plugin\s+["']@tailwindcss\/typography["']/)
    assert.match(upstreamCss, /--status-task-in_progress:/)
    assert.doesNotMatch(combinedCss, /https?:\/\/|fonts\.googleapis\.com|@import\s+url/i)
    assert.doesNotMatch(upstreamCss, /@font-face|\burl\s*\(/i)

    assert.match(bridgeCss, /\.githave-paperclip-root\s*\{[\s\S]*--githave-paperclip-theme-bridge:\s*v1/)
    assert.doesNotMatch(bridgeCss, /(^|[},]\s*):root\b/m)
    for (const theme of ['light', 'dark']) {
      assert.match(
        bridgeCss,
        new RegExp(`\\.githave-paperclip-root\\[data-paperclip-theme=["']${theme}["']\\]`)
      )
      assert.match(
        bridgeCss,
        new RegExp(`data-paperclip-theme=["']${theme}["'][^}]*color-scheme:\\s*${theme}`, 's')
      )
    }
    for (const token of CORE_THEME_TOKENS) {
      assert.match(bridgeCss, new RegExp(`--${token}:`), `missing scoped token --${token}`)
    }
    assert.match(bridgeCss, /\.githave-paperclip-root[\s\S]*:focus-visible/)
    assert.match(bridgeCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/)
    assert.match(bridgeCss, /@media\s*\(max-width:\s*720px\)/)
    assert.match(bridgeCss, /min-width:\s*0/)

    const changedPaths = [...fs.readFileSync(themePatch, 'utf8').matchAll(/^diff --git a\/(\S+) b\//gm)]
      .map((match) => match[1])
      .sort()
    assert.deepEqual(changedPaths, ['ui/src/embed.css', 'ui/src/embed.tsx', 'ui/src/index.css'])

    const invalid = stylesheetFixture('.githave-paperclip-root{color:CanvasText}\n')
    await assert.rejects(
      invalid.owner.ensureReady(),
      (error) => error?.code === 'EMBEDDED_STYLESHEET_INVALID'
    )
    assert.deepEqual(invalid.calls, [['readStylesheet']])

    const valid = stylesheetFixture(bridgeCss)
    assert.deepEqual(await valid.owner.ensureReady(), { installed: true })
    assert.equal(valid.calls[1][0], 'insertCSS')
    assert.deepEqual(valid.calls[1][2], { cssOrigin: 'author' })
  } finally {
    fs.rmSync(scratchRoot, { force: true, recursive: true })
  }
})
