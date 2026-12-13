import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { canonicalSourceLockDigest } from '../../../scripts/paperclip/verify-source-lock.mjs'
import { createEmbeddedSecretChannel } from '../../../src/main/paperclip/EmbeddedSecretChannel.js'
import {
  isVerifiedRuntimeReceipt,
  runtimeInputDigestForManifest,
  verifyRuntimeDirectory
} from '../../../src/main/paperclip/runtimeManifest.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(repositoryRoot, 'src/main/paperclip/PaperclipManager.js')
const sourceLock = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, 'vendor/paperclip/source-locks/epoch-30.json'),
    'utf8'
  )
)
const runtimeInputLock = JSON.parse(
  fs.readFileSync(path.join(repositoryRoot, 'config/paperclip-runtime-inputs.lock.json'), 'utf8')
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-11 RED: PaperclipManager.js must implement the adjacent GREEN'
)

const { PaperclipManager } = await import(pathToFileURL(implementationPath).href)

const digest = (character) => character.repeat(64)
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function write(root, relativePath, bytes, mode = 0o644) {
  const absolute = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, bytes, { mode })
}

function createVerifiedRuntimeFixture(t, { windows = false } = {}) {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-manager-runtime-'))
  t.after(() => fs.rmSync(runtimeRoot, { recursive: true, force: true }))
  const inputs = structuredClone(runtimeInputLock)
  const target = windows ? { platform: 'win32', arch: 'x64' } : { platform: 'darwin', arch: 'x64' }
  const runtimeInput = inputs.platforms.find(
    (candidate) => candidate.platform === target.platform && candidate.arch === target.arch
  )
  const packageJsonBytes = Buffer.from(
    '{"name":"fixture-runtime-dependency","version":"1.2.3","license":"MIT"}\n'
  )
  const packageLicenseBytes = Buffer.from('MIT License for fixture runtime dependency\n')
  const payloadEntries = [
    ['bin/node', Buffer.from('fixture private node'), true, 'executable'],
    ['bin/postgres', Buffer.from('fixture postgres'), true, 'executable'],
    [
      'bin/paperclip-supervisor.mjs',
      Buffer.from('export const supervisor = true\n'),
      true,
      'supervisor'
    ],
    ['licenses/Paperclip-MIT.txt', Buffer.from('MIT License\n'), false, 'license'],
    ['migrations/0001.sql', Buffer.from('select 1;\n'), false, 'migration'],
    ['server/index.mjs', Buffer.from('export const server = true\n'), false, 'server-entry'],
    ['server/node_modules/fixture-runtime-dependency/package.json', packageJsonBytes, false, 'runtime-file'],
    [
      'server/node_modules/fixture-runtime-dependency/LICENSE',
      packageLicenseBytes,
      false,
      'runtime-file'
    ],
    ['skills/paperclip/SKILL.md', Buffer.from('# Paperclip\n'), false, 'skill'],
    [
      'ui/paperclip-core.iife.js',
      Buffer.from('(function(){globalThis.PaperclipCore={version:1}})();\n'),
      false,
      'ui-iife'
    ],
    [
      'ui/web/index.html',
      Buffer.from('<!doctype html><html><body><div id="root"></div></body></html>\n'),
      false,
      'ui-web-index'
    ]
  ]
  if (windows) {
    const helperBytes = Buffer.from('fixture signed x64 PE helper bytes')
    const helperSha256 = sha256(helperBytes)
    runtimeInput.processTree.helper = {
      ...runtimeInput.processTree.helper,
      state: 'finalized',
      artifact: {
        url: `https://artifacts.example.test/paperclip-job-helper/${helperSha256}/paperclip-job-helper-${helperSha256}.exe`,
        sha256: helperSha256,
        abi: 'x64-pc-windows-msvc',
        peMachine: 'AMD64',
        publisher: 'Fixture Authenticode Publisher LLC',
        publisherThumbprint: 'A'.repeat(40),
        signatureStatus: 'valid',
        timestamp: '2026-08-12T00:00:00.000Z',
        immutableIdentity: `sha256:${helperSha256}`,
        license: { spdx: 'MIT', noticeSha256: digest('d') },
        candidateVerificationSha256: digest('e')
      }
    }
    payloadEntries.push([
      'bin/paperclip-job-object-helper.exe',
      helperBytes,
      true,
      'windows-job-helper'
    ])
  }
  const payloads = payloadEntries
    .sort((left, right) => compareCodePoints(left[0], right[0]))
    .map(([relativePath, bytes, executable, kind]) => {
      write(runtimeRoot, relativePath, bytes, executable ? 0o755 : 0o644)
      return {
        path: relativePath,
        sha256: sha256(bytes),
        size: bytes.length,
        executable,
        kind
      }
    })
  const packages = [
    {
      name: 'fixture-runtime-dependency',
      version: '1.2.3',
      license: 'MIT',
      packageJsonSha256: sha256(packageJsonBytes),
      licenseFiles: [
        {
          path: 'server/node_modules/fixture-runtime-dependency/LICENSE',
          sha256: sha256(packageLicenseBytes),
          size: packageLicenseBytes.length
        }
      ]
    }
  ]
  const sourceLockDigest = canonicalSourceLockDigest(sourceLock)
  const runtimeInputLockDigest = runtimeInputDigestForManifest(inputs)
  const manifest = {
    schemaVersion: 1,
    protocolVersion: 1,
    platform: target.platform,
    arch: target.arch,
    source: structuredClone(sourceLock.source),
    sourceLockDigest,
    patches: sourceLock.patches.map(({ file, sha256: patchSha256 }) => ({
      file,
      sha256: patchSha256
    })),
    operationCatalog: structuredClone(sourceLock.operationCatalog),
    operationSchemaRegistry: structuredClone(sourceLock.operationSchemaRegistry),
    runtimeInputLockDigest,
    serverEntry: 'server/index.mjs',
    uiIife: 'ui/paperclip-core.iife.js',
    processTree: structuredClone(runtimeInput.processTree),
    coreExecutablePlugins: [],
    packages,
    files: payloads
  }
  const sbom = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    name: `githave-paperclip-runtime-${target.platform}-${target.arch}`,
    sourceLockDigest,
    runtimeInputLockDigest,
    coreExecutablePlugins: [],
    packages,
    files: payloads.map(({ path: filePath, sha256: fileSha256, size }) => ({
      path: filePath,
      sha256: fileSha256,
      size
    }))
  }
  write(runtimeRoot, 'runtime-manifest.json', Buffer.from(`${canonicalJson(manifest)}\n`))
  write(runtimeRoot, 'sbom.spdx.json', Buffer.from(`${canonicalJson(sbom)}\n`))
  write(
    runtimeRoot,
    'THIRD_PARTY_NOTICES.txt',
    Buffer.from(
      `Paperclip Core | MIT | locked source tree\nfixture-runtime-dependency@1.2.3 | MIT | server/node_modules/fixture-runtime-dependency/LICENSE#${sha256(packageLicenseBytes)}\n`
    )
  )

  async function verify() {
    return verifyRuntimeDirectory({
      repositoryRoot,
      runtimeRoot,
      sourceLock,
      runtimeInputLock: inputs,
      target,
      inspectExecutable: async ({ destination }) => ({
        format: windows ? 'pe' : 'mach-o',
        platform: target.platform,
        arch: 'x64',
        architectures: windows ? undefined : ['x64'],
        dynamicDependencies: [],
        peMachine: destination.endsWith('.exe') ? 'AMD64' : undefined
      }),
      verifyWindowsSignature: async () => ({
        status: 'valid',
        publisher: runtimeInput.processTree.helper?.artifact?.publisher,
        publisherThumbprint: runtimeInput.processTree.helper?.artifact?.publisherThumbprint,
        timestamp: runtimeInput.processTree.helper?.artifact?.timestamp
      }),
      now: () => 1_786_492_800_000
    })
  }
  return { target, verify }
}

