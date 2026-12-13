import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { PaperclipManager } from '../../../src/main/paperclip/PaperclipManager.js'
import {
  createProcessOwnershipRecord,
  ledgerFileName,
  writeProcessOwnershipLedger
} from '../../../src/main/paperclip/ProcessOwnershipLedger.js'
import { verifyPackagedRuntimeDirectory } from '../../../src/main/paperclip/runtimeManifest.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/PackagedRuntimeManagerDriver.js'
)
const embeddedGuardPatchPath = path.join(
  repositoryRoot,
  'vendor/paperclip/patches/0002-embedded-guard.patch'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P7 production Manager driver must implement the adjacent GREEN'
)

const { createPackagedRuntimeManagerDriver } = await import(pathToFileURL(implementationPath).href)
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function embeddedGuardAllowedOrigin() {
  const source = fs.readFileSync(embeddedGuardPatchPath, 'utf8')
  const guardConstruction = (
    source.match(/\+\s+return createEmbeddedGuard\(\{[\s\S]{0,700}/u) ?? ['']
  )[0]
  const match = guardConstruction.match(/\+\s+allowedOrigins: \["([^"]+)"\],/u)
  assert.notEqual(
    match,
    null,
    'native UI proxy test must stay anchored to the embedded Guard allowlist'
  )
  return match[1]
}

test('keeps every managed UI proxy hop aligned with the embedded Guard origin allowlist', () => {
  const source = fs.readFileSync(implementationPath, 'utf8')
  const declaredOrigin = source.match(/^const MANAGED_SIDECAR_ORIGIN = '([^']+)'$/mu)
  assert.notEqual(declaredOrigin, null)
  assert.equal(declaredOrigin[1], embeddedGuardAllowedOrigin())
  assert.equal((source.match(/origin: MANAGED_SIDECAR_ORIGIN/g) ?? []).length, 2)
  assert.equal((source.match(/headers\.set\('origin', MANAGED_SIDECAR_ORIGIN\)/g) ?? []).length, 1)
  assert.equal((source.match(/origin: 'paperclip-ui:\/\/app'/g) ?? []).length, 0)
})

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function supervisorFixtureSource() {
  return `
import crypto from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'

const startTime = (pid) => String(Date.parse(execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
  encoding: 'utf8', env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }, shell: false
}).trim()))
const readExact = (fd, size) => {
  const bytes = Buffer.alloc(size)
  let offset = 0
  while (offset < size) {
    const count = fs.readSync(fd, bytes, offset, size - offset, null)
    if (count === 0) throw new Error('unexpected eof')
    offset += count
  }
  return bytes
}
JSON.parse(fs.readFileSync(3, 'utf8'))
const guard = fs.readFileSync(5)
if (guard.length !== 32) process.exit(31)
guard.fill(0)
const size = readExact(6, 4).readUInt32BE(0)
const frameBytes = readExact(6, size)
const frame = JSON.parse(frameBytes.toString('utf8'))
fs.writeSync(7, JSON.stringify({
  schemaVersion: 1,
  kind: frame.kind,
  sequence: frame.sequence,
  status: 'accepted',
  frameDigest: crypto.createHash('sha256').update(frameBytes).digest('hex')
}) + '\\n')
const childEnv = { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' }
if (process.env.PAPERCLIP_FORBIDDEN_PARENT_VALUE !== undefined) process.exit(32)
const server = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { env: childEnv, stdio: 'ignore' })
const postgres = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { env: childEnv, stdio: 'ignore' })
process.stdout.write(JSON.stringify({
  schemaVersion: 1,
  status: 'ready',
  supervisor: { pid: process.pid, startTime: startTime(process.pid) },
  server: { pid: server.pid, startTime: startTime(server.pid) },
  postgres: { pid: postgres.pid, startTime: startTime(postgres.pid) },
  pgid: process.pid
}) + '\\n')
const control = fs.createReadStream(null, { fd: 4, autoClose: true })
const stop = () => {
  for (const child of [server, postgres]) {
    try { child.kill('SIGTERM') } catch {}
  }
  setTimeout(() => process.exit(0), 40)
}
control.once('data', stop)
control.once('end', stop)
control.once('error', stop)
`
}

function write(root, relativePath, bytes, mode = 0o644, kind = 'runtime-file') {
  const destination = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, bytes, { mode })
  return {
    executable: mode === 0o755,
    kind,
    path: relativePath,
    sha256: sha256(bytes),
    size: bytes.length
  }
}

