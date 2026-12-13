import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/EmbeddedSecretChannel.js')

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-10K RED: EmbeddedSecretChannel.js must implement the adjacent GREEN'
)

const { buildScrubbedChildEnv, createEmbeddedSecretChannel, launchEmbeddedSidecar } = await import(
  pathToFileURL(implementationPath).href
)

const digest = (character) => character.repeat(64)
const binding = Object.freeze({
  installationIdentity: digest('a'),
  launchNonce: digest('b'),
  runtimeManifestDigest: digest('c'),
  userDataIdentity: Object.freeze({ device: '16777231', inode: '9283746' })
})

function writeFixture(root, source, name = 'sidecar-fixture.mjs') {
  const file = path.join(root, name)
  fs.writeFileSync(file, source)
  return file
}

function sidecarFixtureSource() {
  return String.raw`
import crypto from 'node:crypto'
import fs from 'node:fs'

function readExact(fd, size) {
  const output = Buffer.alloc(size)
  let offset = 0
  while (offset < size) {
    const count = fs.readSync(fd, output, offset, size - offset, null)
    if (count === 0) throw new Error('unexpected control-pipe EOF')
    offset += count
  }
  return output
}

const controlFd = Number(process.env.GITHAVE_PAPERCLIP_GUARD_CONTROL_FD)
const ackFd = Number(process.env.GITHAVE_PAPERCLIP_GUARD_ACK_FD)
delete process.env.GITHAVE_PAPERCLIP_GUARD_CONTROL_FD
delete process.env.GITHAVE_PAPERCLIP_GUARD_ACK_FD
if (controlFd !== 3 || ackFd !== 4) throw new Error('closed inherited FD mapping drifted')

const headerSize = readExact(controlFd, 4).readUInt32BE(0)
if (headerSize < 2 || headerSize > 4096) throw new Error('invalid control header size')
const headerBytes = readExact(controlFd, headerSize)
const header = JSON.parse(headerBytes.toString('utf8'))
if (header.schemaVersion !== 1 || header.secretBytes !== 32) throw new Error('invalid header')
const secret = readExact(controlFd, header.secretBytes)
if (readExact(controlFd, 1)[0] !== 0) throw new Error('missing frame terminator')

const proof = crypto.createHmac('sha256', secret).update(headerBytes).digest('hex')
secret.fill(0)
if (secret.some((byte) => byte !== 0)) throw new Error('sidecar secret was not zeroed')

const forbidden = Object.keys(process.env).filter((key) =>
  /(?:SECRET|TOKEN|NONCE|HOST_GRANT|INSTALL|UNLISTED_CANARY)/i.test(key)
)
if (forbidden.length > 0) throw new Error('sensitive environment reached sidecar')
const ack = {
  schemaVersion: 1,
  status: 'consumed',
  bindingDigest: crypto.createHash('sha256').update(headerBytes).digest('hex'),
  proof
}
fs.writeSync(ackFd, Buffer.from(JSON.stringify(ack) + '\n'))
fs.closeSync(controlFd)
fs.closeSync(ackFd)
`
}

test('uses one closed environment allocator for every descendant profile', () => {
  const inherited = {
    HOME: '/safe/home',
    LANG: 'C.UTF-8',
    PATH: '/safe/bin',
    TMPDIR: '/safe/tmp',
    GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: '77',
    GITHAVE_PAPERCLIP_GUARD_SECRET: 'guard-canary',
    GITHAVE_PAPERCLIP_HOST_GRANT: 'grant-canary',
    GITHAVE_PAPERCLIP_INSTALL_TOKEN: 'install-canary',
    PAPERCLIP_GUARD_SECRET: 'alias-canary',
    UNLISTED_CANARY: 'unknown-canary'
  }
  for (const profile of [
    'sidecar',
    'supervisor',
    'postgres',
    'agent',
    'board-chat',
    'core-server-plugin',
    'terminal'
  ]) {
    assert.deepEqual(buildScrubbedChildEnv(profile, {}, inherited), {
      HOME: '/safe/home',
      LANG: 'C.UTF-8',
      PATH: '/safe/bin',
      TMPDIR: '/safe/tmp'
    })
  }
  assert.throws(
    () => buildScrubbedChildEnv('unknown', {}, inherited),
    (error) => error?.code === 'EMBEDDED_SECRET_ENV_PROFILE_INVALID'
  )
  assert.throws(
    () => buildScrubbedChildEnv('sidecar', { GITHAVE_PAPERCLIP_GUARD_SECRET: 'override' }, {}),
    (error) => error?.code === 'EMBEDDED_SECRET_ENV_OVERRIDE_INVALID'
  )
})