const unixProcessTree = Object.freeze({
  kind: 'unix-process-group-v1',
  reaper: Object.freeze({ pid: 6101, startTime: '100001' }),
  supervisor: Object.freeze({ pid: 6102, startTime: '100002' }),
  server: Object.freeze({ pid: 6104, startTime: '100004' }),
  postgres: Object.freeze({ pid: 6103, startTime: '100003' }),
  sid: 6102,
  pgid: 6102
})

const windowsProcessTree = Object.freeze({
  kind: 'windows-job-object-v1',
  jobIdentity: digest('f'),
  helper: Object.freeze({ pid: 7101, startTime: '200001' }),
  server: Object.freeze({ pid: 7102, startTime: '200002' }),
  postgres: Object.freeze({ pid: 7103, startTime: '200003' })
})

function createDriver(fixture, overrides = {}) {
  const calls = []
  let attempt = 0
  let session = 0
  const driver = {
    platform: fixture.target.platform,
    installationIdentity: digest('a'),
    userDataIdentity: Object.freeze({ device: '16777231', inode: '9283746' }),
    runtimeVersion: '0.3.1',
    protocolVersion: 1,
    async reverifyRuntime() {
      calls.push('runtime:reverify')
      return fixture.verify()
    },
    async resolvePolicy() {
      calls.push('policy:resolve')
      const receipt = await fixture.verify()
      return { operationCatalogDigest: receipt.operationCatalogDigest }
    },
    async readOwnershipLedger() {
      calls.push('ledger:read')
      return null
    },
    async recoverOwnership() {
      calls.push('ledger:recover')
      return { status: 'recovered', mode: 'read_write' }
    },
    createSecretChannel(binding) {
      calls.push('secret:create')
      return createEmbeddedSecretChannel(binding, {
        randomBytes: () => Buffer.alloc(32, 0x5a)
      })
    },
    async launchUnix(request) {
      calls.push('launch:unix')
      assert.equal(request.envelope.platform, 'darwin')
      assert.equal(request.envelope.runtimeManifestDigest, request.receipt.runtimeManifestDigest)
      assert.equal(request.channel.status, 'issued')
      assert.doesNotMatch(JSON.stringify(request), /(?:Path|command|argv|cwd|\/private\/)/)
      return { processTree: unixProcessTree }
    },
    async launchWindows() {
      calls.push('launch:windows')
      return { processTree: windowsProcessTree }
    },
    async writeOwnershipLedger(record) {
      calls.push('ledger:write')
      assert.equal(record.runtimeManifestDigest.length, 64)
      assert.doesNotMatch(JSON.stringify(record), /userDataPath|\/private\/|command|argv|cwd/)
      return { status: 'durable' }
    },
    async migrate() {
      calls.push('migration:run')
      return { status: 'migrated' }
    },
    async stopRole(role) {
      calls.push(`stop:${role}`)
    },
    async waitForRoleExit(role) {
      calls.push(`wait:${role}`)
      return { confirmedExited: true }
    },
    async sleep(milliseconds) {
      calls.push(`sleep:${milliseconds}`)
    },
    randomNonce() {
      calls.push('nonce:create')
      return digest('b')
    },
    newAttemptId() {
      attempt += 1
      return `attempt-01hzzzzzzzzzzzzzzzzzzz${attempt}`
    },
    newSessionId() {
      session += 1
      return `session-01hyyyyyyyyyyyyyyyyyyyy${session}`
    }
  }
  Object.assign(driver, overrides)
  return { driver, calls }
}

