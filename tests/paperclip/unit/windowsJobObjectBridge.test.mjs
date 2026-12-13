import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'src/main/paperclip/WindowsJobObjectBridge.js'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-12F RED: WindowsJobObjectBridge.js must implement the adjacent GREEN'
)

const { WindowsJobObjectBridge } = await import(pathToFileURL(implementationPath).href)

const digest = (character) => character.repeat(64)
const helperIdentity = Object.freeze({ pid: 8101, startTime: '300001' })
const childIdentity = Object.freeze({ pid: 8102, startTime: '300002' })
const nestedIdentity = Object.freeze({ pid: 8103, startTime: '300003' })
const jobIdentity = digest('f')
const runtimeManifestDigest = digest('a')
const userDataIdentity = Object.freeze({
  volumeSerial: '8675309',
  fileId: 'ABCDEF0123456789ABCDEF0123456789'
})

function launchRequest(overrides = {}) {
  return {
    runtimeEntryId: 'sidecar',
    port: 43127,
    sessionId: '12345678-1234-1234-1234-123456789abc',
    launchNonce: digest('b'),
    runtimeManifestDigest,
    userDataIdentity,
    controlHandle: '8401',
    secretPipeHandle: '8402',
    ...overrides
  }
}

function verifiedHelper() {
  return {
    schemaVersion: 1,
    status: 'verified',
    target: 'win32-x64',
    runtimeManifestDigest,
    helperEntryId: 'paperclip-job-object-helper',
    protocolVersion: 1,
    peMachine: 'AMD64',
    signatureStatus: 'valid',
    atomicAssignProtocol: 'create-suspended-assign-resume-v1'
  }
}

function runningResult() {
  return {
    status: 'running',
    helper: helperIdentity,
    child: childIdentity,
    nestedChildren: [nestedIdentity],
    jobIdentity,
    transcript: [
      { event: 'child_created_suspended', pid: 8102, startTime: '300002' },
      { event: 'child_assigned_job', pid: 8102, startTime: '300002', jobIdentity },
      { event: 'child_resumed', pid: 8102, startTime: '300002' },
      { event: 'process_identity', pid: 8102, startTime: '300002' }
    ]
  }
}

function createDriver(overrides = {}) {
  const calls = []
  const driver = {
    async verifyHelper(binding) {
      calls.push('helper:verify')
      assert.deepEqual(binding, {
        target: 'win32-x64',
        runtimeManifestDigest
      })
      return verifiedHelper()
    },
    async launchFixedEntry(request) {
      calls.push('helper:launch')
      assert.deepEqual(Object.keys(request).sort(), [
        'controlHandle',
        'launchNonce',
        'port',
        'protocolVersion',
        'runtimeEntryId',
        'runtimeManifestDigest',
        'secretPipeHandle',
        'sessionId',
        'userDataIdentity'
      ])
      assert.equal(request.runtimeEntryId, 'sidecar')
      assert.equal(request.protocolVersion, 1)
      assert.equal(request.runtimeManifestDigest, runtimeManifestDigest)
      assert.deepEqual(request.userDataIdentity, userDataIdentity)
      assert.doesNotMatch(
        JSON.stringify(request),
        /(?:userDataPath|cwd|command|shell|executable|argv|environment|[A-Za-z]:\\)/i
      )
      return runningResult()
    },
    async inspectProcessIdentity(identity) {
      calls.push(`identity:${identity.pid}`)
      return { ...identity }
    },
    async closeJob(binding) {
      calls.push('job:close')
      assert.equal(binding.jobIdentity, jobIdentity)
      return { status: 'job_closed' }
    },
    async waitForTreeExit(binding) {
      calls.push('job:wait')
      assert.equal(binding.jobIdentity, jobIdentity)
      return {
        status: 'confirmed_empty',
        confirmedExited: [childIdentity, nestedIdentity]
      }
    },
    async recoverOwnership(binding) {
      calls.push('ledger:recover')
      assert.equal(binding.runtimeManifestDigest, runtimeManifestDigest)
      assert.deepEqual(binding.userDataIdentity, userDataIdentity)
      return { status: 'recovered', confirmedEmpty: true }
    }
  }
  Object.assign(driver, overrides)
  return { driver, calls }
}

async function createWindowsBridge(overrides = {}) {
  const fixture = createDriver(overrides.driver)
  const bridge = await WindowsJobObjectBridge.create(
    {
      platform: 'win32',
      arch: 'x64',
      runtimeManifestDigest,
      userDataIdentity
    },
    fixture.driver
  )
  return { bridge, ...fixture }
}

test('is explicitly unsupported without a verified signed helper or on non-Windows', async () => {
  const nonWindowsDriver = createDriver()
  const nonWindows = await WindowsJobObjectBridge.create(
    {
      platform: 'darwin',
      arch: 'x64',
      runtimeManifestDigest,
      userDataIdentity
    },
    nonWindowsDriver.driver
  )
  assert.deepEqual(nonWindows.getStatus(), {
    schemaVersion: 1,
    supported: false,
    state: 'unsupported',
    mode: 'read_only',
    reason: 'WINDOWS_JOB_OBJECT_UNSUPPORTED_PLATFORM'
  })
  assert.deepEqual(nonWindowsDriver.calls, [])
  await assert.rejects(
    nonWindows.launch(launchRequest()),
    (error) => error?.code === 'WINDOWS_JOB_OBJECT_UNSUPPORTED_PLATFORM'
  )

  const missingHelper = createDriver({
    async verifyHelper() {
      return { schemaVersion: 1, status: 'unsupported' }
    }
  })
  const unsupported = await WindowsJobObjectBridge.create(
    {
      platform: 'win32',
      arch: 'x64',
      runtimeManifestDigest,
      userDataIdentity
    },
    missingHelper.driver
  )
  assert.equal(unsupported.getStatus().supported, false)
  assert.equal(unsupported.getStatus().reason, 'WINDOWS_JOB_HELPER_UNVERIFIED')
  assert.deepEqual(missingHelper.calls, [])
})

