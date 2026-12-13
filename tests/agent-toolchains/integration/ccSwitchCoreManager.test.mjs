import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import test from 'node:test'

import {
  CcSwitchCoreManagerError,
  createCcSwitchCoreManager
} from '../../../src/main/agentToolchains/CcSwitchCoreManager.js'

const bundleDigest = 'a'.repeat(64)

class FixtureChild extends EventEmitter {
  constructor({ failProviderMutation = false } = {}) {
    super()
    this.stdout = new PassThrough()
    this.stderr = new PassThrough()
    this.requests = []
    this.generation = 1
    this.failProviderMutation = failProviderMutation
    this.spawnOptions = null
    this.stdin = new Writable({
      write: (chunk, _encoding, callback) => {
        try {
          const request = JSON.parse(chunk.toString('utf8').trim())
          this.requests.push(request)
          setImmediate(() => this.respond(request))
          callback()
        } catch (error) {
          callback(error)
        }
      }
    })
    this.stdin.once('finish', () => setImmediate(() => this.emit('exit', 0, null)))
  }

  respond(request) {
    let result = {}
    let status = 'ok'
    let error = null
    if (request.operation === 'system.ping') {
      result = { service: 'githave-cc-switch-core', version: '1.0.0' }
    } else if (request.operation === 'system.snapshot') {
      result = { providers: {}, mcpServers: 0, skills: 0, snapshots: 0 }
    } else if (request.operation === 'database.snapshots.create') {
      result = { id: `snapshot-${this.generation}.sql` }
      this.generation += 1
    } else if (request.operation === 'database.snapshots.restore') {
      result = { changed: true }
      this.generation += 1
    } else if (request.operation === 'providers.add' && this.failProviderMutation) {
      status = 'error'
      result = null
      error = { code: 'CC_SWITCH_CORE_OPERATION_FAILED' }
    } else if (request.expectedGeneration !== this.generation) {
      status = 'error'
      result = null
      error = { code: 'CC_SWITCH_CORE_GENERATION_MISMATCH' }
    } else {
      result = { changed: true }
      this.generation += 1
    }
    this.stdout.write(
      `${JSON.stringify({
        schemaVersion: 1,
        requestId: request.requestId,
        status,
        generation: this.generation,
        result,
        error
      })}\n`
    )
  }

  kill() {
    setImmediate(() => this.emit('exit', null, 'SIGTERM'))
    return true
  }
}

function fixture(t, options = {}) {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-cc-switch-manager-'))
  t.after(() => fs.rmSync(dataRoot, { recursive: true, force: true }))
  let sequence = 0
  let child = null
  const manager = createCcSwitchCoreManager({
    launch: {
      command: process.execPath,
      args: ['fixture-sidecar'],
      bundleDigest
    },
    dataRoot,
    verifyBundle: async () => ({ bundleDigest, executablePath: process.execPath }),
    externalWriterProbe:
      options.externalWriterProbe ?? (async () => ({ status: 'clear', writerId: null })),
    requestIdFactory: () => `request-${++sequence}`,
    platform: options.platform ?? 'darwin',
    hostEnvironment: options.hostEnvironment ?? {},
    spawnImpl(command, args, spawnOptions) {
      assert.equal(command, process.execPath)
      assert.deepEqual(args, ['fixture-sidecar'])
      child = new FixtureChild(options)
      child.spawnOptions = spawnOptions
      return child
    },
    timeoutMs: 1_000
  })
  return {
    manager,
    get child() {
      return child
    }
  }
}

test('starts one verified sidecar with a closed environment and stops it deterministically', async (t) => {
  process.env.CC_SWITCH_FORBIDDEN_PARENT_SECRET = 'must-not-cross'
  t.after(() => delete process.env.CC_SWITCH_FORBIDDEN_PARENT_SECRET)
  const setup = fixture(t)
  const started = await setup.manager.start()
  assert.equal(started.status, 'running')
  assert.equal(started.generation, 1)
  assert.deepEqual(Object.keys(setup.child.spawnOptions.env).sort(), [
    'CC_SWITCH_TEST_HOME',
    'HOME',
    'LANG',
    'LC_ALL',
    'PATH',
    'TEMP',
    'TMP'
  ])
  assert.equal(setup.child.spawnOptions.shell, false)
  assert.equal(setup.child.requests[0].operation, 'system.ping')
  assert.deepEqual(await setup.manager.stop(), { status: 'stopped' })
  assert.equal(setup.manager.snapshot().status, 'stopped')
})