test('requires an authentic receipt, starts lazily once, and binds secret/ledger identities', async (t) => {
  const fixture = createVerifiedRuntimeFixture(t)
  const receipt = await fixture.verify()
  assert.equal(isVerifiedRuntimeReceipt(receipt), true)
  const { driver, calls } = createDriver(fixture)

  assert.throws(
    () => PaperclipManager.create({ ...receipt }, driver),
    (error) => error?.code === 'PAPERCLIP_RUNTIME_RECEIPT_REQUIRED'
  )
  const manager = PaperclipManager.create(receipt, driver)
  assert.equal(manager.getStatus().state, 'stopped')
  assert.deepEqual(calls, [])

  const [first, second] = await Promise.all([manager.ensureReady(), manager.ensureReady()])
  assert.deepEqual(first, second)
  assert.equal(first.state, 'ready')
  assert.equal(manager.getStatus().state, 'ready')
  assert.equal(calls.filter((call) => call === 'launch:unix').length, 1)
  assert.deepEqual(calls, [
    'runtime:reverify',
    'policy:resolve',
    'ledger:read',
    'nonce:create',
    'secret:create',
    'launch:unix',
    'ledger:write',
    'migration:run'
  ])
  assert.doesNotMatch(
    JSON.stringify(manager.getStatus()),
    /(?:Path|command|argv|cwd|nonce|device|inode|pid|startTime)/i
  )
})