test('sends a 256-bit secret once through inherited pipes and returns only redacted evidence', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-secret-channel-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const fixture = writeFixture(root, sidecarFixtureSource())
  const deterministicSecret = Buffer.alloc(32, 0x5a)
  const secretHex = deterministicSecret.toString('hex')
  const channel = createEmbeddedSecretChannel(binding, {
    randomBytes(size) {
      assert.equal(size, 32)
      return deterministicSecret
    }
  })

  assert.deepEqual(Object.keys(channel), ['schemaVersion', 'bindingDigest', 'status'])
  assert.doesNotMatch(JSON.stringify(channel), new RegExp(secretHex, 'i'))
  const receipt = await launchEmbeddedSidecar(channel, {
    command: process.execPath,
    args: [fixture],
    cwd: root,
    inheritedEnv: {
      HOME: '/safe/home',
      LANG: 'C.UTF-8',
      PATH: process.env.PATH,
      GITHAVE_PAPERCLIP_GUARD_SECRET: secretHex,
      GITHAVE_PAPERCLIP_HOST_GRANT: 'grant-canary',
      GITHAVE_PAPERCLIP_INSTALL_TOKEN: 'install-canary',
      UNLISTED_CANARY: 'unknown-canary'
    },
    timeoutMs: 5_000
  })

  assert.equal(receipt.status, 'acknowledged')
  assert.equal(receipt.bindingDigest, channel.bindingDigest)
  assert.match(receipt.secretDigest, /^[a-f0-9]{64}$/)
  assert.equal(channel.status, 'consumed')
  assert.ok(
    deterministicSecret.every((byte) => byte === 0),
    'Main secret buffer must be zeroed'
  )
  const serialized = JSON.stringify(receipt)
  assert.doesNotMatch(serialized, new RegExp(secretHex, 'i'))
  assert.doesNotMatch(serialized, /safe\/home|githave-secret-channel|userData/i)

  await assert.rejects(
    launchEmbeddedSidecar(channel, {
      command: process.execPath,
      args: [fixture],
      cwd: root,
      inheritedEnv: {},
      timeoutMs: 5_000
    }),
    (error) => error?.code === 'EMBEDDED_SECRET_CHANNEL_CONSUMED'
  )
})

test('does not expose inherited secret descriptors to a non-target child', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-secret-nontarget-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const probe = writeFixture(
    root,
    'if (process.env.GITHAVE_PAPERCLIP_GUARD_CONTROL_FD || process.env.GITHAVE_PAPERCLIP_GUARD_ACK_FD || process.env.GITHAVE_PAPERCLIP_GUARD_SECRET) process.exit(7)\n',
    'non-target-probe.mjs'
  )
  const channel = createEmbeddedSecretChannel(binding)
  const result = await launchEmbeddedSidecar(channel, {
    command: process.execPath,
    args: [writeFixture(root, sidecarFixtureSource())],
    cwd: root,
    inheritedEnv: {},
    timeoutMs: 5_000,
    afterSpawn({ spawnNonTarget }) {
      const child = spawnNonTarget(process.execPath, [probe])
      return new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`probe ${code}`))))
      })
    }
  })
  assert.equal(result.status, 'acknowledged')
})

test('binds nonce, manifest and stable userData identity and closes pipes on crash or timeout', async (t) => {
  for (const invalid of [
    { ...binding, launchNonce: 'short' },
    { ...binding, runtimeManifestDigest: digest('g') },
    { ...binding, userDataIdentity: { path: '/private/user-data' } },
    { ...binding, extra: true }
  ]) {
    assert.throws(
      () => createEmbeddedSecretChannel(invalid),
      (error) => error?.code === 'EMBEDDED_SECRET_BINDING_INVALID'
    )
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-secret-crash-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  const crash = writeFixture(root, 'process.exit(23)\n')
  const channel = createEmbeddedSecretChannel(binding)
  await assert.rejects(
    launchEmbeddedSidecar(channel, {
      command: process.execPath,
      args: [crash],
      cwd: root,
      inheritedEnv: {},
      timeoutMs: 5_000
    }),
    (error) =>
      error?.code === 'EMBEDDED_SECRET_ACK_FAILED' &&
      !JSON.stringify(error).includes(root) &&
      !JSON.stringify(error).includes(binding.launchNonce)
  )
  assert.equal(channel.status, 'failed')
})
