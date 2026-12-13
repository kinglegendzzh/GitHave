import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildEmbedBundle,
  verifyEmbedBundleDirectory
} from '../../../scripts/paperclip/build-embed.mjs'
import { canonicalSourceLockDigest } from '../../../scripts/paperclip/verify-source-lock.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/build-embed.mjs')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'),
    'utf8'
  )
)
const supersededSourceLocks = Array.from({ length: 22 }, (_, index) => index + 1).map((epoch) =>
  JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, `vendor/paperclip/source-locks/epoch-${epoch}.json`),
      'utf8'
    )
  )
)
function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function makeFixture(
  t,
  bundleSource =
    'var GitHavePaperclipCore=(()=>{const query={fetch(){return 1}};return{mount(){return query.fetch()},unmount(){}}})();\n'
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-epoch-thirty-embed-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const workspaceRoot = path.join(root, 'patched-source')
  const outputRoot = path.join(root, 'embed')
  const entryPath = path.join(workspaceRoot, 'ui/src/embed.tsx')
  fs.mkdirSync(path.dirname(entryPath), { recursive: true })
  fs.writeFileSync(entryPath, 'export const embed = true\n')
  const invocations = []
  const runner = (invocation) => {
    invocations.push(invocation)
    const configIndex = invocation.argv.indexOf('--config')
    assert.notEqual(configIndex, -1)
    const configSource = fs.readFileSync(invocation.argv[configIndex + 1], 'utf8')
    const outDirLiteral = /^\s*outDir:\s*("(?:[^"\\]|\\.)*"),$/m.exec(configSource)?.[1]
    assert.equal(typeof outDirLiteral, 'string')
    const buildRoot = JSON.parse(outDirLiteral)
    fs.mkdirSync(buildRoot, { recursive: true })
    fs.writeFileSync(path.join(buildRoot, 'paperclip-core.iife.js'), bundleSource)
    return { exitCode: 0, stderr: '', stdout: '' }
  }
  return {
    invocations,
    outputRoot,
    patchedSource: {
      schemaVersion: 1,
      status: 'verified',
      sourceLockDigest: canonicalSourceLockDigest(sourceLock),
      workspaceRoot
    },
    runner
  }
}

function buildFixture(fixture, lock = sourceLock) {
  return buildEmbedBundle({
    outputRoot: fixture.outputRoot,
    patchedSource: fixture.patchedSource,
    repositoryRoot,
    runner: fixture.runner,
    sourceLock: lock
  })
}