test('launches only a fixed manifest entry after suspended-create, assign, and resume', async () => {
  const { bridge, calls } = await createWindowsBridge()
  assert.equal(bridge.getStatus().supported, true)
  await assert.rejects(
    bridge.launch(launchRequest({ command: 'cmd.exe' })),
    (error) => error?.code === 'WINDOWS_JOB_LAUNCH_SCHEMA_INVALID'
  )
  assert.deepEqual(calls, ['helper:verify'])

  const launched = await bridge.launch(launchRequest())
  assert.deepEqual(launched, {
    kind: 'windows-job-object-v1',
    jobIdentity,
    helper: helperIdentity,
    child: childIdentity,
    nestedChildren: [nestedIdentity]
  })
  assert.deepEqual(calls, ['helper:verify', 'helper:launch'])
  assert.deepEqual(bridge.getStatus(), {
    schemaVersion: 1,
    supported: true,
    state: 'running',
    mode: 'read_write',
    reason: null
  })
  assert.doesNotMatch(
    JSON.stringify({ launched, status: bridge.getStatus() }),
    /(?:userDataPath|cwd|command|shell|executable|argv|controlHandle|secretPipeHandle)/i
  )
})

test('closing the Job confirms the direct and nested process tree is empty', async () => {
  const { bridge, calls } = await createWindowsBridge()
  await bridge.launch(launchRequest())
  const closed = await bridge.close()
  assert.deepEqual(closed, { status: 'confirmed_exited' })
  assert.deepEqual(calls, [
    'helper:verify',
    'helper:launch',
    'identity:8101',
    'identity:8102',
    'identity:8103',
    'job:close',
    'job:wait'
  ])
  assert.equal(bridge.getStatus().state, 'stopped')
})

test('assign failure terminates the still-suspended child and never resumes it', async () => {
  const failure = {
    status: 'assign_failed',
    child: childIdentity,
    transcript: [
      { event: 'child_created_suspended', pid: 8102, startTime: '300002' },
      { event: 'child_assign_failed', pid: 8102, startTime: '300002' },
      { event: 'suspended_child_terminated', pid: 8102, startTime: '300002' },
      { event: 'confirmed_exit', pid: 8102, startTime: '300002' }
    ],
    terminationConfirmed: true
  }
  const { bridge } = await createWindowsBridge({
    driver: { async launchFixedEntry() { return failure } }
  })
  await assert.rejects(
    bridge.launch(launchRequest()),
    (error) => error?.code === 'WINDOWS_JOB_ASSIGN_FAILED'
  )
  assert.equal(bridge.getStatus().state, 'stopped')

  const uncertain = await createWindowsBridge({
    driver: {
      async launchFixedEntry() {
        return { ...failure, terminationConfirmed: false, transcript: failure.transcript.slice(0, 3) }
      }
    }
  })
  await assert.rejects(
    uncertain.bridge.launch(launchRequest()),
    (error) => error?.code === 'WINDOWS_JOB_PROCESS_TREE_ORPHANED'
  )
  assert.equal(uncertain.bridge.getStatus().state, 'orphaned')
  assert.equal(uncertain.bridge.getStatus().mode, 'read_only')
})

test('PID reuse and helper crash fail closed unless ledger recovery confirms an empty Job', async () => {
  const mismatch = await createWindowsBridge({
    driver: {
      async inspectProcessIdentity(identity) {
        return { ...identity, startTime: '999999' }
      }
    }
  })
  await mismatch.bridge.launch(launchRequest())
  await assert.rejects(
    mismatch.bridge.close(),
    (error) => error?.code === 'WINDOWS_JOB_PROCESS_IDENTITY_MISMATCH'
  )
  assert.equal(mismatch.bridge.getStatus().state, 'orphaned')

  const recovered = await createWindowsBridge()
  await recovered.bridge.launch(launchRequest())
  assert.deepEqual(
    await recovered.bridge.handleHelperCrash(helperIdentity),
    { status: 'recovered' }
  )
  assert.equal(recovered.bridge.getStatus().state, 'stopped')
  assert.equal(recovered.calls.includes('ledger:recover'), true)

  const unrecovered = await createWindowsBridge({
    driver: {
      async recoverOwnership() {
        return { status: 'recovery_required', confirmedEmpty: false }
      }
    }
  })
  await unrecovered.bridge.launch(launchRequest())
  await assert.rejects(
    unrecovered.bridge.handleHelperCrash(helperIdentity),
    (error) => error?.code === 'WINDOWS_JOB_PROCESS_TREE_ORPHANED'
  )
  assert.equal(unrecovered.bridge.getStatus().state, 'orphaned')
  assert.equal(unrecovered.bridge.getStatus().mode, 'read_only')
})