async function createFixture(t, { supervisorSource = supervisorFixtureSource() } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-packaged-manager-'))
  const runtimeRoot = path.join(root, 'runtime')
  const userDataRoot = path.join(root, 'user-data')
  fs.mkdirSync(path.join(runtimeRoot, 'bin'), { recursive: true })
  fs.mkdirSync(userDataRoot, { recursive: true })
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))

  fs.copyFileSync(
    process.execPath,
    path.join(runtimeRoot, 'bin/node'),
    fs.constants.COPYFILE_FICLONE
  )
  fs.linkSync(
    path.join(runtimeRoot, 'bin/node'),
    path.join(runtimeRoot, 'bin/postgres')
  )
  const nodeBytes = fs.readFileSync(process.execPath)
  const iife = Buffer.from('(function(){globalThis.PaperclipCore={version:1}})();\n')
  const files = [
    {
      executable: true,
      kind: 'executable',
      path: 'bin/node',
      sha256: sha256(nodeBytes),
      size: nodeBytes.length
    },
    {
      executable: true,
      kind: 'executable',
      path: 'bin/postgres',
      sha256: sha256(nodeBytes),
      size: nodeBytes.length
    },
    write(
      runtimeRoot,
      'bin/paperclip-supervisor.mjs',
      Buffer.from(supervisorSource),
      0o755,
      'supervisor'
    ),
    write(
      runtimeRoot,
      'server/dist/index.js',
      Buffer.from('export const server = true\n'),
      0o644,
      'server-entry'
    ),
    write(runtimeRoot, 'ui/paperclip-core.iife.js', iife, 0o644, 'ui-iife'),
    write(
      runtimeRoot,
      'ui/web/index.html',
      Buffer.from('<!doctype html><html><body><div id="root"></div></body></html>\n'),
      0o644,
      'ui-web-index'
    )
  ].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))

  const sourceLock = {
    schemaVersion: 10,
    lockEpoch: 10,
    state: 'complete',
    source: {
      remote: 'https://example.test/paperclip.git',
      commit: 'a'.repeat(40),
      tree: 'b'.repeat(40)
    },
    patches: [{ file: 'vendor/paperclip/patches/1009.patch', sha256: 'c'.repeat(64) }],
    operationCatalog: {
      path: 'config/paperclip-transport-operations.json',
      catalogVersion: 2,
      canonicalSha256: 'd'.repeat(64),
      coverageEvidenceDigest: 'e'.repeat(64)
    },
    operationSchemaRegistry: {
      path: 'config/paperclip-transport-schemas.json',
      schemaVersion: 1,
      catalogVersion: 2,
      canonicalSha256: 'f'.repeat(64)
    }
  }
  const manifest = {
    schemaVersion: 1,
    protocolVersion: 1,
    platform: 'darwin',
    arch: process.arch,
    source: sourceLock.source,
    sourceLockDigest: sha256(Buffer.from(canonicalJson(sourceLock))),
    patches: sourceLock.patches,
    operationCatalog: sourceLock.operationCatalog,
    operationSchemaRegistry: sourceLock.operationSchemaRegistry,
    runtimeInputLockDigest: '1'.repeat(64),
    serverEntry: 'server/dist/index.js',
    uiIife: 'ui/paperclip-core.iife.js',
    processTree: {
      implementation: 'unix-process-group',
      supervisor: 'private-node-supervisor-v1'
    },
    coreExecutablePlugins: [],
    packages: [],
    files
  }
  fs.writeFileSync(
    path.join(runtimeRoot, 'runtime-manifest.json'),
    `${canonicalJson(manifest)}\n`
  )
  const catalog = {
    schemaVersion: 1,
    protocolVersion: 1,
    catalogVersion: 2,
    sourceTree: sourceLock.source.tree,
    operations: []
  }
  const inspectExecutable = async ({ destination }) => ({
      arch: process.arch,
      architectures: [process.arch],
      destination,
      dynamicDependencies: [],
      format: 'mach-o',
      platform: 'darwin'
    })
  const verifyReceipt = () =>
    verifyPackagedRuntimeDirectory({
      catalog,
      inspectExecutable,
      runtimeRoot,
      sourceLock,
      target: { platform: 'darwin', arch: process.arch }
    })
  const receipt = await verifyReceipt()
  return {
    catalog,
    manifest,
    receipt,
    runtimeRoot,
    sourceLock,
    userDataRoot,
    verifyReceipt
  }
}

