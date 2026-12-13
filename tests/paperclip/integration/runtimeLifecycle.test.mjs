import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
const manifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
const implementationPath = path.join(repositoryRoot, 'scripts/paperclip/verify-runtime.mjs')

const manifestBytes = fs.readFileSync(manifestPath)
const manifest = JSON.parse(manifestBytes)
const runtimeManifestDigest = crypto.createHash('sha256').update(manifestBytes).digest('hex')

assert.equal(manifest.platform, 'darwin', 'P1-13 requires the actual darwin runtime')
assert.equal(manifest.arch, process.arch, 'P1-13 requires the actual current-machine runtime')
assert.equal(manifest.serverEntry, 'server/dist/index.js')
assert.deepEqual(manifest.processTree, {
  implementation: 'unix-process-group',
  supervisor: 'private-node-supervisor-v1'
})
for (const relativePath of [
  'bin/node',
  'bin/postgres',
  'bin/paperclip-supervisor.mjs',
  manifest.serverEntry,
  'sbom.spdx.json',
  'THIRD_PARTY_NOTICES.txt'
]) {
  const stats = fs.lstatSync(path.join(runtimeRoot, ...relativePath.split('/')))
  assert.equal(stats.isFile(), true, `P1-13 actual runtime entry missing: ${relativePath}`)
  assert.equal(stats.isSymbolicLink(), false, `P1-13 runtime entry is a symlink: ${relativePath}`)
}

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-13 RED: verify-runtime.mjs must implement the adjacent GREEN lifecycle driver'
)

const { verifyRuntimeLifecycle } = await import(pathToFileURL(implementationPath).href)

function exactKeys(value, expected, label) {
  assert.equal(value !== null && typeof value === 'object' && !Array.isArray(value), true, label)
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort(), label)
}

function processIdentity(value, label) {
  exactKeys(value, ['pid', 'startTime'], label)
  assert.equal(Number.isSafeInteger(value.pid) && value.pid > 0, true, label)
  assert.match(value.startTime, /^(?:0|[1-9][0-9]*)$/, label)
}

test(
  'actual runtime lifecycle survives restart and crash recovery without owned descendants',
  { timeout: 180_000 },
  async () => {
    const report = await verifyRuntimeLifecycle({
      repositoryRoot,
      runtimeRoot,
      target: { platform: 'darwin', arch: process.arch },
      timeoutMs: 150_000
    })

    exactKeys(
      report,
      [
        'schemaVersion',
        'status',
        'target',
        'runtimeManifestDigest',
        'runtimeRootIdentity',
        'userDataIdentity',
        'scenarios',
        'cleanup'
      ],
      'lifecycle report'
    )
    assert.equal(report.schemaVersion, 1)
    assert.equal(report.status, 'verified')
    assert.equal(report.target, `darwin-${process.arch}`)
    assert.equal(report.runtimeManifestDigest, runtimeManifestDigest)
    exactKeys(report.runtimeRootIdentity, ['device', 'inode'], 'runtime root identity')
    exactKeys(report.userDataIdentity, ['device', 'inode'], 'userData identity')
    assert.match(report.runtimeRootIdentity.device, /^(?:0|[1-9][0-9]*)$/)
    assert.match(report.runtimeRootIdentity.inode, /^(?:0|[1-9][0-9]*)$/)
    assert.match(report.userDataIdentity.device, /^(?:0|[1-9][0-9]*)$/)
    assert.match(report.userDataIdentity.inode, /^(?:0|[1-9][0-9]*)$/)

    exactKeys(
      report.scenarios,
      [
        'firstRun',
        'sigtermRestart',
        'mainControlEof',
        'simulatedMainCrash',
        'supervisorCrashRecovery',
        'pidReuse',
        'uncertainExit'
      ],
      'lifecycle scenarios'
    )
    assert.deepEqual(report.scenarios.firstRun, {
      migration: 'applied',
      query: 'succeeded',
      stop: 'confirmed_exited'
    })

    exactKeys(
      report.scenarios.sigtermRestart,
      ['firstServer', 'restartedServer', 'firstExit', 'secondExit'],
      'SIGTERM restart'
    )
    processIdentity(report.scenarios.sigtermRestart.firstServer, 'first server identity')
    processIdentity(report.scenarios.sigtermRestart.restartedServer, 'restarted server identity')
    assert.notDeepEqual(
      report.scenarios.sigtermRestart.firstServer,
      report.scenarios.sigtermRestart.restartedServer
    )
    assert.equal(report.scenarios.sigtermRestart.firstExit, 'confirmed_exited')
    assert.equal(report.scenarios.sigtermRestart.secondExit, 'confirmed_exited')

    assert.deepEqual(report.scenarios.mainControlEof, {
      reaperOutsideManagedGroup: true,
      controlResult: 'eof',
      groupEmpty: true,
      ledger: 'cleared'
    })
    assert.deepEqual(report.scenarios.simulatedMainCrash, {
      signal: 'SIGKILL',
      controlResult: 'eof',
      groupEmpty: true,
      ledger: 'cleared'
    })
    assert.deepEqual(report.scenarios.supervisorCrashRecovery, {
      supervisorSignal: 'SIGKILL',
      recovery: 'recovered',
      groupEmpty: true,
      ledger: 'cleared'
    })
    assert.deepEqual(report.scenarios.pidReuse, {
      identityMismatch: 'rejected',
      groupSignalAttempted: false,
      mode: 'read_only'
    })
    assert.deepEqual(report.scenarios.uncertainExit, {
      state: 'orphaned',
      mode: 'read_only',
      reason: 'process_group_not_confirmed_empty'
    })
    assert.deepEqual(report.cleanup, {
      serverProcesses: 0,
      postgresProcesses: 0,
      supervisorProcesses: 0,
      ledgerEntries: 0,
      processGroupsConfirmedEmpty: true
    })
    assert.doesNotMatch(
      JSON.stringify(report),
      /(?:userDataPath|runtimeRootPath|cwd|command|argv|\/private\/|\/Users\/)/i
    )
  }
)
