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
const { createAdapterRuntimeResolver } = await import(moduleUrl('AdapterRuntimeResolver'))
const { createPrivateToolStore } = await import(moduleUrl('PrivateToolStore'))
const { createToolMutationLeaseRegistry } = await import(moduleUrl('ToolMutationLeaseRegistry'))
const { consumeVerifiedManagedExecutableAuthorityReceipt } = await import(
  pathToFileURL(path.join(repositoryRoot, 'src/main/paperclip/ManagedAgentEnvironment.js')).href
)

const lock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-agent-cli.lock.json'), 'utf8')
)
const NOW = 1_788_000_000_000
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const digest = (character) => character.repeat(64)

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-adapter-runtime-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const store = createPrivateToolStore({
    binaryRoot: path.join(root, 'binaries'),
    userDataRoot: path.join(root, 'user-data'),
    allowedToolIds: ['opencode']
  })
  const leases = createToolMutationLeaseRegistry({ allowedToolIds: ['opencode'] })
  const content = Buffer.from('#!/bin/sh\nprintf "fixture\\n"\n')
  const staged = store.prepareStaging({ toolId: 'opencode', attemptId: 'attempt-1' })
  const stagedEntrypoint = path.join(staged.stagingPath, 'bin/opencode')
  fs.mkdirSync(path.dirname(stagedEntrypoint), { recursive: true })
  fs.writeFileSync(stagedEntrypoint, content, { mode: 0o700 })
  const promoted = store.promoteVersion({
    toolId: 'opencode',
    platformId: 'darwin-arm64',
    version: '1.18.25',
    attemptId: 'attempt-1',
    installationId: 'install-opencode-1',
    registryDigest: digest('a'),
    manifestDigest: digest('b'),
    entrypoint: 'bin/opencode',
    entrypointDigest: sha256(content),
    updatedAt: '2026-08-29T00:00:00.000Z'
  })
  const resolver = createAdapterRuntimeResolver({
    compatibilityLock: lock,
    privateToolStore: store,
    leaseRegistry: leases,
    externalAuthorityBinding: {
      runtimeManifestDigest: digest('c'),
      sourceLockDigest: digest('d')
    },
    now: () => NOW
  })
  return { root, store, leases, promoted, resolver }
}

function compatibility(executablePath) {
  const policy = lock.clis.opencode.distributionPolicy
  return {
    schemaVersion: 1,
    cliId: 'opencode',
    exactVersion: '1.18.25',
    status: 'verified',
    capabilityStatus: 'verified',
    reason: null,
    executablePath,
    distribution: {
      packageName: policy.packageName,
      publisher: policy.publisher,
      registry: policy.registry,
      provenance: `${policy.provenancePrefix}@1.18.25`,
      artifactDigest: sha256(fs.readFileSync(executablePath))
    },
    version: {
      exitCode: 0,
      signal: null,
      stdout: '1.18.25\n',
      stderr: ''
    },
    health: {
      exitCode: 0,
      signal: null,
      stdout: '',
      stderr: 'Commands:\n  opencode run\nOptions:\n  --version\n'
    }
  }
}

function input(value, overrides = {}) {
  return {
    toolId: 'opencode',
    source: 'managed',
    compatibilityResult: compatibility(value.promoted.entrypointPath),
    authentication: { status: 'authenticated', evidenceDigest: digest('e') },
    ownerId: 'paperclip-run-1',
    generation: 7,
    ...overrides
  }
}

