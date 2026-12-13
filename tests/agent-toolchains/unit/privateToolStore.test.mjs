import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/agentToolchains/PrivateToolStore.js')
const { createPrivateToolStore } = await import(pathToFileURL(implementationPath).href)
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-tool-store-'))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return {
    root,
    binaryRoot: path.join(root, 'binaries'),
    userDataRoot: path.join(root, 'user-data'),
    store: createPrivateToolStore({
      binaryRoot: path.join(root, 'binaries'),
      userDataRoot: path.join(root, 'user-data'),
      allowedToolIds: ['codex', 'claude']
    })
  }
}

function stage(store, version, attemptId, content) {
  const staged = store.prepareStaging({ toolId: 'codex', attemptId })
  const entrypoint = path.join(staged.stagingPath, 'bin/codex')
  fs.mkdirSync(path.dirname(entrypoint), { recursive: true })
  fs.writeFileSync(entrypoint, content, { mode: 0o700 })
  return store.promoteVersion({
    toolId: 'codex',
    platformId: 'darwin-arm64',
    version,
    attemptId,
    installationId: `install-${attemptId}`,
    registryDigest: 'a'.repeat(64),
    manifestDigest: 'b'.repeat(64),
    entrypoint: 'bin/codex',
    entrypointDigest: sha256(content),
    updatedAt: '2026-08-29T00:00:00.000Z'
  })
}

test('promotes verified versions with a regular-file active pointer and one predecessor', (t) => {
  const value = fixture(t)
  const first = stage(value.store, '1.0.0', 'attempt-1', Buffer.from('version one\n'))
  assert.equal(first.version, '1.0.0')
  assert.equal(fs.lstatSync(value.store.pointerPath('codex', 'active')).isSymbolicLink(), false)
  assert.equal(value.store.readPointer('codex', 'predecessor'), null)

  const second = stage(value.store, '2.0.0', 'attempt-2', Buffer.from('version two\n'))
  assert.equal(second.version, '2.0.0')
  assert.equal(value.store.readPointer('codex', 'predecessor').version, '1.0.0')
  assert.equal(fs.existsSync(`${value.store.pointerPath('codex', 'active')}.tmp`), false)
  assert.equal(
    value.store.inspectActive('codex').receipt.entrypointDigest,
    sha256(Buffer.from('version two\n'))
  )
})

test('detects entrypoint replacement and receipt drift after promotion', (t) => {
  const value = fixture(t)
  const active = stage(value.store, '1.0.0', 'attempt-1', Buffer.from('trusted\n'))
  fs.writeFileSync(active.entrypointPath, 'tampered\n', { mode: 0o700 })
  assert.throws(
    () => value.store.inspectActive('codex'),
    (error) => error?.code === 'TOOL_STORE_RECEIPT_DRIFT'
  )
})

test('ordinary runtime removal preserves user data while purge requires exact confirmation', (t) => {
  const value = fixture(t)
  stage(value.store, '1.0.0', 'attempt-1', Buffer.from('trusted\n'))
  const userDataPath = value.store.userDataPath('codex')
  fs.mkdirSync(userDataPath, { recursive: true })
  fs.writeFileSync(path.join(userDataPath, 'session.json'), '{"secret":"preserved"}\n')
  value.store.removeManagedRuntime({ toolId: 'codex', version: '1.0.0' })
  assert.equal(fs.existsSync(path.join(userDataPath, 'session.json')), true)
  assert.throws(
    () => value.store.purgeUserData({ toolId: 'codex', confirmation: 'yes' }),
    (error) => error?.code === 'TOOL_STORE_PURGE_CONFIRMATION_REQUIRED'
  )
  value.store.purgeUserData({ toolId: 'codex', confirmation: 'PURGE:codex' })
  assert.equal(fs.existsSync(userDataPath), false)
})

test('rejects unknown tools, path traversal, symlinked roots and symlinked staged entrypoints', (t) => {
  const value = fixture(t)
  assert.throws(
    () => value.store.prepareStaging({ toolId: 'unknown', attemptId: 'attempt-1' }),
    (error) => error?.code === 'TOOL_STORE_INVALID'
  )
  assert.throws(
    () => value.store.prepareStaging({ toolId: 'codex', attemptId: '../escape' }),
    (error) => error?.code === 'TOOL_STORE_INVALID'
  )
  const staged = value.store.prepareStaging({ toolId: 'codex', attemptId: 'attempt-link' })
  fs.mkdirSync(path.join(staged.stagingPath, 'bin'), { recursive: true })
  fs.symlinkSync('/bin/sh', path.join(staged.stagingPath, 'bin/codex'))
  assert.throws(
    () =>
      value.store.promoteVersion({
        toolId: 'codex',
        platformId: 'darwin-arm64',
        version: '1.0.0',
        attemptId: 'attempt-link',
        installationId: 'install-link',
        registryDigest: 'a'.repeat(64),
        manifestDigest: 'b'.repeat(64),
        entrypoint: 'bin/codex',
        entrypointDigest: 'c'.repeat(64),
        updatedAt: '2026-08-29T00:00:00.000Z'
      }),
    (error) => error?.code === 'TOOL_STORE_INVALID'
  )

  const linkRoot = path.join(value.root, 'linked-binaries')
  fs.symlinkSync(value.binaryRoot, linkRoot)
  assert.throws(
    () =>
      createPrivateToolStore({
        binaryRoot: linkRoot,
        userDataRoot: path.join(value.root, 'other-user-data'),
        allowedToolIds: ['codex']
      }),
    (error) => error?.code === 'TOOL_STORE_INVALID'
  )
})
