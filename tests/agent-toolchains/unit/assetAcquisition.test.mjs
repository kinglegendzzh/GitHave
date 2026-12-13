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
const acquisitionModulePath = path.join(
  repositoryRoot,
  'scripts/agent-toolchains/acquire-asset.mjs'
)
const { loadLockedToolRegistry } = await import(pathToFileURL(registryModulePath).href)
const { acquireLockedAsset } = await import(pathToFileURL(acquisitionModulePath).href)

const archive = Buffer.from('fixture-archive\n')
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-tool-acquire-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  fs.mkdirSync(path.join(root, 'config'))
  const lock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/agent-toolchains.lock.json'), 'utf8')
  )
  lock.tools.codex.platforms['darwin-arm64'] = {
    availability: 'locked_assets',
    authority: null,
    channels: {
      stable: {
        version: '1.2.3',
        origin: 'https://downloads.example.invalid/codex/1.2.3/codex-darwin-arm64.tar.gz',
        redirectHosts: [],
        assetName: 'codex-darwin-arm64.tar.gz',
        byteLength: archive.length,
        sha256: sha256(archive),
        extraction: 'tar_gz',
        fileCount: 2,
        treeDigest: sha256(Buffer.from('fixture-tree')),
        files: [
          { path: 'LICENSE', byteLength: 1, sha256: sha256(Buffer.from('x')), mode: 'data' },
          { path: 'bin/codex', byteLength: 1, sha256: sha256(Buffer.from('y')), mode: 'executable' }
        ],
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
  const lockPath = path.join(root, 'config/agent-toolchains.lock.json')
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)
  return {
    root,
    registry: loadLockedToolRegistry({ repositoryRoot: root, lockPath })
  }
}

function response(bytes, overrides = {}) {
  return {
    ok: true,
    status: 200,
    url: 'https://downloads.example.invalid/codex/1.2.3/codex-darwin-arm64.tar.gz',
    headers: {
      get: (name) => (name.toLowerCase() === 'content-length' ? String(bytes.length) : null)
    },
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    },
    ...overrides
  }
}

test('acquires only the registry-selected immutable asset and durably promotes verified bytes', async (t) => {
  const value = fixture(t)
  const calls = []
  const result = await acquireLockedAsset({
    registry: value.registry,
    toolId: 'codex',
    platformId: 'darwin-arm64',
    channelId: 'stable',
    downloadRoot: path.join(value.root, 'downloads'),
    fetchImpl: async (url, options) => {
      calls.push({ url, options })
      return response(archive)
    }
  })
  assert.deepEqual(calls, [
    {
      url: 'https://downloads.example.invalid/codex/1.2.3/codex-darwin-arm64.tar.gz',
      options: { method: 'GET', redirect: 'follow', cache: 'no-store', credentials: 'omit' }
    }
  ])
  assert.equal(fs.readFileSync(result.artifactPath, 'utf8'), archive.toString('utf8'))
  assert.equal(result.artifactDigest, sha256(archive))
  assert.equal(fs.existsSync(`${result.artifactPath}.partial`), false)
})

test('rejects redirect, response URL drift, length drift and digest drift without promotion', async (t) => {
  const scenarios = [
    response(archive, { status: 302, ok: false }),
    response(archive, { url: 'https://mirror.invalid/codex.tar.gz' }),
    response(archive, { headers: { get: () => String(archive.length + 1) } }),
    response(Buffer.from('tampered-archive\n'))
  ]
  for (const serverResponse of scenarios) {
    const value = fixture(t)
    const downloadRoot = path.join(value.root, 'downloads')
    await assert.rejects(
      () =>
        acquireLockedAsset({
          registry: value.registry,
          toolId: 'codex',
          platformId: 'darwin-arm64',
          channelId: 'stable',
          downloadRoot,
          fetchImpl: async () => serverResponse
        }),
      (error) => error?.code === 'TOOLCHAIN_ACQUISITION_FAILED'
    )
    assert.equal(
      fs.existsSync(path.join(downloadRoot, 'codex', '1.2.3', 'codex-darwin-arm64.tar.gz')),
      false
    )
  }
})

test('refuses a pending tool before invoking the network driver', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-tool-pending-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const registry = loadLockedToolRegistry({ repositoryRoot })
  let called = false
  await assert.rejects(
    () =>
      acquireLockedAsset({
        registry,
        toolId: 'hermes',
        platformId: 'darwin-arm64',
        channelId: 'stable',
        downloadRoot: root,
        fetchImpl: async () => {
          called = true
          return response(archive)
        }
      }),
    (error) => error?.code === 'TOOLCHAIN_ACQUISITION_FORBIDDEN'
  )
  assert.equal(called, false)
})
