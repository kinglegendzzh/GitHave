import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { assembleRuntime } from '../../../scripts/paperclip/assemble-runtime.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'),
    'utf8'
  )
)
const supersededSourceLocks = Array.from({ length: 29 }, (_, index) => index + 1).map((epoch) =>
  JSON.parse(
    fs.readFileSync(
      path.join(repositoryRoot, `vendor/paperclip/source-locks/epoch-${epoch}.json`),
      'utf8'
    )
  )
)
const runtimeInputLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json'), 'utf8')
)
const target = Object.freeze({ platform: 'darwin', arch: 'x64' })

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function write(root, relativePath, bytes, mode = 0o644) {
  const absolutePath = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true })
  fs.writeFileSync(absolutePath, bytes, { mode })
  return absolutePath
}

function makeFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-epoch-thirty-assembler-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const workspaceRoot = path.join(root, 'patched-source')
  const outputRoot = path.join(root, 'runtime')
  fs.mkdirSync(workspaceRoot, { recursive: true })

  const descriptors = [
    ['server/index.mjs', 'build/server/index.mjs', 'export const server = true\n', 0o644, 'server-entry'],
    [
      'ui/paperclip-core.iife.js',
      'build/ui/paperclip-core.iife.js',
      '(function(){globalThis.PaperclipCore={version:1}})();\n',
      0o644,
      'ui-iife'
    ],
    [
      'ui/web/index.html',
      'build/ui-web/index.html',
      '<!doctype html><html><body><div id="root"></div></body></html>\n',
      0o644,
      'ui-web-index'
    ],
    ['migrations/0001.sql', 'packages/db/src/migrations/0001.sql', 'select 1;\n', 0o644, 'migration'],
    ['skills/paperclip/SKILL.md', 'skills/paperclip/SKILL.md', '# Paperclip\n', 0o644, 'skill'],
    ['licenses/Paperclip-MIT.txt', 'LICENSE', 'MIT License\n', 0o644, 'license'],
    ['bin/node', 'private/node', 'fixture node', 0o755, 'executable'],
    ['bin/postgres', 'private/postgres', 'fixture postgres', 0o755, 'executable'],
    [
      'bin/paperclip-supervisor.mjs',
      'private/paperclip-supervisor.mjs',
      'export const supervisor = true\n',
      0o755,
      'supervisor'
    ]
  ].map(([destination, source, contents, mode, kind]) => ({
    destination,
    sourcePath: write(workspaceRoot, source, Buffer.from(contents), mode),
    kind
  }))
  const calls = []
  const driver = {
    async patchSource(request) {
      calls.push('patch')
      return { workspaceRoot, sourceLockDigest: request.sourceLockDigest }
    },
    async install(request) {
      calls.push('install')
      assert.equal(request.network, 'disabled')
      return { exitCode: 0 }
    },
    async build(request) {
      calls.push('build')
      assert.equal(request.network, 'disabled')
      return { exitCode: 0 }
    },
    async collect(request) {
      calls.push('collect')
      assert.equal(request.allowFilesystemDiscovery, false)
      return {
        files: descriptors,
        packageInventory: [
          {
            name: 'fixture-runtime-dependency',
            version: '1.2.3',
            license: 'MIT',
            packageJsonSha256: sha256(Buffer.from('fixture package json')),
            licenseFiles: []
          }
        ]
      }
    },
    async inspectExecutable() {
      calls.push('inspect')
      return {
        format: 'mach-o',
        platform: 'darwin',
        arch: 'x64',
        architectures: ['x64'],
        dynamicDependencies: []
      }
    },
    async cleanup() {
      calls.push('cleanup')
    }
  }
  return { calls, driver, outputRoot }
}

test('assembles epoch-30 authority without authoring, discovery, or usable claims', async (t) => {
  const fixture = makeFixture(t)
  assert.equal(sourceLock.schemaVersion, 30)
  assert.equal(sourceLock.lockEpoch, 30)
  assert.equal(sourceLock.state, 'complete')
  assert.deepEqual(
    sourceLock.patches.slice(-24).map((patch) => patch.file),
    [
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
  for (const superseded of supersededSourceLocks) {
    await assert.rejects(
      assembleRuntime({
        repositoryRoot,
        sourceLock: superseded,
        runtimeInputLock,
        target,
        verifiedCache: { status: 'verified', target: 'darwin-x64' },
        outputRoot: fixture.outputRoot,
        driver: fixture.driver
      }),
      (error) => error?.code === 'RUNTIME_ASSEMBLER_INPUT_INVALID'
    )
  }
  fixture.calls.length = 0

  const report = await assembleRuntime({
    repositoryRoot,
    sourceLock,
    runtimeInputLock,
    target,
    verifiedCache: { status: 'verified', target: 'darwin-x64' },
    outputRoot: fixture.outputRoot,
    driver: fixture.driver
  })

  assert.equal(report.status, 'assembled_unverified')
  assert.equal(Object.hasOwn(report, 'usable'), false)
  assert.equal(Object.hasOwn(report, 'verifiedRuntimeReceipt'), false)
  assert.deepEqual(fixture.calls, [
    'patch',
    'install',
    'build',
    'collect',
    'inspect',
    'inspect',
    'cleanup'
  ])

  const manifest = JSON.parse(
    fs.readFileSync(path.join(fixture.outputRoot, 'runtime-manifest.json'), 'utf8')
  )
  const sbom = JSON.parse(
    fs.readFileSync(path.join(fixture.outputRoot, 'sbom.spdx.json'), 'utf8')
  )
  assert.deepEqual(manifest.operationCatalog, sourceLock.operationCatalog)
  assert.deepEqual(manifest.operationSchemaRegistry, sourceLock.operationSchemaRegistry)
  assert.deepEqual(manifest.patches, sourceLock.patches)
  assert.equal(
    manifest.files.find((file) => file.path === 'ui/web/index.html')?.kind,
    'ui-web-index'
  )
  assert.equal(fs.existsSync(path.join(fixture.outputRoot, manifest.serverEntry)), true)
  assert.equal(fs.existsSync(path.join(fixture.outputRoot, 'licenses/Paperclip-MIT.txt')), true)

  for (const record of [sourceLock.operationCatalog, sourceLock.operationSchemaRegistry]) {
    const sourceBytes = fs.readFileSync(path.join(repositoryRoot, record.path))
    const runtimeBytes = fs.readFileSync(path.join(fixture.outputRoot, record.path))
    assert.deepEqual(runtimeBytes, sourceBytes)
    const manifestFile = manifest.files.find((file) => file.path === record.path)
    const sbomFile = sbom.files.find((file) => file.path === record.path)
    assert.equal(manifestFile.sha256, sha256(sourceBytes))
    assert.deepEqual(sbomFile, {
      path: record.path,
      sha256: sha256(sourceBytes),
      size: sourceBytes.length
    })
  }
})
