import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'

import {
  createEmbedBundleManifest,
  createEmbedViteConfigSource
} from '../../scripts/paperclip/build-embed.mjs'
import { canonicalSourceLockDigest } from '../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../..')
const activeSourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-23.json'),
    'utf8'
  )
)

function manifestInput(bundleSource) {
  return {
    assetFiles: [],
    bridgeVersion: 1,
    bundleBytes: Buffer.from(bundleSource),
    bundleFile: 'paperclip-core.iife.js',
    lifecycleVersion: 1,
    operationCatalog: activeSourceLock.operationCatalog,
    operationSchemaRegistry: activeSourceLock.operationSchemaRegistry,
    patches: activeSourceLock.patches,
    source: {
      commit: activeSourceLock.source.commit,
      tree: activeSourceLock.source.tree
    },
    sourceLockDigest: canonicalSourceLockDigest(activeSourceLock)
  }
}

test('closes the isolated browser global at build time without restoring executable authority', () => {
  const config = createEmbedViteConfigSource({
    buildRoot: '/tmp/githave-paperclip-build',
    workspaceRoot: '/tmp/githave-paperclip-source'
  })

  assert.match(config, /^\s*self:\s*"globalThis",$/m)
  assert.equal(config.match(/^\s*self:\s*"globalThis",$/gm)?.length, 1)
  assert.match(config, /^\s*Function:\s*"__githavePaperclipForbiddenFunction",$/m)
  assert.doesNotMatch(config, /executeJavaScriptInIsolatedWorld|globalThis\.self\s*=/)
  assert.match(config, /function __githavePaperclipExecutableConstructorDisabled\(\)\{/)
  assert.doesNotMatch(config, /__githavePaperclipExecutableConstructorDisabled=\(\)=>/)

  const introLiteral = config.match(/^\s*intro:\s*("(?:\\.|[^"])*"),$/m)?.[1]
  assert.equal(typeof introLiteral, 'string')
  const guardSource = JSON.parse(introLiteral)
  const guardBehavior = vm.runInNewContext(`${guardSource}
    const capture = (action) => { try { action(); return null } catch (error) { return error.code } };
    ({
      direct: capture(() => __githavePaperclipForbiddenFunction('return 1')),
      construct: capture(() => new __githavePaperclipForbiddenFunction('return 1')),
      inspected: __githavePaperclipForbiddenFunction.prototype.toString.call(function sample() {})
    });`)
  assert.equal(guardBehavior.direct, 'EMBEDDED_EXECUTABLE_CONSTRUCTOR_DISABLED')
  assert.equal(guardBehavior.construct, 'EMBEDDED_EXECUTABLE_CONSTRUCTOR_DISABLED')
  assert.match(guardBehavior.inspected, /^function sample\(\)/)

  assert.throws(
    () =>
      createEmbedBundleManifest(
        manifestInput(
          "var GitHavePaperclipCore=(()=>{const root=typeof self==='object'&&self;return{mount(){return root},unmount(){}}})();\n"
        )
      ),
    (error) => error?.code === 'EMBED_BUNDLE_UNSAFE'
  )
})
