import assert from 'node:assert/strict'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const implementationPath = path.join(
  repositoryRoot,
  'scripts/paperclip/unix-process-supervisor.mjs'
)

assert.equal(
  fs.existsSync(implementationPath),
  true,
  'P1-10C RED: unix-process-supervisor.mjs must implement the adjacent GREEN'
)

const {
  parseArguments,
  recoverUnixProcessGroup,
  runExternalReaper,
  runSessionLeaderSupervisor,
  validateUnixLaunchEnvelope
} = await import(pathToFileURL(implementationPath).href)

const digest = (character) => character.repeat(64)
const envelopeFixture = (overrides = {}) => ({
  schemaVersion: 1,
  mode: 'start',
  platform: process.platform === 'linux' ? 'linux' : 'darwin',
  attemptId: 'attempt-01hzzzzzzzzzzzzzzzzzzzzzzz',
  installationIdentity: digest('a'),
  sessionId: 'session-01hyyyyyyyyyyyyyyyyyyyyyyyyy',
  generation: 9,
  launchNonceDigest: digest('b'),
  runtimeManifestDigest: digest('c'),
  runtimeRootIdentity: { device: '16777231', inode: '1234567' },
  userDataIdentity: { device: '16777231', inode: '9283746' },
  ...overrides
})

const identities = Object.freeze({
  reaper: Object.freeze({ pid: 6101, startTime: '100001' }),
  supervisor: Object.freeze({ pid: 6102, startTime: '100002' }),
  postgres: Object.freeze({ pid: 6103, startTime: '100003' }),
  server: Object.freeze({ pid: 6104, startTime: '100004' })
})

test('reserves one closed production runtime-entry mode for inherited launch/control/guard/authority descriptors', () => {
  assert.deepEqual(parseArguments(['--runtime-entry']), { mode: 'runtime-entry' })
  for (const argv of [
    [],
    ['--runtime-entry', '--mode=session-leader'],
    ['--runtime-entry=/tmp/override'],
    ['--sidecar-entry']
  ]) {
    assert.throws(
      () => parseArguments(argv),
      (error) => error?.code === 'UNIX_SUPERVISOR_CLI_INVALID'
    )
  }
  const source = fs.readFileSync(implementationPath, 'utf8')
  assert.match(source, /GITHAVE_PAPERCLIP_GUARD_CONTROL_FD/)
  assert.match(source, /fd:\s*6/)
  assert.match(source, /fd:\s*7/)
  assert.doesNotMatch(source, /process\.env\s*,|env:\s*process\.env|shell:\s*true/)
})

test('maps parent authority FDs 6/7 onto the Sidecar inherited FDs 4/5', () => {
  const source = fs.readFileSync(implementationPath, 'utf8')
  const sidecarEntry = source.slice(
    source.indexOf('async function runInheritedSidecarEntry()'),
    source.indexOf('async function runInheritedRuntimeEntry()')
  )
  const runtimeEntry = source.slice(
    source.indexOf('async function runInheritedRuntimeEntry()'),
    source.indexOf('export function parseArguments')
  )

  assert.match(sidecarEntry, /readAuthorityFrames\(4\)/)
  assert.match(sidecarEntry, /fd:\s*5/)
  assert.doesNotMatch(sidecarEntry, /fd:\s*[67]/)
  assert.match(runtimeEntry, /fd:\s*6/)
  assert.match(runtimeEntry, /fd:\s*7/)
  assert.match(runtimeEntry, /authorityInput\.pipe\(child\.stdio\[4\]\)/)
  assert.match(runtimeEntry, /child\.stdio\[5\]\.pipe\(authorityAcknowledgement\)/)
})

test('delegates production UI serving exclusively to the verified runtime config', () => {
  const source = fs.readFileSync(implementationPath, 'utf8')
  const runtimeEntry = source.slice(
    source.indexOf('async function runInheritedRuntimeEntry()'),
    source.indexOf('export function parseArguments')
  )

  assert.match(runtimeEntry, /PAPERCLIP_CONFIG:\s*launch\.configPath/u)
  assert.doesNotMatch(
    runtimeEntry,
    /SERVE_UI/u,
    'the supervisor must not override config.server.serveUi and force the production server into API-only mode'
  )
})