test('builds from the verified epoch-30 patched authority and binds its exact digests', (t) => {
  const fixture = makeFixture(t)
  const report = buildFixture(fixture)
  assert.equal(report.status, 'verified')
  assert.equal(fixture.invocations.length, 1)
  assert.equal(fixture.invocations[0].command, process.execPath)
  assert.deepEqual(
    fixture.invocations[0].argv.slice(0, 3),
    [
      path.join(repositoryRoot, 'scripts/paperclip/bootstrap-pnpm.mjs'),
      '--mode=offline',
      '--'
    ]
  )

  const manifest = verifyEmbedBundleDirectory(fixture.outputRoot)
  assert.deepEqual(
    Object.keys(manifest).sort(compareCodePoints),
    [
      'assets',
      'bridgeVersion',
      'bundle',
      'format',
      'lifecycleVersion',
      'operationCatalog',
      'operationSchemaRegistry',
      'patches',
      'schemaVersion',
      'source',
      'sourceLockDigest'
    ].sort(compareCodePoints)
  )
  assert.equal(manifest.sourceLockDigest, canonicalSourceLockDigest(sourceLock))
  assert.deepEqual(manifest.source, {
    commit: sourceLock.source.commit,
    tree: sourceLock.source.tree
  })
  assert.deepEqual(manifest.operationCatalog, sourceLock.operationCatalog)
  assert.deepEqual(manifest.operationSchemaRegistry, sourceLock.operationSchemaRegistry)
  assert.deepEqual(manifest.patches, sourceLock.patches)
  assert.deepEqual(
    manifest.patches.slice(-28).map((patch) => patch.file),
    [
      'vendor/paperclip/patches/1012-held-cli-custody-basename.patch',
      'vendor/paperclip/patches/1013-upstream-app-restore.patch',
      'vendor/paperclip/patches/1014-trusted-bootstrap-context.patch',
      'vendor/paperclip/patches/1015-embedded-api-adapter.patch',
      'vendor/paperclip/patches/1016-embedded-query-semantics.patch',
      'vendor/paperclip/patches/1017-embedded-capability-profile.patch',
      'vendor/paperclip/patches/1018-embedded-first-use.patch',
      'vendor/paperclip/patches/1019-embedded-core-i18n.patch',
      'vendor/paperclip/patches/1020-embedded-theme-bridge.patch',
      'vendor/paperclip/patches/1021-embedded-issues-core-closure.patch',
      'vendor/paperclip/patches/1022-embedded-issues-operation-authority.patch',
      'vendor/paperclip/patches/1023-embedded-core-views-closure.patch',
      'vendor/paperclip/patches/1024-core-remediation.patch',
      'vendor/paperclip/patches/1025-embedded-surface-remediation.patch',
      'vendor/paperclip/patches/1026-embedded-locale-fallback.patch',
      'vendor/paperclip/patches/1027-embedded-issue-dialog-close.patch',
      'vendor/paperclip/patches/1028-embedded-claude-strict-tool-surface.patch',
      'vendor/paperclip/patches/1029-embedded-core-ux-polish.patch',
      'vendor/paperclip/patches/1030-embedded-production-core.patch',
      'vendor/paperclip/patches/1031-embedded-core-visual-system.patch',
      'vendor/paperclip/patches/1032-embedded-dual-mode-shell.patch',
      'vendor/paperclip/patches/1033-embedded-native-professional-mode.patch',
      'vendor/paperclip/patches/1034-professional-ui-locale-bootstrap.patch',
      'vendor/paperclip/patches/1035-embedded-simple-mode-hardening.patch',
      'vendor/paperclip/patches/1036-embedded-simple-mode-isolation.patch',
      'vendor/paperclip/patches/1037-embedded-simple-mode-visual-system-v4.patch',
      'vendor/paperclip/patches/1038-embedded-simple-mode-visual-system-v5.patch',
      'vendor/paperclip/patches/1039-embedded-simple-dashboard-i18n-v6.patch'
    ]
  )
  const bundleSource = fs.readFileSync(
    path.join(fixture.outputRoot, manifest.bundle.file),
    'utf8'
  )
  assert.match(bundleSource, /query\.fetch\(\)/)
  assert.doesNotMatch(
    bundleSource,
    /\b(?:globalThis|self|window)\s*(?:\.\s*(?:EventSource|WebSocket|fetch)\b|\[\s*["'](?:EventSource|WebSocket|fetch)["']\s*\])/
  )
  assert.doesNotMatch(bundleSource, /https?:\/\/|\/api\//)
  assert.doesNotMatch(
    fs.readFileSync(implementationPath, 'utf8'),
    /build-operation-transport-authority|buildOperationTransportAuthority/
  )
})

test('rejects superseded locks, forged patched receipts, and browser transport authority', (t) => {
  for (const superseded of supersededSourceLocks) {
    const legacy = makeFixture(t)
    assert.throws(
      () => buildFixture(legacy, superseded),
      (error) => error?.code === 'EMBED_BUILD_INPUT_INVALID'
    )
    legacy.patchedSource.sourceLockDigest = canonicalSourceLockDigest(superseded)
    assert.throws(
      () => buildFixture(legacy, superseded),
      (error) => error?.code === 'EMBED_BUILD_INPUT_INVALID'
    )
    assert.equal(legacy.invocations.length, 0)
  }

  const forged = makeFixture(t)
  forged.patchedSource.sourceLockDigest = '0'.repeat(64)
  assert.throws(
    () => buildFixture(forged),
    (error) => error?.code === 'EMBED_BUILD_INPUT_INVALID'
  )

  const browserAuthority = makeFixture(
    t,
    "var GitHavePaperclipCore=(()=>({mount(){return fetch('/api/issues')}}))();\n"
  )
  assert.throws(
    () => buildFixture(browserAuthority),
    (error) => error?.code === 'EMBED_BUNDLE_UNSAFE'
  )

  for (const source of [
    "var GitHavePaperclipCore=(()=>globalThis.fetch('opaque-id'))();\n",
    "var GitHavePaperclipCore=(()=>window['fetch']('opaque-id'))();\n",
    "var GitHavePaperclipCore=(()=>new WebSocket('opaque-id'))();\n",
    "var GitHavePaperclipCore=(()=>self.EventSource('opaque-id'))();\n"
  ]) {
    const authority = makeFixture(t, source)
    assert.throws(
      () => buildFixture(authority),
      (error) => error?.code === 'EMBED_BUNDLE_UNSAFE'
    )
  }
})
