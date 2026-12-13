import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const moduleUrl = (name) =>
  pathToFileURL(path.join(repositoryRoot, `src/main/agentToolchains/${name}.js`)).href
const { loadLockedToolRegistry } = await import(moduleUrl('LockedToolRegistry'))
const { createPrivateToolStore } = await import(moduleUrl('PrivateToolStore'))
const { createToolchainJournal } = await import(moduleUrl('ToolchainJournal'))
const { createToolMutationLeaseRegistry } = await import(moduleUrl('ToolMutationLeaseRegistry'))
const { createAgentToolchainTransactionManager } = await import(
  moduleUrl('AgentToolchainTransactionManager')
)
const verifierUrl = pathToFileURL(
  path.join(repositoryRoot, 'scripts/agent-toolchains/verify-lock.mjs')
).href
const { verifyLockedAssetDirectory } = await import(verifierUrl)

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

function createFixture(t, version = '1.2.3', probeOutput = `codex-cli ${version}\n`) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-tool-transaction-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const executable = Buffer.from(`#!/bin/sh\necho codex-cli ${version}\n`)
  const notice = Buffer.from('Fixture license\n')
  const archive = Buffer.from(`archive-${version}\n`)
  const lock = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, 'config/agent-toolchains.lock.json'), 'utf8')
  )
  const files = [
    { path: 'LICENSE', byteLength: notice.length, sha256: sha256(notice), mode: 'data' },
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
        version,
        origin: `https://downloads.example.invalid/codex/${version}/codex-darwin-arm64.tar.gz`,
        redirectHosts: [],
        assetName: 'codex-darwin-arm64.tar.gz',
        byteLength: archive.length,
        sha256: sha256(archive),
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
          outputRegex: `^codex-cli ${version.replaceAll('.', '\\.')}\\n?$`,
          outputStream: 'stdout',
          timeoutMs: 5000,
          maxOutputBytes: 8192
        }
      }
    },
    probeProfile: 'codex_cli'
  }
  fs.mkdirSync(path.join(root, 'config'))
  const lockPath = path.join(root, 'config/agent-toolchains.lock.json')
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)
  const registry = loadLockedToolRegistry({ repositoryRoot: root, lockPath })
  const store = createPrivateToolStore({
    binaryRoot: path.join(root, 'binaries'),
    userDataRoot: path.join(root, 'user-data'),
    allowedToolIds: registry.toolIds
  })
  const journal = createToolchainJournal({
    journalRoot: path.join(root, 'journals'),
    allowedToolIds: registry.toolIds
  })
  const leases = createToolMutationLeaseRegistry({ allowedToolIds: registry.toolIds })
  const calls = []
  const manager = createAgentToolchainTransactionManager({
    registry,
    store,
    journal,
    leases,
    assetAcquirer: async (input) => {
      calls.push({
        kind: 'acquire',
        input: {
          toolId: input.toolId,
          platformId: input.platformId,
          channelId: input.channelId,
          registryDigest: input.registry.registryDigest
        }
      })
      const downloadRoot = path.join(root, 'download')
      fs.mkdirSync(downloadRoot, { recursive: true })
      const artifactPath = path.join(downloadRoot, `codex-${version}.tar.gz`)
      fs.writeFileSync(artifactPath, archive)
      return {
        toolId: 'codex',
        platformId: 'darwin-arm64',
        channelId: 'stable',
        version,
        artifactPath,
        artifactDigest: sha256(archive),
        byteLength: archive.length,
        registryDigest: registry.registryDigest
      }
    },
    extractor: {
      async extract(input) {
        calls.push({ kind: 'extract', input: structuredClone(input) })
        fs.mkdirSync(path.join(input.stagingPath, 'bin'), { recursive: true })
        fs.writeFileSync(path.join(input.stagingPath, 'LICENSE'), notice, { mode: 0o600 })
        fs.writeFileSync(path.join(input.stagingPath, 'bin/codex'), executable, { mode: 0o700 })
      }
    },
    assetVerifier: verifyLockedAssetDirectory,
    probeDriver: {
      async run(input) {
        calls.push({ kind: 'probe', input: structuredClone(input) })
        return { exitCode: 0, signal: null, stdout: probeOutput, stderr: '' }
      }
    },
    idFactory(kind) {
      return kind === 'attempt'
        ? `attempt-${version.replaceAll('.', '-')}`
        : `install-${version.replaceAll('.', '-')}`
    },
    clock: () => '2026-08-29T00:00:00.000Z'
  })
  return { root, registry, store, journal, leases, manager, calls, executable }
}

test('runs downloaded → verified → staged → probed → promoted with fixed probe argv', async (t) => {
  const value = createFixture(t)
  const result = await value.manager.install({
    toolId: 'codex',
    platformId: 'darwin-arm64',
    channelId: 'stable'
  })
  assert.equal(result.state, 'promoted')
  assert.equal(value.store.inspectActive('codex').receipt.version, '1.2.3')
  assert.equal(value.journal.read('codex').state, 'promoted')
  assert.deepEqual(
    value.calls.map((call) => call.kind),
    ['acquire', 'extract', 'probe']
  )
  assert.deepEqual(value.calls[2].input.argv, ['--version'])
  assert.equal(value.calls[2].input.shell, false)
})