test('executes the runtime entry when its script path traverses a symlinked runtime root', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-supervisor-symlink-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const linkedEntry = path.join(root, 'paperclip-supervisor.mjs')
  fs.symlinkSync(implementationPath, linkedEntry)

  const result = spawnSync(process.execPath, [linkedEntry, '--invalid-mode'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
    shell: false
  })

  assert.equal(result.status, 1)
  assert.match(result.stderr, /UNIX_SUPERVISOR_CLI_INVALID/)
})

function fixedEntries() {
  return {
    privateNode: 'bin/node',
    supervisor: 'bin/paperclip-supervisor.mjs',
    postgres: 'bin/postgres',
    server: 'server/index.mjs'
  }
}

test('accepts a closed ID/identity-only launch envelope and rejects commands or paths', () => {
  assert.deepEqual(validateUnixLaunchEnvelope(envelopeFixture()), envelopeFixture())
  for (const invalid of [
    envelopeFixture({ command: '/bin/sh' }),
    envelopeFixture({ argv: ['-c', 'id'] }),
    envelopeFixture({ userDataPath: '/private/user-data' }),
    envelopeFixture({ runtimeManifestDigest: 'bad' }),
    envelopeFixture({ runtimeRootIdentity: { path: '/runtime' } }),
    envelopeFixture({ generation: 0 }),
    envelopeFixture({ mode: 'anything' })
  ]) {
    assert.throws(
      () => validateUnixLaunchEnvelope(invalid),
      (error) => error?.code === 'UNIX_SUPERVISOR_ENVELOPE_INVALID'
    )
  }
})

test('external reaper owns graceful→group TERM/KILL→group-empty and writes a path-free ledger', async () => {
  const calls = []
  let writtenRecord
  const groupEmpty = [false, false, true]
  const result = await runExternalReaper({
    envelope: envelopeFixture(),
    driver: {
      async getSelfIdentity() {
        calls.push('identity:reaper')
        return identities.reaper
      },
      async resolveVerifiedEntries(binding) {
        calls.push(`resolve:${binding.runtimeManifestDigest}`)
        return fixedEntries()
      },
      async startDetachedSupervisor(request) {
        calls.push('start:detached-supervisor')
        assert.deepEqual(request.entries, fixedEntries())
        assert.equal(request.detached, true)
        assert.equal(request.setsid, true)
        assert.equal(Object.hasOwn(request, 'command'), false)
        assert.equal(Object.hasOwn(request, 'argv'), false)
        return {
          supervisor: identities.supervisor,
          postgres: identities.postgres,
          server: identities.server,
          sid: identities.supervisor.pid,
          pgid: identities.supervisor.pid
        }
      },
      async writeLedger(record) {
        calls.push('ledger:write')
        writtenRecord = record
      },
      async waitForMainControl() {
        calls.push('control:eof')
        return 'eof'
      },
      async requestGracefulStop(role) {
        calls.push(`graceful:${role}`)
      },
      async isProcessGroupEmpty(pgid) {
        calls.push(`empty:${pgid}`)
        return groupEmpty.shift()
      },
      async signalProcessGroup(request) {
        calls.push(`group:${request.signal}`)
        assert.deepEqual(request, {
          pgid: identities.supervisor.pid,
          signal: request.signal,
          target: 'process-group'
        })
      },
      async waitAfterSignal(signal) {
        calls.push(`wait:${signal}`)
      },
      async removeLedger() {
        calls.push('ledger:remove')
      }
    }
  })

  assert.deepEqual(result, {
    schemaVersion: 1,
    status: 'stopped',
    reason: 'main_control_eof',
    processGroupEmpty: true
  })
  assert.equal(writtenRecord.processTree.reaper.pid, identities.reaper.pid)
  assert.equal(writtenRecord.processTree.supervisor.pid, identities.supervisor.pid)
  assert.equal(writtenRecord.processTree.sid, identities.supervisor.pid)
  assert.equal(writtenRecord.processTree.pgid, identities.supervisor.pid)
  assert.doesNotMatch(JSON.stringify(writtenRecord), /userDataPath|\/private\/|command|argv/)
  assert.deepEqual(calls, [
    'identity:reaper',
    `resolve:${digest('c')}`,
    'start:detached-supervisor',
    'ledger:write',
    'control:eof',
    'graceful:server',
    'graceful:postgres',
    'empty:6102',
    'group:SIGTERM',
    'wait:SIGTERM',
    'empty:6102',
    'group:SIGKILL',
    'wait:SIGKILL',
    'empty:6102',
    'ledger:remove'
  ])
})