test('fails closed when start-time receipt or resolved operation policy drifts', async (t) => {
  const fixture = createVerifiedRuntimeFixture(t)
  const receipt = await fixture.verify()

  const invalidRuntime = createDriver(fixture, {
    async reverifyRuntime() {
      return { ...receipt }
    }
  })
  const runtimeManager = PaperclipManager.create(receipt, invalidRuntime.driver)
  await assert.rejects(
    runtimeManager.ensureReady(),
    (error) => error?.code === 'PAPERCLIP_RUNTIME_REVERIFY_FAILED'
  )
  assert.deepEqual(runtimeManager.getStatus(), {
    schemaVersion: 1,
    state: 'unavailable',
    mode: 'read_only',
    runtimeVersion: '0.3.1',
    protocolVersion: 1,
    restartCount: 0,
    errorCode: 'PAPERCLIP_RUNTIME_REVERIFY_FAILED'
  })

  const policy = createDriver(fixture, {
    async resolvePolicy() {
      return { operationCatalogDigest: digest('0') }
    }
  })
  const policyManager = PaperclipManager.create(receipt, policy.driver)
  await assert.rejects(
    policyManager.ensureReady(),
    (error) => error?.code === 'PAPERCLIP_POLICY_MISMATCH'
  )
  assert.equal(policyManager.getStatus().state, 'unavailable')
})

test('retains only a stable Main diagnostic code when runtime launch fails', async (t) => {
  const fixture = createVerifiedRuntimeFixture(t)
  const receipt = await fixture.verify()
  const setup = createDriver(fixture, {
    async launchUnix() {
      const error = new Error('private path /Users/example and token must remain hidden')
      error.code = 'PACKAGED_MANAGER_CONFIG_WRITE_FAILED'
      throw error
    }
  })
  const manager = PaperclipManager.create(receipt, setup.driver)

  await assert.rejects(manager.ensureReady(), (error) => {
    assert.equal(error.code, 'PAPERCLIP_RUNTIME_LAUNCH_FAILED')
    assert.equal(error.diagnosticCode, 'PACKAGED_MANAGER_CONFIG_WRITE_FAILED')
    assert.doesNotMatch(error.message, /Users|token|private path/i)
    return true
  })
  assert.equal(manager.getStatus().errorCode, null)
  assert.doesNotMatch(JSON.stringify(manager.getStatus()), /diagnostic|PACKAGED_MANAGER/i)
})

