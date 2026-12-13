import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'))
const scripts = packageJson.scripts

const packagingScripts = [
  'build:linux',
  'build:mac',
  'build:mac:arm',
  'build:mac:x64',
  'build:release',
  'build:release:mac',
  'build:release:win',
  'build:win',
  'ci:dist:linux',
  'ci:dist:mac',
  'ci:dist:win'
]

test('routes every installer packaging entry through the locked Paperclip wrapper', () => {
  assert.equal(scripts['paperclip:package-artifact'], 'node scripts/paperclip/package-artifact.mjs')
  for (const scriptName of packagingScripts) {
    assert.equal(
      scripts[scriptName],
      'npm run paperclip:package-artifact --',
      `${scriptName} must require the wrapper closed CLI`
    )
  }
})

test('keeps release orchestration and gate as explicit descriptor consumers', () => {
  assert.equal(scripts['paperclip:release-platform'], 'node scripts/paperclip/release-platform.mjs')
  assert.equal(scripts['paperclip:release-gate'], 'node scripts/paperclip/release-gate.mjs')
  assert.equal(scripts['paperclip:package-artifact'].includes('release-gate'), false)
  assert.equal(scripts['paperclip:release-gate'].includes('dist'), false)
  assert.equal(scripts['paperclip:release-platform'].includes('dist'), false)
})

test('contains no mutable builder or prune-before-pack fallback in release paths', () => {
  for (const scriptName of packagingScripts) {
    const command = scripts[scriptName]
    assert.doesNotMatch(
      command,
      /electron-builder|npx|--yes|npm\s+prune|ci:prune|curl|wget|\bfind\b|\bdist\b/iu,
      `${scriptName} must not bypass the wrapper`
    )
  }
  assert.equal(scripts.build, 'electron-vite build')
  assert.equal(scripts['paperclip:package-artifact'].includes('node_modules/.bin'), false)
})

test('runs exactly one closed release wrapper per platform workflow job', () => {
  const workflow = fs.readFileSync(
    path.join(repositoryRoot, '.github/workflows/paperclip-runtime-matrix.yml'),
    'utf8'
  )
  assert.equal((workflow.match(/node scripts\/paperclip\/release-platform\.mjs/gu) ?? []).length, 1)
  assert.match(workflow, /--platform="\$PAPERCLIP_PLATFORM"/u)
  assert.match(workflow, /--arch="\$PAPERCLIP_ARCH"/u)
  assert.match(workflow, /--mode=release/u)
  assert.match(workflow, /--offline/u)
  assert.match(workflow, /--descriptor-out="\$PAPERCLIP_ARTIFACT_DESCRIPTOR"/u)
  assert.doesNotMatch(
    workflow,
    /verify-source-lock\.mjs|assemble-runtime\.mjs|package-artifact\.mjs|verify-packaged-host-resources\.mjs|release-gate\.mjs/iu
  )
  assert.doesNotMatch(workflow, /npx|latest|npm\s+prune|curl|wget|https?:/iu)
})