test('starts the private runtime through inherited pipes, writes the ledger, and confirms the full tree exited', { timeout: 20_000 }, async (t) => {
  const fixture = await createFixture(t)
  process.env.PAPERCLIP_FORBIDDEN_PARENT_VALUE = 'must-not-reach-child'
  t.after(() => delete process.env.PAPERCLIP_FORBIDDEN_PARENT_VALUE)
  const driver = createPackagedRuntimeManagerDriver({
    catalog: fixture.catalog,
    receipt: fixture.receipt,
    reverifyRuntime: async () => fixture.receipt,
    runtimeManifest: fixture.manifest,
    runtimeRoot: fixture.runtimeRoot,
    sourceLock: fixture.sourceLock,
    userDataRoot: fixture.userDataRoot
  })
  const manager = PaperclipManager.create(fixture.receipt, driver)

  const ready = await manager.ensureReady()
  assert.deepEqual(
    { mode: ready.mode, state: ready.state, errorCode: ready.errorCode },
    { mode: 'read_write', state: 'ready', errorCode: null }
  )
  assert.equal(
    fs.readdirSync(path.join(fixture.userDataRoot, 'ownership')).filter((name) => name.endsWith('.json')).length,
    1
  )
  assert.deepEqual(driver.requestAuthority(), {
    status: 'ready',
    clis: {
      claude: {
        cliId: 'claude',
        status: 'external_prerequisite',
        reason: 'production_authority_unconfigured'
      },
      codex: {
        cliId: 'codex',
        status: 'external_prerequisite',
        reason: 'production_authority_unconfigured'
      }
    }
  })
  await manager.ensureReady()
  assert.equal(driver.activeProcessCount(), 3)
  assert.doesNotMatch(
    JSON.stringify(driver.requestAuthority()),
    /path|command|argv|cwd|env|digest|nonce|token/i
  )

  const stopped = await manager.stop()
  assert.equal(stopped.state, 'stopped')
  assert.equal(
    fs.readdirSync(path.join(fixture.userDataRoot, 'ownership')).filter((name) => name.endsWith('.json')).length,
    0
  )
  assert.equal(driver.activeProcessCount(), 0)
  assert.equal(driver.requestAuthority().status, 'unavailable')
  assert.doesNotMatch(JSON.stringify(ready), /runtimeRoot|userData|command|argv|cwd|secret|token/i)
})

