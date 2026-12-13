import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const environmentModulePath = path.join(
  repositoryRoot,
  'src/main/paperclip/ManagedAgentEnvironment.js'
)
const channelModulePath = path.join(
  repositoryRoot,
  'src/main/paperclip/VerifiedManagedExecutableAuthorityChannel.js'
)
const compatibilityLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-agent-cli.lock.json'), 'utf8')
)

assert.equal(
  fs.existsSync(channelModulePath),
  true,
  'P5-H14 RED: the Main-only verified executable authority channel is not implemented'
)

const { issueVerifiedManagedExecutableAuthority } = await import(
  pathToFileURL(environmentModulePath).href
)
const { createVerifiedManagedExecutableAuthorityChannel } = await import(
  pathToFileURL(channelModulePath).href
)

assert.equal(typeof issueVerifiedManagedExecutableAuthority, 'function')
assert.equal(typeof createVerifiedManagedExecutableAuthorityChannel, 'function')

const RUNTIME_MANIFEST_DIGEST = '1'.repeat(64)
const SOURCE_LOCK_DIGEST = '2'.repeat(64)
const GENERATION = 9
const NOW = 1_786_944_000_000

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function writeExecutable(root, name, marker = name) {
  const destination = path.join(root, name)
  fs.writeFileSync(destination, `#!/bin/sh\nprintf '%s\\n' '${marker}'\n`, { mode: 0o755 })
  return fs.realpathSync(destination)
}

function verifiedCompatibility(cliId, executablePath) {
  const lock = structuredClone(compatibilityLock)
  const bytesDigest = sha256(fs.readFileSync(executablePath))
  const entry = lock.clis[cliId]
  const exactVersion = cliId === 'claude' ? '2.1.226' : '0.145.0'
  const distribution = {
    packageName: entry.distributionPolicy.packageName,
    publisher: entry.distributionPolicy.publisher,
    registry: entry.distributionPolicy.registry,
    provenance: `${entry.distributionPolicy.provenancePrefix}@${exactVersion}`,
    artifactDigest: bytesDigest
  }
  return {
    compatibilityLock: lock,
    compatibilityResult: {
      schemaVersion: 1,
      cliId,
      exactVersion,
      status: 'verified',
      capabilityStatus: 'verified',
      reason: null,
      executablePath,
      distribution,
      version: {
        exitCode: 0,
        signal: null,
        stdout:
          cliId === 'claude'
            ? `${exactVersion} (Claude Code)\n`
            : `codex-cli ${exactVersion}\n`,
        stderr: ''
      },
      health: {
        exitCode: 0,
        signal: null,
        stdout:
          cliId === 'claude'
            ? 'Usage: claude [options] [command] [prompt]\nOptions:\n  --tools <tools...>\n  --disallowedTools <tools...>\nCommands:\nupdate|upgrade\n'
            : 'Codex CLI\nUsage: codex [OPTIONS]\n',
        stderr: ''
      }
    },
    cliId
  }
}

function authorityBinding(overrides = {}) {
  return {
    runtimeManifestDigest: RUNTIME_MANIFEST_DIGEST,
    sourceLockDigest: SOURCE_LOCK_DIGEST,
    generation: GENERATION,
    expiresAt: NOW + 60_000,
    ...overrides
  }
}