test('uses the Windows Job abstraction and blocks launch after uncertain recovery or PID reuse', async (t) => {
  const windowsFixture = createVerifiedRuntimeFixture(t, { windows: true })
  const windowsReceipt = await windowsFixture.verify()
  const windows = createDriver(windowsFixture, {
    userDataIdentity: Object.freeze({
      volumeSerial: '12345678',
      fileId: 'A'.repeat(32)
    })
  })
  const windowsManager = PaperclipManager.create(windowsReceipt, windows.driver)
  await windowsManager.ensureReady()
  assert.equal(windows.calls.includes('launch:windows'), true)
  assert.equal(windows.calls.includes('launch:unix'), false)

  const fixture = createVerifiedRuntimeFixture(t)
  const receipt = await fixture.verify()
  const reusedRecord = {
    attemptId: 'attempt-01holdownership000001',
    processTree: unixProcessTree
  }
  const recovery = createDriver(fixture, {
    async readOwnershipLedger() {
      return reusedRecord
    },
    async recoverOwnership() {
      return { status: 'orphaned', mode: 'read_only', reason: 'process_identity_mismatch' }
    }
  })
  const recoveryManager = PaperclipManager.create(receipt, recovery.driver)
  await assert.rejects(
    recoveryManager.ensureReady(),
    (error) => error?.code === 'PAPERCLIP_PROCESS_TREE_ORPHANED'
  )
  assert.equal(recoveryManager.getStatus().state, 'orphaned')
  assert.equal(recoveryManager.getStatus().mode, 'read_only')
  assert.equal(recovery.calls.includes('launch:unix'), false)
})

test('backs off exactly three times after a bound child crash and then remains read-only', async (t) => {
  const fixture = createVerifiedRuntimeFixture(t)
  const receipt = await fixture.verify()
  let launchCount = 0
  const setup = createDriver(fixture, {
    async launchUnix(request) {
      launchCount += 1
      setup.calls.push('launch:unix')
      if (launchCount > 1) throw Object.assign(new Error('fixture crash'), { code: 'CHILD_CRASH' })
      return { processTree: unixProcessTree, request }
    }
  })
  const manager = PaperclipManager.create(receipt, setup.driver)
  await manager.ensureReady()

  await assert.rejects(
    manager.handleUnexpectedExit({ role: 'server', ...unixProcessTree.server }),
    (error) => error?.code === 'PAPERCLIP_RESTART_BUDGET_EXHAUSTED'
  )
  assert.equal(launchCount, 4)
  assert.deepEqual(
    setup.calls.filter((call) => call.startsWith('sleep:')),
    ['sleep:1000', 'sleep:2000', 'sleep:4000']
  )
  assert.equal(manager.getStatus().restartCount, 3)
  assert.equal(manager.getStatus().state, 'crashed')
  assert.equal(manager.getStatus().mode, 'read_only')

  const pidReuse = createDriver(fixture)
  const pidManager = PaperclipManager.create(receipt, pidReuse.driver)
  await pidManager.ensureReady()
  await assert.rejects(
    pidManager.handleUnexpectedExit({
      role: 'server',
      pid: unixProcessTree.server.pid,
      startTime: '999999'
    }),
    (error) => error?.code === 'PAPERCLIP_PROCESS_IDENTITY_MISMATCH'
  )
  assert.equal(pidManager.getStatus().state, 'orphaned')
})

test('tray hiding is non-destructive and quit stops Server before PostgreSQL', async (t) => {
  const fixture = createVerifiedRuntimeFixture(t)
  const receipt = await fixture.verify()
  const setup = createDriver(fixture)
  const manager = PaperclipManager.create(receipt, setup.driver)
  await manager.ensureReady()
  manager.setTrayVisible(false)
  assert.equal(manager.getStatus().state, 'ready')
  assert.equal(setup.calls.some((call) => call.startsWith('stop:')), false)

  await manager.stop()
  assert.deepEqual(setup.calls.slice(-4), [
    'stop:server',
    'wait:server',
    'stop:postgres',
    'wait:postgres'
  ])
  assert.equal(manager.getStatus().state, 'stopped')

  const uncertain = createDriver(fixture, {
    async waitForRoleExit(role) {
      uncertain.calls.push(`wait:${role}`)
      return { confirmedExited: role !== 'server' }
    }
  })
  const uncertainManager = PaperclipManager.create(receipt, uncertain.driver)
  await uncertainManager.ensureReady()
  await assert.rejects(
    uncertainManager.stop(),
    (error) => error?.code === 'PAPERCLIP_PROCESS_TREE_ORPHANED'
  )
  assert.equal(uncertainManager.getStatus().state, 'orphaned')
  assert.equal(uncertainManager.getStatus().mode, 'read_only')
})