test('session leader starts PostgreSQL then Sidecar inside its group and never self-escalates', async () => {
  const calls = []
  const result = await runSessionLeaderSupervisor({
    envelope: envelopeFixture(),
    driver: {
      async getSelfIdentity() {
        calls.push('identity:supervisor')
        return identities.supervisor
      },
      async getSessionIdentity() {
        calls.push('session:identity')
        return { sid: identities.supervisor.pid, pgid: identities.supervisor.pid }
      },
      async resolveVerifiedEntries() {
        calls.push('entries:verified')
        return fixedEntries()
      },
      async spawnManagedChild(role, request) {
        calls.push(`spawn:${role}`)
        assert.equal(request.detached, false)
        assert.equal(Object.hasOwn(request, 'command'), false)
        return identities[role]
      },
      async announceReady(topology) {
        calls.push(`ready:${topology.pgid}`)
      },
      async waitForReaperControl() {
        calls.push('control:wait')
        return 'stop'
      },
      async requestChildStop(role) {
        calls.push(`stop:${role}`)
      },
      async waitForChildExit(role) {
        calls.push(`wait:${role}`)
        return true
      },
      async signalProcessGroup() {
        assert.fail('the in-group supervisor must never signal its own process group')
      }
    }
  })
  assert.deepEqual(result, { schemaVersion: 1, status: 'children_stopped' })
  assert.deepEqual(calls, [
    'identity:supervisor',
    'session:identity',
    'entries:verified',
    'spawn:postgres',
    'spawn:server',
    'ready:6102',
    'control:wait',
    'stop:server',
    'wait:server',
    'stop:postgres',
    'wait:postgres'
  ])
})

test('recovery requires nonce, manifest, userData and every PID start identity before group kill', async () => {
  const envelope = envelopeFixture({ mode: 'recover' })
  const record = {
    schemaVersion: 1,
    attemptId: envelope.attemptId,
    platform: envelope.platform,
    installationIdentity: envelope.installationIdentity,
    sessionId: envelope.sessionId,
    generation: envelope.generation,
    launchNonceDigest: envelope.launchNonceDigest,
    runtimeManifestDigest: envelope.runtimeManifestDigest,
    userDataIdentity: envelope.userDataIdentity,
    processTree: {
      kind: 'unix-process-group-v1',
      reaper: identities.reaper,
      supervisor: identities.supervisor,
      server: identities.server,
      postgres: identities.postgres,
      sid: identities.supervisor.pid,
      pgid: identities.supervisor.pid
    }
  }
  let groupSignals = 0
  const reused = await recoverUnixProcessGroup({
    envelope,
    record,
    driver: {
      async verifyControlNonceProof() {
        return { valid: true, launchNonceDigest: envelope.launchNonceDigest }
      },
      async observeProcess(role) {
        return role === 'server'
          ? { ...record.processTree.server, startTime: '999999' }
          : record.processTree[role]
      },
      async signalProcessGroup() {
        groupSignals += 1
      }
    }
  })
  assert.deepEqual(reused, {
    schemaVersion: 1,
    status: 'recovery_required',
    mode: 'read_only',
    reason: 'process_identity_mismatch'
  })
  assert.equal(groupSignals, 0)

  const noProof = await recoverUnixProcessGroup({
    envelope,
    record,
    driver: {
      async verifyControlNonceProof() {
        return { valid: false, launchNonceDigest: envelope.launchNonceDigest }
      },
      async observeProcess() {
        assert.fail('invalid control proof must fail before observing or killing')
      },
      async signalProcessGroup() {
        assert.fail('invalid control proof must never kill')
      }
    }
  })
  assert.equal(noProof.status, 'recovery_required')
  assert.equal(noProof.reason, 'control_nonce_mismatch')
})

