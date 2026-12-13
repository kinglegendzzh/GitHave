import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  buildRuntimeInputDownloadPlan,
  cachePathForDigest,
  fetchRuntimeInputs
} from '../../../scripts/paperclip/fetch-runtime-inputs.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const runtimeLockPath = path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json')
const target = Object.freeze({ platform: 'darwin', arch: 'x64' })

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha512Integrity(bytes) {
  return `sha512-${crypto.createHash('sha512').update(bytes).digest('base64')}`
}

function publisherParts(publisher) {
  const match = /^(.+) <([^>]+)>$/.exec(publisher)
  assert.ok(match)
  return { name: match[1], email: match[2] }
}

function bindRegistryFixture(record, artifactBytes) {
  const packageName = record.packageName ?? 'pnpm'
  const version = record.packageVersion ?? record.version
  const integrity = sha512Integrity(artifactBytes)
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1'
  })
  const publicKeyPem = publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString()
    .trimEnd()
  const publicKeyDer = publicKey.export({ type: 'spki', format: 'der' })
  const keyId = `SHA256:${sha256(publicKeyDer)
    .match(/.{2}/g)
    .map((byte) => String.fromCharCode(Number.parseInt(byte, 16)))
    .join('')}`
  const normalizedKeyId = `SHA256:${crypto
    .createHash('sha256')
    .update(publicKeyDer)
    .digest('base64')
    .replace(/=+$/, '')}`
  assert.notEqual(keyId, normalizedKeyId, 'fixture guards against a hex/base64 key-id mixup')
  const signedMessage = `${packageName}@${version}:${integrity}`
  const signature = crypto.sign('sha256', Buffer.from(signedMessage), privateKey).toString('base64')
  const metadata = Buffer.from(
    JSON.stringify({
      name: packageName,
      version,
      dist: {
        tarball: record.url,
        integrity,
        signatures: [{ keyid: normalizedKeyId, sig: signature }]
      },
      maintainers: [publisherParts(record.publisher)]
    })
  )

  record.sha256 = sha256(artifactBytes)
  if ('integrity' in record) record.integrity = integrity
  record.registrySignature.metadataSha256 = sha256(metadata)
  record.registrySignature.signature = signature
  record.registrySignature.keyId = normalizedKeyId
  record.registrySignature.publicKey = publicKeyPem
  record.registrySignature.publicKeySha256 = sha256(publicKeyPem)
  return metadata
}

function makeFixture() {
  const lock = JSON.parse(fs.readFileSync(runtimeLockPath, 'utf8'))
  const input = lock.platforms[0]
  const resources = new Map()

  const nodeArtifact = Buffer.from('fixture node archive bytes')
  const nodeChecksums = Buffer.from(`${sha256(nodeArtifact)}  ${input.node.artifact}\n`)
  const nodeSignature = Buffer.from('fixture detached OpenPGP signature bytes')
  const nodeKey = Buffer.from('fixture pinned OpenPGP public key bytes')
  input.node.sha256 = sha256(nodeArtifact)
  input.node.signature.checksumsSha256 = sha256(nodeChecksums)
  input.node.signature.sha256 = sha256(nodeSignature)
  input.node.signature.keyring.sha256 = sha256(nodeKey)

  const pnpmArtifact = Buffer.from('fixture pnpm archive bytes')
  const pnpmMetadata = bindRegistryFixture(input.pnpm, pnpmArtifact)
  const postgresArtifact = Buffer.from('fixture postgres archive bytes')
  const postgresMetadata = bindRegistryFixture(input.postgres, postgresArtifact)

  resources.set(input.node.url, nodeArtifact)
  resources.set(input.node.signature.checksumsUrl, nodeChecksums)
  resources.set(input.node.signature.url, nodeSignature)
  resources.set(
    `https://raw.githubusercontent.com/nodejs/release-keys/${input.node.signature.keyring.commit}/${input.node.signature.keyring.path}`,
    nodeKey
  )
  resources.set(input.pnpm.url, pnpmArtifact)
  resources.set(input.pnpm.registrySignature.metadataUrl, pnpmMetadata)
  resources.set(input.postgres.url, postgresArtifact)
  resources.set(input.postgres.registrySignature.metadataUrl, postgresMetadata)

  const openPgpCalls = []
  return {
    lock,
    input,
    resources,
    openPgpCalls,
    verifyOpenPgp: async (request) => {
      openPgpCalls.push(request)
      return {
        valid:
          request.checksums.equals(nodeChecksums) &&
          request.signature.equals(nodeSignature) &&
          request.publicKey.equals(nodeKey),
        fingerprint: input.node.signature.signerFingerprint
      }
    }
  }
}

function fakeTransport(resources, override) {
  const calls = []
  return {
    calls,
    async get(url, options) {
      calls.push({ url, options })
      if (override) return override(url, options)
      assert.ok(resources.has(url), `unexpected network coordinate: ${url}`)
      return { statusCode: 200, headers: {}, body: resources.get(url) }
    }
  }
}

test('builds a closed online plan and deterministic content-addressed cache keys', () => {
  const fixture = makeFixture()
  const cacheRoot = '/cache-root'
  const plan = buildRuntimeInputDownloadPlan(fixture.lock, target, { cacheRoot })

  assert.deepEqual(
    plan.map((entry) => entry.id),
    [
      'node:artifact',
      'node:checksums',
      'node:signature',
      'node:keyring',
      'pnpm:artifact',
      'pnpm:metadata',
      'postgres:artifact',
      'postgres:metadata'
    ]
  )
  assert.equal(plan.length, 8)
  for (const entry of plan) {
    assert.equal(entry.cachePath, cachePathForDigest(cacheRoot, entry.sha256))
    assert.match(entry.cachePath, /\/sha256\/[a-f0-9]{2}\/[a-f0-9]{64}$/)
    assert.equal(new URL(entry.url).protocol, 'https:')
  }
  assert.equal(
    plan.find((entry) => entry.id === 'node:keyring').url,
    `https://raw.githubusercontent.com/nodejs/release-keys/${fixture.input.node.signature.keyring.commit}/${fixture.input.node.signature.keyring.path}`
  )
  assert.equal(
    plan.filter((entry) => entry.id.endsWith(':registry-key')).length,
    0,
    'npm public keys are pinned in the lock and must not trigger a network lookup'
  )
})

