import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const registryModulePath = path.join(
  repositoryRoot,
  'src/main/agentToolchains/LockedToolRegistry.js'
)
const verifierModulePath = path.join(repositoryRoot, 'scripts/agent-toolchains/verify-lock.mjs')
const { loadLockedToolRegistry } = await import(pathToFileURL(registryModulePath).href)
const { verifyAgentToolchainsLock, verifyLockedAssetDirectory } = await import(
  pathToFileURL(verifierModulePath).href
)

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function createRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-tool-lock-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

function lockedFixture(t) {
  const root = createRoot(t)
  const configRoot = path.join(root, 'config')
  fs.mkdirSync(configRoot)
  const lock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/agent-toolchains.lock.json'), 'utf8')
  )
  const executable = Buffer.from('#!/bin/sh\necho codex-cli 1.2.3\n')
  const notice = Buffer.from('Fixture license notice\n')
  const files = [
    {
      path: 'LICENSE',
      byteLength: notice.length,
      sha256: sha256(notice),
      mode: 'data'
    },
    {
      path: 'bin/codex',
      byteLength: executable.length,
      sha256: sha256(executable),
      mode: 'executable'
    }
  ]
  lock.tools.codex.platforms['darwin-arm64'] = {
    availability: 'locked_assets',
    authority: null,
    channels: {
      stable: {
        version: '1.2.3',
        origin: 'https://downloads.example.invalid/codex/1.2.3/codex-darwin-arm64.tar.gz',
        redirectHosts: [],
        assetName: 'codex-darwin-arm64.tar.gz',
        byteLength: 17,
        sha256: sha256(Buffer.from('fixture-archive\n')),
        extraction: 'tar_gz',
        fileCount: files.length,
        treeDigest: sha256(Buffer.from(canonicalJson(files))),
        files,
        entrypoint: 'bin/codex',
        license: {
          spdx: 'Apache-2.0',
          noticePath: 'LICENSE',
          sourcePath: 'codex/LICENSE.txt'
        },
        probe: {
          argv: ['--version'],
          outputRegex: '^codex-cli 1\\.2\\.3\\n?$',
          outputStream: 'stdout',
          timeoutMs: 5000,
          maxOutputBytes: 8192
        }
      }
    },
    probeProfile: 'codex_cli'
  }
  const lockPath = path.join(configRoot, 'agent-toolchains.lock.json')
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)
  return { root, lockPath, executable, notice }
}

test('reports a canonical registry digest and explicit pending tool set', () => {
  const report = verifyAgentToolchainsLock({ repositoryRoot })
  assert.match(report.registryDigest, /^[a-f0-9]{64}$/u)
  assert.equal(report.toolCount, 8)
  assert.deepEqual(report.existingAuthorities, ['paperclip', 'cc-switch'])
  assert.deepEqual(report.lockedTools, ['codex', 'claude', 'opencode', 'pi', 'deepseek-harness'])
  assert.deepEqual(report.pendingTools, [])
  assert.deepEqual(report.unsupportedTools, ['hermes'])
})

test('verifies the exact extracted file list, digests, sizes, mode and license notice', (t) => {
  const fixture = lockedFixture(t)
  const assetRoot = path.join(fixture.root, 'asset')
  fs.mkdirSync(path.join(assetRoot, 'bin'), { recursive: true })
  fs.writeFileSync(path.join(assetRoot, 'LICENSE'), fixture.notice, { mode: 0o600 })
  fs.writeFileSync(path.join(assetRoot, 'bin/codex'), fixture.executable, { mode: 0o700 })
  const registry = loadLockedToolRegistry({
    repositoryRoot: fixture.root,
    lockPath: fixture.lockPath
  })
  const receipt = verifyLockedAssetDirectory({
    registry,
    toolId: 'codex',
    platformId: 'darwin-arm64',
    channelId: 'stable',
    assetRoot
  })
  assert.equal(receipt.toolId, 'codex')
  assert.equal(receipt.version, '1.2.3')
  assert.equal(receipt.entrypoint, path.join(fs.realpathSync(assetRoot), 'bin/codex'))
  assert.match(receipt.manifestDigest, /^[a-f0-9]{64}$/u)
  assert.equal(Object.isFrozen(receipt), true)
})

test('fails closed on digest drift, extra files, symlinks and missing executable mode', (t) => {
  const scenarios = [
    (root) => fs.writeFileSync(path.join(root, 'bin/codex'), 'tampered\n', { mode: 0o700 }),
    (root) => fs.writeFileSync(path.join(root, 'EXTRA'), 'unexpected\n'),
    (root) => {
      fs.rmSync(path.join(root, 'bin/codex'))
      fs.symlinkSync('/bin/sh', path.join(root, 'bin/codex'))
    },
    (root) => fs.chmodSync(path.join(root, 'bin/codex'), 0o600)
  ]
  for (const mutate of scenarios) {
    const fixture = lockedFixture(t)
    const assetRoot = path.join(fixture.root, 'asset')
    fs.mkdirSync(path.join(assetRoot, 'bin'), { recursive: true })
    fs.writeFileSync(path.join(assetRoot, 'LICENSE'), fixture.notice, { mode: 0o600 })
    fs.writeFileSync(path.join(assetRoot, 'bin/codex'), fixture.executable, { mode: 0o700 })
    mutate(assetRoot)
    const registry = loadLockedToolRegistry({
      repositoryRoot: fixture.root,
      lockPath: fixture.lockPath
    })
    assert.throws(
      () =>
        verifyLockedAssetDirectory({
          registry,
          toolId: 'codex',
          platformId: 'darwin-arm64',
          channelId: 'stable',
          assetRoot
        }),
      (error) => error?.code === 'TOOLCHAIN_ASSET_INVALID'
    )
  }
})