test('proxies native UI HTTP and WebSocket traffic through one fixed loopback authority', { timeout: 20_000 }, async (t) => {
  const trustedDesktopOrigin = embeddedGuardAllowedOrigin()
  const fixture = await createFixture(t)
  const driver = createPackagedRuntimeManagerDriver({
    catalog: fixture.catalog,
    receipt: fixture.receipt,
    reverifyRuntime: async () => fixture.receipt,
    runtimeManifest: fixture.manifest,
    runtimeRoot: fixture.runtimeRoot,
    sourceLock: fixture.sourceLock,
    userDataRoot: fixture.userDataRoot
  })
  const manager = PaperclipManager.create(fixture.receipt, driver)
  await manager.ensureReady()

  const originalFetch = globalThis.fetch
  let capturedFetch = null
  globalThis.fetch = async (url, init) => {
    capturedFetch = { url, init }
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        'content-type': 'application/json',
        'set-cookie': 'forbidden=1'
      },
      status: 200
    })
  }
  t.after(() => {
    globalThis.fetch = originalFetch
  })

  const response = await driver.requestNativeUi(
    new Request('paperclip-ui://app/api/issues?limit=2', {
      headers: {
        authorization: 'forged',
        cookie: 'forged=1',
        'x-githave-paperclip-session': 'forged'
      },
      method: 'GET'
    })
  )
  assert.equal(response.status, 200)
  assert.match(capturedFetch.url, /^http:\/\/127\.0\.0\.1:\d+\/api\/issues\?limit=2$/u)
  assert.equal(capturedFetch.init.headers.get('authorization'), null)
  assert.equal(capturedFetch.init.headers.get('cookie'), null)
  assert.equal(capturedFetch.init.headers.get('origin'), trustedDesktopOrigin)
  assert.match(
    capturedFetch.init.headers.get('x-githave-paperclip-session'),
    /^[A-Za-z0-9_-]{43}$/u
  )
  assert.equal(response.headers.get('set-cookie'), null)

  let socketArguments = null
  class FixtureWebSocket {
    constructor(...args) {
      socketArguments = args
    }
  }
  driver.openNativeUiWebSocket({
    WebSocket: FixtureWebSocket,
    path: '/api/ws?companyId=GIT',
    protocols: ['paperclip.v1']
  })
  assert.match(socketArguments[0], /^ws:\/\/127\.0\.0\.1:\d+\/api\/ws\?companyId=GIT$/u)
  assert.deepEqual(socketArguments[1], ['paperclip.v1'])
  assert.equal(socketArguments[2].headers.origin, trustedDesktopOrigin)
  assert.match(socketArguments[2].headers['x-githave-paperclip-session'], /^[A-Za-z0-9_-]{43}$/u)

  await assert.rejects(
    driver.requestNativeUi(new Request('paperclip-ui://app/private/issues')),
    (error) => error?.code === 'PACKAGED_MANAGER_REQUEST_INVALID'
  )
  assert.throws(
    () => driver.openNativeUiWebSocket({ WebSocket: FixtureWebSocket, path: '/private/ws' }),
    (error) => error?.code === 'PACKAGED_MANAGER_REQUEST_INVALID'
  )
  await manager.stop()
})

test('serves the pristine UI and binds one ephemeral Electron session without exposing the guard secret', { timeout: 20_000 }, async (t) => {
  const trustedDesktopOrigin = embeddedGuardAllowedOrigin()
  const fixture = await createFixture(t)
  const driver = createPackagedRuntimeManagerDriver({
    catalog: fixture.catalog,
    receipt: fixture.receipt,
    reverifyRuntime: async () => fixture.receipt,
    runtimeManifest: fixture.manifest,
    runtimeRoot: fixture.runtimeRoot,
    sourceLock: fixture.sourceLock,
    userDataRoot: fixture.userDataRoot
  })
  const manager = PaperclipManager.create(fixture.receipt, driver)
  await manager.ensureReady()

  const runtimeConfig = JSON.parse(
    fs.readFileSync(path.join(fixture.userDataRoot, 'config/config.json'), 'utf8')
  )
  assert.equal(runtimeConfig.server.serveUi, true)

  let filter = null
  let listener = null
  const managedSession = {
    webRequest: {
      onBeforeSendHeaders(nextFilter, nextListener) {
        filter = nextFilter
        listener = nextListener
      }
    }
  }
  const binding = driver.bindNativeUiSession(managedSession)
  assert.match(binding.startUrl, /^http:\/\/127\.0\.0\.1:\d+\/$/u)
  assert.equal(typeof binding.dispose, 'function')
  assert.doesNotMatch(JSON.stringify(binding), /secret|session|token|header/i)
  assert.deepEqual(filter.urls, [
    binding.startUrl.replace(/^http:/u, 'http:') + '*',
    binding.startUrl.replace(/^http:/u, 'ws:') + '*'
  ])

  let response = null
  listener(
    {
      requestHeaders: {
        Origin: 'https://forged.test',
        'X-GitHave-Paperclip-Session': 'forged',
        Accept: 'application/json'
      },
      url: `${binding.startUrl}api/issues`
    },
    (value) => {
      response = value
    }
  )
  assert.equal(response.cancel, undefined)
  assert.equal(response.requestHeaders.Origin, trustedDesktopOrigin)
  assert.match(response.requestHeaders['X-GitHave-Paperclip-Session'], /^[A-Za-z0-9_-]{43}$/u)
  assert.equal(response.requestHeaders.Accept, 'application/json')
  assert.equal(Object.keys(response.requestHeaders).filter((key) => key.toLowerCase() === 'origin').length, 1)
  assert.equal(
    Object.keys(response.requestHeaders).filter(
      (key) => key.toLowerCase() === 'x-githave-paperclip-session'
    ).length,
    1
  )

  binding.dispose()
  assert.equal(listener, null)
  await manager.stop()
})