test('online fetch verifies bytes and signatures; offline replay performs no network access', async (t) => {
  const fixture = makeFixture()
  const cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-cache-'))
  t.after(() => fs.rmSync(cacheRoot, { recursive: true, force: true }))
  const transport = fakeTransport(fixture.resources)

  const online = await fetchRuntimeInputs({
    lock: fixture.lock,
    target,
    cacheRoot,
    mode: 'online',
    transport,
    verifyOpenPgp: fixture.verifyOpenPgp
  })
  assert.equal(online.status, 'verified')
  assert.equal(online.target, 'darwin-x64')
  assert.equal(online.resources.length, 8)
  assert.equal(transport.calls.length, 8)
  assert.ok(transport.calls.every((call) => call.options.redirect === 'manual'))
  assert.equal(fixture.openPgpCalls.length, 1)

  const offline = await fetchRuntimeInputs({
    lock: fixture.lock,
    target,
    cacheRoot,
    mode: 'offline',
    transport: {
      async get() {
        assert.fail('offline mode must not access the network')
      }
    },
    verifyOpenPgp: fixture.verifyOpenPgp
  })
  assert.equal(offline.status, 'verified')
  assert.equal(fixture.openPgpCalls.length, 2)
})

test('rejects redirects before accepting any redirected response bytes', async (t) => {
  const fixture = makeFixture()
  const cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-redirect-'))
  t.after(() => fs.rmSync(cacheRoot, { recursive: true, force: true }))
  const transport = fakeTransport(fixture.resources, async () => ({
    statusCode: 302,
    headers: { location: 'https://evil.example.test/runtime.bin' },
    body: Buffer.alloc(0)
  }))

  await assert.rejects(
    fetchRuntimeInputs({
      lock: fixture.lock,
      target,
      cacheRoot,
      mode: 'online',
      transport,
      verifyOpenPgp: fixture.verifyOpenPgp
    }),
    (error) =>
      error?.code === 'RUNTIME_INPUT_REDIRECT_FORBIDDEN' &&
      !JSON.stringify(error).includes('evil.example.test')
  )
})

test('rejects cache, metadata, registry signature, pinned key, and OpenPGP tamper', async (t) => {
  const base = makeFixture()
  const cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-runtime-tamper-'))
  t.after(() => fs.rmSync(cacheRoot, { recursive: true, force: true }))
  await fetchRuntimeInputs({
    lock: base.lock,
    target,
    cacheRoot,
    mode: 'online',
    transport: fakeTransport(base.resources),
    verifyOpenPgp: base.verifyOpenPgp
  })
  fs.writeFileSync(cachePathForDigest(cacheRoot, base.input.node.sha256), 'tampered cache')
  await assert.rejects(
    fetchRuntimeInputs({
      lock: base.lock,
      target,
      cacheRoot,
      mode: 'offline',
      transport: fakeTransport(new Map()),
      verifyOpenPgp: base.verifyOpenPgp
    }),
    (error) => error?.code === 'RUNTIME_INPUT_CACHE_TAMPERED'
  )

  for (const tamper of ['metadata', 'registry-signature', 'pinned-key', 'openpgp']) {
    const fixture = makeFixture()
    const isolatedCache = fs.mkdtempSync(path.join(os.tmpdir(), `githave-${tamper}-`))
    t.after(() => fs.rmSync(isolatedCache, { recursive: true, force: true }))
    let verifier = fixture.verifyOpenPgp
    if (tamper === 'metadata') {
      fixture.resources.set(
        fixture.input.postgres.registrySignature.metadataUrl,
        Buffer.from('tampered metadata bytes')
      )
    } else if (tamper === 'registry-signature') {
      const url = fixture.input.pnpm.registrySignature.metadataUrl
      const metadata = JSON.parse(fixture.resources.get(url).toString())
      metadata.dist.signatures[0].sig = Buffer.from('invalid signature').toString('base64')
      const bytes = Buffer.from(JSON.stringify(metadata))
      fixture.input.pnpm.registrySignature.signature = metadata.dist.signatures[0].sig
      fixture.input.pnpm.registrySignature.metadataSha256 = sha256(bytes)
      fixture.resources.set(url, bytes)
    } else if (tamper === 'pinned-key') {
      fixture.input.pnpm.registrySignature.publicKey = fixture.input.postgres.registrySignature.publicKey
      fixture.input.pnpm.registrySignature.publicKeySha256 = sha256(
        fixture.input.pnpm.registrySignature.publicKey
      )
    } else {
      verifier = async () => ({
        valid: false,
        fingerprint: fixture.input.node.signature.signerFingerprint
      })
    }

    await assert.rejects(
      fetchRuntimeInputs({
        lock: fixture.lock,
        target,
        cacheRoot: isolatedCache,
        mode: 'online',
        transport: fakeTransport(fixture.resources),
        verifyOpenPgp: verifier
      }),
      (error) =>
        ['RUNTIME_INPUT_DIGEST_MISMATCH', 'RUNTIME_INPUT_SIGNATURE_INVALID'].includes(
          error?.code
        ),
      tamper
    )
  }
})