test('probe failure leaves the prior active version untouched and records a diagnosable failure', async (t) => {
  const value = createFixture(t, '2.0.0', 'unexpected output\n')
  const staged = value.store.prepareStaging({ toolId: 'codex', attemptId: 'existing-v1' })
  fs.mkdirSync(path.join(staged.stagingPath, 'bin'), { recursive: true })
  const priorBytes = Buffer.from('prior version\n')
  fs.writeFileSync(path.join(staged.stagingPath, 'bin/codex'), priorBytes, { mode: 0o700 })
  value.store.promoteVersion({
    toolId: 'codex',
    platformId: 'darwin-arm64',
    version: '1.0.0',
    attemptId: 'existing-v1',
    installationId: 'install-existing-v1',
    registryDigest: value.registry.registryDigest,
    manifestDigest: 'c'.repeat(64),
    entrypoint: 'bin/codex',
    entrypointDigest: sha256(priorBytes),
    updatedAt: '2026-08-29T00:00:00.000Z'
  })
  await assert.rejects(
    () =>
      value.manager.install({
        toolId: 'codex',
        platformId: 'darwin-arm64',
        channelId: 'stable'
      }),
    (error) => error?.code === 'TOOLCHAIN_PROBE_FAILED'
  )
  assert.equal(value.store.inspectActive('codex').receipt.version, '1.0.0')
  assert.equal(value.journal.read('codex').state, 'failed')
  assert.equal(value.journal.read('codex').failureCode, 'probe_failed')
})

test('active run lease blocks update and uninstall without killing the run', async (t) => {
  const value = createFixture(t)
  const run = value.leases.acquireRunLease({
    toolId: 'codex',
    version: '1.2.3',
    ownerId: 'task-1'
  })
  await assert.rejects(
    () =>
      value.manager.install({
        toolId: 'codex',
        platformId: 'darwin-arm64',
        channelId: 'stable'
      }),
    (error) => error?.code === 'TOOLCHAIN_IN_USE'
  )
  assert.throws(
    () => value.manager.uninstall({ toolId: 'codex' }),
    (error) => error?.code === 'TOOLCHAIN_IN_USE'
  )
  assert.equal(value.leases.inspect('codex').runLeaseCount, 1)
  run.release()
})

test('restart recovery removes a partial staging attempt but never user data', (t) => {
  const value = createFixture(t)
  const staged = value.store.prepareStaging({ toolId: 'codex', attemptId: 'partial-attempt' })
  fs.writeFileSync(path.join(staged.stagingPath, 'partial'), 'partial\n')
  fs.mkdirSync(value.store.userDataPath('codex'), { recursive: true })
  fs.writeFileSync(path.join(value.store.userDataPath('codex'), 'session'), 'preserve\n')
  value.journal.write({
    journalSchemaVersion: 1,
    attemptId: 'partial-attempt',
    toolId: 'codex',
    platformId: 'darwin-arm64',
    channelId: 'stable',
    version: '1.2.3',
    registryDigest: value.registry.registryDigest,
    artifactDigest: 'b'.repeat(64),
    manifestDigest: 'c'.repeat(64),
    state: 'staged',
    previousVersion: null,
    failureCode: null,
    updatedAt: '2026-08-29T00:00:00.000Z'
  })
  assert.deepEqual(value.manager.recover('codex'), {
    action: 'cleaned_partial_attempt',
    attemptId: 'partial-attempt'
  })
  assert.equal(fs.existsSync(staged.stagingPath), false)
  assert.equal(fs.existsSync(path.join(value.store.userDataPath('codex'), 'session')), true)
})

test('rollback swaps to the verified predecessor and ordinary uninstall preserves user data', (t) => {
  const value = createFixture(t, '2.0.0')
  const installDirect = (version, attemptId, bytes) => {
    const staged = value.store.prepareStaging({ toolId: 'codex', attemptId })
    fs.mkdirSync(path.join(staged.stagingPath, 'bin'), { recursive: true })
    fs.writeFileSync(path.join(staged.stagingPath, 'bin/codex'), bytes, { mode: 0o700 })
    value.store.promoteVersion({
      toolId: 'codex',
      platformId: 'darwin-arm64',
      version,
      attemptId,
      installationId: `install-${attemptId}`,
      registryDigest: value.registry.registryDigest,
      manifestDigest: version === '1.0.0' ? 'c'.repeat(64) : 'd'.repeat(64),
      entrypoint: 'bin/codex',
      entrypointDigest: sha256(bytes),
      updatedAt: '2026-08-29T00:00:00.000Z'
    })
  }
  installDirect('1.0.0', 'direct-v1', Buffer.from('version one\n'))
  installDirect('2.0.0', 'direct-v2', Buffer.from('version two\n'))
  assert.equal(value.store.inspectActive('codex').receipt.version, '2.0.0')
  assert.deepEqual(value.manager.rollback({ toolId: 'codex' }), {
    toolId: 'codex',
    state: 'rolled_back',
    version: '1.0.0'
  })
  assert.equal(value.store.inspectActive('codex').receipt.version, '1.0.0')
  assert.equal(value.store.readPointer('codex', 'predecessor').version, '2.0.0')

  fs.mkdirSync(value.store.userDataPath('codex'), { recursive: true })
  fs.writeFileSync(path.join(value.store.userDataPath('codex'), 'session'), 'preserve\n')
  assert.deepEqual(value.manager.uninstall({ toolId: 'codex' }), {
    toolId: 'codex',
    state: 'uninstalled',
    userDataPreserved: true
  })
  assert.equal(fs.existsSync(path.join(value.store.userDataPath('codex'), 'session')), true)
})