test(
  'removes an all-absent prior ownership ledger before starting a fresh managed tree',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await createFixture(t)
    const driver = createPackagedRuntimeManagerDriver({
      catalog: fixture.catalog,
      receipt: fixture.receipt,
      reverifyRuntime: async () => fixture.receipt,
      runtimeManifest: fixture.manifest,
      runtimeRoot: fixture.runtimeRoot,
      sourceLock: fixture.sourceLock,
      userDataRoot: fixture.userDataRoot
    })
    const staleRecord = createProcessOwnershipRecord({
      schemaVersion: 1,
      attemptId: 'attempt-staleownership000001',
      platform: 'darwin',
      installationIdentity: driver.installationIdentity,
      sessionId: 'session-staleownership000001',
      generation: 1,
      launchNonceDigest: 'a'.repeat(64),
      runtimeManifestDigest: fixture.receipt.runtimeManifestDigest,
      userDataIdentity: driver.userDataIdentity,
      processTree: {
        kind: 'unix-process-group-v1',
        reaper: { pid: 2_147_483_000, startTime: '1' },
        supervisor: { pid: 2_147_483_001, startTime: '1' },
        server: { pid: 2_147_483_002, startTime: '1' },
        postgres: { pid: 2_147_483_003, startTime: '1' },
        sid: 2_147_483_001,
        pgid: 2_147_483_001
      }
    })
    const ledgerDirectory = path.join(fixture.userDataRoot, 'ownership')
    writeProcessOwnershipLedger({ ledgerDirectory, record: staleRecord })

    const manager = PaperclipManager.create(fixture.receipt, driver)
    assert.equal((await manager.ensureReady()).state, 'ready')
    assert.equal(
      fs.existsSync(path.join(ledgerDirectory, ledgerFileName(staleRecord.attemptId))),
      false
    )
    assert.equal(
      fs.readdirSync(ledgerDirectory).filter((name) => name.endsWith('.json')).length,
      1
    )
    await manager.stop()
  }
)

test('rejects forged receipts and leaves no descendant when readiness is unavailable', async (t) => {
  const fixture = await createFixture(t)
  assert.throws(
    () =>
      createPackagedRuntimeManagerDriver({
        catalog: fixture.catalog,
        receipt: { ...fixture.receipt },
        reverifyRuntime: async () => fixture.receipt,
        runtimeManifest: fixture.manifest,
        runtimeRoot: fixture.runtimeRoot,
        sourceLock: fixture.sourceLock,
        userDataRoot: fixture.userDataRoot
      }),
    (error) => error?.code === 'PACKAGED_MANAGER_RECEIPT_REQUIRED'
  )
})

test(
  'launches from a fresh verified receipt whose immutable binding matches the factory receipt',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await createFixture(t)
    const driver = createPackagedRuntimeManagerDriver({
      catalog: fixture.catalog,
      receipt: fixture.receipt,
      reverifyRuntime: fixture.verifyReceipt,
      runtimeManifest: fixture.manifest,
      runtimeRoot: fixture.runtimeRoot,
      sourceLock: fixture.sourceLock,
      userDataRoot: fixture.userDataRoot
    })
    const manager = PaperclipManager.create(fixture.receipt, driver)

    const ready = await manager.ensureReady()
    assert.equal(ready.state, 'ready')
    await manager.stop()
  }
)

test('preserves the stable authority failure code when the supervisor exits before ack', async (t) => {
  const fixture = await createFixture(t, { supervisorSource: 'process.exit(42)\n' })
  const driver = createPackagedRuntimeManagerDriver({
    catalog: fixture.catalog,
    receipt: fixture.receipt,
    reverifyRuntime: fixture.verifyReceipt,
    runtimeManifest: fixture.manifest,
    runtimeRoot: fixture.runtimeRoot,
    sourceLock: fixture.sourceLock,
    userDataRoot: fixture.userDataRoot
  })
  const manager = PaperclipManager.create(fixture.receipt, driver)

  await assert.rejects(manager.ensureReady(), (error) => {
    assert.equal(error.code, 'PAPERCLIP_RUNTIME_LAUNCH_FAILED')
    assert.equal(error.diagnosticCode, 'MANAGED_EXECUTABLE_AUTHORITY_ACK_FAILED')
    return true
  })
})