function waitForLine(stream, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    let text = ''
    const timer = setTimeout(() => reject(new Error('fixture output timeout')), timeoutMs)
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      text += chunk
      const newline = text.indexOf('\n')
      if (newline < 0) return
      clearTimeout(timer)
      resolve(text.slice(0, newline))
    })
    stream.once('error', reject)
  })
}

function observeProcessTable(pids) {
  const fields = ['-o', 'pid=', '-o', 'ppid=']
  if (process.platform !== 'darwin') fields.push('-o', 'sid=')
  fields.push('-o', 'pgid=', '-p', pids.join(','))
  const output = execFileSync('/bin/ps', fields, { encoding: 'utf8' })
  return new Map(
    output
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const values = line.trim().split(/\s+/).map(Number)
        const [pid, ppid] = values
        const sid =
          process.platform === 'darwin'
            ? Number(
                execFileSync(
                  '/usr/bin/python3',
                  ['-c', 'import os,sys; print(os.getsid(int(sys.argv[1])))', String(pid)],
                  { encoding: 'utf8' }
                ).trim()
              )
            : values[2]
        const pgid = values[process.platform === 'darwin' ? 2 : 3]
        return [pid, { pid, ppid, sid, pgid }]
      })
  )
}

async function waitForGroupEmpty(pgid, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      process.kill(-pgid, 0)
    } catch (error) {
      if (error?.code === 'ESRCH') return true
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return false
}

test(
  'actual POSIX observer sees detached leader and two non-detached children in one SID/PGID',
  {
    skip: process.platform === 'win32'
  },
  async (t) => {
    const childSource = 'setInterval(() => {}, 1000)'
    const supervisorSource = `
    const { spawn } = require('node:child_process');
    const children = [
      spawn(process.execPath, ['-e', ${JSON.stringify(childSource)}], { stdio: 'ignore' }),
      spawn(process.execPath, ['-e', ${JSON.stringify(childSource)}], { stdio: 'ignore' })
    ];
    console.log(JSON.stringify({ children: children.map((child) => child.pid) }));
    const stop = () => {
      for (const child of children) { try { child.kill('SIGTERM') } catch {} }
      setTimeout(() => process.exit(0), 50);
    };
    process.on('SIGTERM', stop);
    setInterval(() => {}, 1000);
  `
    const supervisor = spawn(process.execPath, ['-e', supervisorSource], {
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    t.after(async () => {
      try {
        process.kill(-supervisor.pid, 'SIGKILL')
      } catch {
        // The fixture group may already have exited.
      }
      await waitForGroupEmpty(supervisor.pid)
    })
    const ready = JSON.parse(await waitForLine(supervisor.stdout))
    const table = observeProcessTable([supervisor.pid, ...ready.children])
    const leader = table.get(supervisor.pid)
    assert.equal(leader.sid, supervisor.pid)
    assert.equal(leader.pgid, supervisor.pid)
    for (const pid of ready.children) {
      const child = table.get(pid)
      assert.equal(child.ppid, supervisor.pid)
      assert.equal(child.sid, supervisor.pid)
      assert.equal(child.pgid, supervisor.pid)
    }
    assert.notEqual(process.pid, supervisor.pid)
    process.kill(-supervisor.pid, 'SIGTERM')
    assert.equal(await waitForGroupEmpty(supervisor.pid), true)
  }
)