test('uses a Windows-private home and a bounded Windows launch environment', async (t) => {
  const setup = fixture(t, {
    platform: 'win32',
    hostEnvironment: { SystemRoot: 'C:\\Windows' }
  })
  await setup.manager.start()
  const environment = setup.child.spawnOptions.env
  assert.equal(environment.HOME, environment.USERPROFILE)
  assert.equal(environment.APPDATA.startsWith(environment.HOME), true)
  assert.equal(environment.LOCALAPPDATA.startsWith(environment.HOME), true)
  assert.equal(environment.SystemRoot, 'C:\\Windows')
  assert.equal(environment.PATH.includes('C:\\Windows\\System32'), true)
  await setup.manager.stop()
})

test('serializes reads and mutations and snapshots before configuration writes', async (t) => {
  const setup = fixture(t)
  const [read, mutation] = await Promise.all([
    setup.manager.request('system.snapshot'),
    setup.manager.mutate('mcp.toggle', { id: 'server-1', app: 'codex', enabled: true })
  ])
  assert.equal(read.generation, 1)
  assert.equal(mutation.generation, 3)
  assert.equal(mutation.rollbackSnapshotId, 'snapshot-1.sql')
  assert.deepEqual(
    setup.child.requests.map((entry) => entry.operation),
    ['system.ping', 'system.snapshot', 'database.snapshots.create', 'mcp.toggle']
  )
  assert.equal(setup.child.requests[3].expectedGeneration, 2)
  await setup.manager.stop()
})

test('restores the automatic snapshot when an upstream mutation fails', async (t) => {
  const setup = fixture(t, { failProviderMutation: true })
  await assert.rejects(
    setup.manager.mutate('providers.add', { app: 'codex', provider: {}, addToLive: false }),
    (error) => {
      assert.equal(error instanceof CcSwitchCoreManagerError, true)
      assert.equal(error.code, 'CC_SWITCH_CORE_OPERATION_FAILED')
      assert.equal(error.details.restored, true)
      assert.equal(error.details.rollbackSnapshotId, 'snapshot-1.sql')
      return true
    }
  )
  assert.deepEqual(
    setup.child.requests.map((entry) => entry.operation),
    ['system.ping', 'database.snapshots.create', 'providers.add', 'database.snapshots.restore']
  )
  await setup.manager.stop()
})

test('blocks launch and every mutation while an external writer is observed', async (t) => {
  let blocked = true
  const setup = fixture(t, {
    externalWriterProbe: async () => ({
      status: blocked ? 'blocked' : 'clear',
      writerId: blocked ? 'cc-switch-desktop' : null
    })
  })
  await assert.rejects(
    setup.manager.start(),
    (error) => error?.code === 'CC_SWITCH_MANAGER_EXTERNAL_WRITER'
  )
  blocked = false
  await setup.manager.start()
  blocked = true
  await assert.rejects(
    setup.manager.mutate('mcp.delete', { id: 'server-1' }),
    (error) => error?.code === 'CC_SWITCH_MANAGER_EXTERNAL_WRITER'
  )
  assert.equal(setup.child.requests.length, 1)
  await setup.manager.stop()
})

test('rejects renderer-shaped arbitrary operations and oversized payloads before IPC framing', async (t) => {
  const setup = fixture(t)
  await assert.rejects(
    setup.manager.request('shell.exec', { command: 'rm' }),
    (error) => error?.code === 'CC_SWITCH_MANAGER_INPUT_INVALID'
  )
  await assert.rejects(
    setup.manager.request('system.snapshot', { value: 'x'.repeat(600_000) }),
    (error) => error?.code === 'CC_SWITCH_MANAGER_INPUT_INVALID'
  )
  await setup.manager.stop()
})
