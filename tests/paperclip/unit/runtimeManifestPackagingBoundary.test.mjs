import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const boundaryPath = path.join(
  repositoryRoot,
  'src/main/paperclip/executablePluginClosureDigest.js'
)
const runtimeManifestPath = path.join(repositoryRoot, 'src/main/paperclip/runtimeManifest.js')
const assemblerPath = path.join(repositoryRoot, 'scripts/paperclip/assemble-runtime.mjs')

test('keeps build-only runtime assembly dependencies out of the packaged Main bundle', async () => {
  assert.equal(
    fs.existsSync(boundaryPath),
    true,
    'Local packaged Main requires a pure executable-plugin closure digest boundary'
  )

  const runtimeManifestSource = fs.readFileSync(runtimeManifestPath, 'utf8')
  const assemblerSource = fs.readFileSync(assemblerPath, 'utf8')
  const boundarySource = fs.readFileSync(boundaryPath, 'utf8')

  assert.doesNotMatch(runtimeManifestSource, /scripts\/paperclip\/assemble-runtime\.mjs/u)
  assert.match(assemblerSource, /executablePluginClosureDigest\.js/u)
  assert.doesNotMatch(boundarySource, /lzma-native|\besbuild\b|createRequire/u)

  const { canonicalExecutablePluginClosureDigest } = await import(
    pathToFileURL(boundaryPath).href
  )
  const first = canonicalExecutablePluginClosureDigest({
    digest: '0'.repeat(64),
    modules: [{ dependencies: [], moduleId: 'plugin.js', sha256: '1'.repeat(64), size: 12 }]
  })
  const second = canonicalExecutablePluginClosureDigest({
    modules: [{ dependencies: [], moduleId: 'plugin.js', sha256: '1'.repeat(64), size: 12 }],
    digest: 'f'.repeat(64)
  })
  assert.match(first, /^[a-f0-9]{64}$/u)
  assert.equal(first, second)
})