async function sidecarFixtureMain() {
  const cryptoModule = await import('node:crypto')
  const fsModule = await import('node:fs')
  const fixtureCrypto = cryptoModule.default
  const fixtureFs = fsModule.default

  function canonicalJson(value) {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
    if (value && typeof value === 'object') {
      return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
        .join(',')}}`
    }
    return JSON.stringify(value)
  }

  function digest(bytes) {
    return fixtureCrypto.createHash('sha256').update(bytes).digest('hex')
  }

  const input = fixtureFs.createReadStream(null, { fd: 6, autoClose: true })
  const output = fixtureFs.createWriteStream(null, { fd: 7, autoClose: true })
  let pending = Buffer.alloc(0)

  function ack(frame, bytes) {
    output.write(
      `${canonicalJson({
        schemaVersion: 1,
        kind: frame.kind,
        sequence: frame.sequence,
        status: 'accepted',
        frameDigest: digest(bytes)
      })}\n`
    )
  }

  input.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk])
    while (pending.length >= 4) {
      const size = pending.readUInt32BE(0)
      if (pending.length < 4 + size) return
      const bytes = pending.subarray(4, 4 + size)
      pending = pending.subarray(4 + size)
      const frame = JSON.parse(bytes.toString('utf8'))
      ack(frame, bytes)
      if (frame.kind === 'authority') {
        const stats = fixtureFs.statSync(frame.authority.canonicalPath, { bigint: true })
        process.stdout.write(
          `${canonicalJson({
            kind: 'final_spawn_identity',
            cliId: frame.authority.cliId,
            canonicalPath: fixtureFs.realpathSync(frame.authority.canonicalPath),
            fileIdentity: {
              platform: process.platform,
              device: stats.dev.toString(),
              inode: stats.ino.toString(),
              size: Number(stats.size),
              mtimeNs: stats.mtimeNs.toString()
            },
            sha256: digest(fixtureFs.readFileSync(frame.authority.canonicalPath))
          })}\n`
        )
      }
    }
  })

  fixtureFs.createReadStream(null, { fd: 4, autoClose: true }).resume()
}

function writeSidecarFixture(root) {
  const destination = path.join(root, 'authority-sidecar-fixture.mjs')
  fs.writeFileSync(destination, `(${sidecarFixtureMain.toString()})()\n`)
  return destination
}

function writeFailingSidecarFixture(root) {
  const destination = path.join(root, 'authority-sidecar-failing-fixture.mjs')
  fs.writeFileSync(
    destination,
    "process.stderr.write(JSON.stringify({ code: 'UNIX_SUPERVISOR_AUTHORITY_IMPORT_FAILED', message: '/private/secret/path' }) + '\\n')\n"
  )
  return destination
}

function waitForJsonLine(stream, timeoutMs = 2_000) {
  return new Promise((resolve, reject) => {
    let buffered = ''
    const timer = setTimeout(() => reject(new Error('fixture output timeout')), timeoutMs)
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      buffered += chunk
      const newline = buffered.indexOf('\n')
      if (newline < 0) return
      clearTimeout(timer)
      resolve(JSON.parse(buffered.slice(0, newline)))
    })
  })
}

function issue(cliId, executablePath, overrides = {}) {
  return issueVerifiedManagedExecutableAuthority(
    verifiedCompatibility(cliId, executablePath),
    authorityBinding(overrides),
    { now: () => NOW }
  )
}

function createChannel(overrides = {}) {
  return createVerifiedManagedExecutableAuthorityChannel({
    runtimeManifestDigest: RUNTIME_MANIFEST_DIGEST,
    sourceLockDigest: SOURCE_LOCK_DIGEST,
    generation: GENERATION,
    timeoutMs: 2_000,
    now: () => NOW,
    ...overrides
  })
}

test('keeps executable identity in an opaque Main receipt and binds the acknowledged final spawn', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-cli-authority-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const executablePath = writeExecutable(root, 'claude')
  const receipt = issue('claude', executablePath)
  assert.deepEqual(Object.keys(receipt).sort(), [
    'authorityDigest',
    'cliId',
    'schemaVersion',
    'status'
  ])
  assert.equal(JSON.stringify(receipt).includes(executablePath), false)
  assert.equal(Object.isFrozen(receipt), true)

  const channel = createChannel()
  const launched = await channel.launch({
    command: process.execPath,
    args: [writeSidecarFixture(root)],
    cwd: root,
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
    launchFrame: Buffer.from('{}'),
    guardSecret: Buffer.alloc(32, 7),
    detached: false
  })
  assert.equal(channel.status, 'acknowledged')
  assert.equal(JSON.stringify(channel).includes(executablePath), false)
  assert.equal(JSON.stringify(launched).includes(executablePath), false)

  const finalIdentityPromise = waitForJsonLine(launched.stdout)
  const installed = await channel.install(receipt)
  assert.deepEqual(installed, {
    schemaVersion: 1,
    status: 'acknowledged',
    cliId: 'claude',
    authorityDigest: receipt.authorityDigest
  })
  const finalIdentity = await finalIdentityPromise
  const stats = fs.statSync(executablePath, { bigint: true })
  assert.deepEqual(finalIdentity, {
    kind: 'final_spawn_identity',
    cliId: 'claude',
    canonicalPath: executablePath,
    fileIdentity: {
      platform: process.platform,
      device: stats.dev.toString(),
      inode: stats.ino.toString(),
      size: Number(stats.size),
      mtimeNs: stats.mtimeNs.toString()
    },
    sha256: sha256(fs.readFileSync(executablePath))
  })
  await channel.close()
})

test('rejects command, symlink, hardlink, byte-swap, expiry, replay, generation and CLI-ID drift before authority reaches a spawn', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-cli-authority-negative-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const executablePath = writeExecutable(root, 'claude')

  const commandDrift = verifiedCompatibility('claude', executablePath)
  commandDrift.compatibilityResult.executablePath = writeExecutable(root, 'other-command')
  assert.throws(
    () =>
      issueVerifiedManagedExecutableAuthority(commandDrift, authorityBinding(), {
        now: () => NOW
      }),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_DRIFT'
  )

  const symlinkPath = path.join(root, 'claude-link')
  fs.symlinkSync(executablePath, symlinkPath)
  const symlinkInput = verifiedCompatibility('claude', executablePath)
  symlinkInput.compatibilityResult.executablePath = symlinkPath
  assert.throws(
    () =>
      issueVerifiedManagedExecutableAuthority(symlinkInput, authorityBinding(), {
        now: () => NOW
      }),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_DRIFT'
  )

  const hardlinkPath = path.join(root, 'claude-hardlink')
  fs.linkSync(executablePath, hardlinkPath)
  assert.throws(
    () => issue('claude', executablePath),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_DRIFT'
  )
  fs.unlinkSync(hardlinkPath)

  const receipt = issue('claude', executablePath)
  const channel = createChannel()
  const launched = await channel.launch({
    command: process.execPath,
    args: [writeSidecarFixture(root)],
    cwd: root,
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
    launchFrame: Buffer.from('{}'),
    guardSecret: Buffer.alloc(32, 9),
    detached: false
  })
  let finalSpawnCount = 0
  launched.stdout.on('data', (chunk) => {
    finalSpawnCount += String(chunk).split('final_spawn_identity').length - 1
  })

  fs.appendFileSync(executablePath, '# byte swap\n')
  await assert.rejects(
    channel.install(receipt),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_DRIFT'
  )
  assert.equal(finalSpawnCount, 0)

  const restoredPath = writeExecutable(root, 'claude-restored')
  const replayReceipt = issue('claude', restoredPath)
  await channel.install(replayReceipt)
  await assert.rejects(
    channel.install(replayReceipt),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_REPLAY'
  )

  const expired = issue('claude', restoredPath, { expiresAt: NOW })
  await assert.rejects(
    channel.install(expired),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_EXPIRED'
  )

  const wrongGeneration = issue('claude', restoredPath, { generation: GENERATION + 1 })
  await assert.rejects(
    channel.install(wrongGeneration),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_BINDING_MISMATCH'
  )

  const cliSwap = verifiedCompatibility('claude', restoredPath)
  cliSwap.cliId = 'codex'
  assert.throws(
    () =>
      issueVerifiedManagedExecutableAuthority(cliSwap, authorityBinding(), {
        now: () => NOW
      }),
    (error) => error?.code === 'MANAGED_AGENT_INPUT_INVALID'
  )
  await channel.close()
})

test('keeps the authority pipe out of renderer, environment, database, logs and public results', () => {
  const environmentSource = fs.readFileSync(environmentModulePath, 'utf8')
  const channelSource = fs.readFileSync(channelModulePath, 'utf8')
  assert.match(environmentSource, /WeakMap/)
  assert.match(channelSource, /stdio:\s*\[[^\]]*'pipe'[^\]]*'pipe'/s)
  assert.doesNotMatch(channelSource, /ipcRenderer|contextBridge|localStorage|sessionStorage/)
  assert.doesNotMatch(channelSource, /process\.env\[[^\]]*(?:AUTHORITY|EXECUTABLE|COMMAND)/i)
  assert.doesNotMatch(channelSource, /console\.|INSERT\s+INTO|UPDATE\s+.+SET/i)
})

test('retains only a stable supervisor diagnostic when the child exits before acknowledgement', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-cli-authority-diagnostic-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const channel = createChannel()

  let failure
  try {
    await channel.launch({
      command: process.execPath,
      args: [writeFailingSidecarFixture(root)],
      cwd: root,
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      launchFrame: Buffer.from('{}'),
      guardSecret: Buffer.alloc(32, 5),
      detached: false
    })
  } catch (error) {
    failure = error
  }

  assert.equal(failure?.code, 'MANAGED_EXECUTABLE_AUTHORITY_ACK_FAILED')
  assert.equal(failure?.diagnosticCode, 'UNIX_SUPERVISOR_AUTHORITY_IMPORT_FAILED')
  assert.equal(Object.keys(failure).includes('diagnosticCode'), false)
  assert.equal(JSON.stringify(failure).includes('/private/secret/path'), false)
})