test('binds a managed run lease to the active installation receipt and one-shot authority', (t) => {
  const value = fixture(t)
  const handle = value.resolver.resolve(input(value))

  assert.deepEqual(value.leases.inspect('opencode'), {
    runLeaseCount: 1,
    mutation: null
  })
  assert.equal(JSON.stringify(handle).includes(value.promoted.entrypointPath), false)
  assert.deepEqual(handle.expectedBinding, {
    runtimeManifestDigest: digest('c'),
    sourceLockDigest: digest('d'),
    generation: 7,
    toolReceiptDigest: value.store.inspectActive('opencode').receiptDigest,
    installationId: 'install-opencode-1'
  })

  const authority = consumeVerifiedManagedExecutableAuthorityReceipt(
    handle.authorityReceipt,
    handle.expectedBinding,
    { now: () => NOW + 1_000 }
  )
  assert.equal(authority.canonicalPath, value.promoted.entrypointPath)
  assert.equal(authority.toolReceiptDigest, handle.expectedBinding.toolReceiptDigest)
  assert.equal(authority.installationId, 'install-opencode-1')
  assert.throws(
    () =>
      consumeVerifiedManagedExecutableAuthorityReceipt(
        handle.authorityReceipt,
        handle.expectedBinding,
        { now: () => NOW + 2_000 }
      ),
    (error) => error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_REPLAY'
  )
  assert.equal(handle.release(), true)
  assert.equal(handle.release(), false)
  assert.equal(value.leases.inspect('opencode').runLeaseCount, 0)
})

test('rejects renderer command injection, unverified auth, failed health and receipt drift', (t) => {
  const value = fixture(t)
  assert.throws(
    () => value.resolver.resolve({ ...input(value), command: '/tmp/untrusted' }),
    (error) => error?.code === 'ADAPTER_RUNTIME_INVALID'
  )
  assert.throws(
    () =>
      value.resolver.resolve(
        input(value, {
          authentication: { status: 'unknown', evidenceDigest: digest('e') }
        })
      ),
    (error) => error?.code === 'ADAPTER_RUNTIME_AUTH_REQUIRED'
  )
  const unhealthy = compatibility(value.promoted.entrypointPath)
  unhealthy.capabilityStatus = 'unknown'
  assert.throws(
    () => value.resolver.resolve(input(value, { compatibilityResult: unhealthy })),
    (error) => error?.code === 'ADAPTER_RUNTIME_HEALTH_REQUIRED'
  )

  fs.appendFileSync(value.promoted.entrypointPath, '# drift\n')
  assert.throws(
    () => value.resolver.resolve(input(value)),
    (error) => error?.code === 'TOOL_STORE_RECEIPT_DRIFT'
  )
  assert.equal(value.leases.inspect('opencode').runLeaseCount, 0)
})

test('adopts an externally verified executable without changing the private active pointer', (t) => {
  const value = fixture(t)
  const externalCandidate = path.join(value.root, 'external-opencode')
  fs.writeFileSync(externalCandidate, '#!/bin/sh\nexit 0\n', { mode: 0o700 })
  const externalPath = fs.realpathSync(externalCandidate)
  const before = value.store.readPointer('opencode', 'active')
  const handle = value.resolver.resolve(
    input(value, {
      source: 'external_adopted',
      compatibilityResult: compatibility(externalPath),
      ownerId: 'external-run-1'
    })
  )
  assert.deepEqual(handle.expectedBinding, {
    runtimeManifestDigest: digest('c'),
    sourceLockDigest: digest('d'),
    generation: 7
  })
  const authority = consumeVerifiedManagedExecutableAuthorityReceipt(
    handle.authorityReceipt,
    handle.expectedBinding,
    { now: () => NOW + 1_000 }
  )
  assert.equal(authority.canonicalPath, externalPath)
  assert.equal(authority.toolReceiptDigest, null)
  assert.deepEqual(value.store.readPointer('opencode', 'active'), before)
  handle.release()
})

test('serializes mutation and run leases without leaking a failed resolution lease', (t) => {
  const value = fixture(t)
  const mutation = value.leases.acquireMutationLease({
    toolId: 'opencode',
    action: 'update',
    ownerId: 'updater-1'
  })
  assert.throws(
    () => value.resolver.resolve(input(value)),
    (error) => error?.code === 'TOOLCHAIN_IN_USE'
  )
  mutation.release()

  const bad = compatibility(value.promoted.entrypointPath)
  bad.distribution.artifactDigest = digest('f')
  assert.throws(
    () => value.resolver.resolve(input(value, { compatibilityResult: bad })),
    (error) =>
      error?.code === 'MANAGED_EXECUTABLE_AUTHORITY_DRIFT' ||
      error?.code === 'ADAPTER_RUNTIME_RECEIPT_DRIFT'
  )
  assert.equal(value.leases.inspect('opencode').runLeaseCount, 0)
})
