#!/usr/bin/env node

import crypto from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  createProcessOwnershipRecord,
  recoverOwnedProcessTree
} from '../../src/main/paperclip/ProcessOwnershipLedger.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const ID_PATTERN = /^[a-z][a-z0-9-]{15,63}$/
const DECIMAL_PATTERN = /^(?:0|[1-9][0-9]*)$/
const UNIX_PLATFORMS = new Set(['darwin', 'linux'])
const ENTRY_KEYS = Object.freeze(['privateNode', 'supervisor', 'postgres', 'server'])
const MAX_INHERITED_FRAME_BYTES = 64 * 1024
const MAX_INHERITED_LOG_BYTES = 256 * 1024

export class UnixProcessSupervisorError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'UnixProcessSupervisorError'
    this.code = code
  }
}

function fail(code, message) {
  throw new UnixProcessSupervisorError(code, message)
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return JSON.stringify(value)
  }
  fail('UNIX_SUPERVISOR_INHERITED_FRAME_INVALID', 'Inherited frame is not canonical')
}

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
}

function validateStableIdentity(value, label) {
  exactKeys(value, ['device', 'inode'], 'UNIX_SUPERVISOR_ENVELOPE_INVALID', label)
  if (!DECIMAL_PATTERN.test(value.device) || !DECIMAL_PATTERN.test(value.inode)) {
    fail('UNIX_SUPERVISOR_ENVELOPE_INVALID', `${label} is invalid`)
  }
  return Object.freeze({ device: value.device, inode: value.inode })
}

function validateProcessIdentity(value, label) {
  if (
    !isPlainObject(value) ||
    Object.keys(value).length !== 2 ||
    !Object.hasOwn(value, 'pid') ||
    !Object.hasOwn(value, 'startTime') ||
    !Number.isSafeInteger(value.pid) ||
    value.pid <= 0 ||
    value.pid > 0x7fffffff ||
    !DECIMAL_PATTERN.test(value.startTime)
  ) {
    fail('UNIX_SUPERVISOR_TOPOLOGY_INVALID', `${label} process identity is invalid`)
  }
  return Object.freeze({ pid: value.pid, startTime: value.startTime })
}

export function validateUnixLaunchEnvelope(input) {
  exactKeys(
    input,
    [
      'schemaVersion',
      'mode',
      'platform',
      'attemptId',
      'installationIdentity',
      'sessionId',
      'generation',
      'launchNonceDigest',
      'runtimeManifestDigest',
      'runtimeRootIdentity',
      'userDataIdentity'
    ],
    'UNIX_SUPERVISOR_ENVELOPE_INVALID',
    'Unix launch envelope'
  )
  if (
    input.schemaVersion !== 1 ||
    !['start', 'recover'].includes(input.mode) ||
    !UNIX_PLATFORMS.has(input.platform) ||
    !ID_PATTERN.test(input.attemptId) ||
    !ID_PATTERN.test(input.sessionId) ||
    !Number.isSafeInteger(input.generation) ||
    input.generation <= 0 ||
    !SHA256_PATTERN.test(input.installationIdentity) ||
    !SHA256_PATTERN.test(input.launchNonceDigest) ||
    !SHA256_PATTERN.test(input.runtimeManifestDigest)
  ) {
    fail('UNIX_SUPERVISOR_ENVELOPE_INVALID', 'Unix launch envelope identity is invalid')
  }
  return Object.freeze({
    schemaVersion: 1,
    mode: input.mode,
    platform: input.platform,
    attemptId: input.attemptId,
    installationIdentity: input.installationIdentity,
    sessionId: input.sessionId,
    generation: input.generation,
    launchNonceDigest: input.launchNonceDigest,
    runtimeManifestDigest: input.runtimeManifestDigest,
    runtimeRootIdentity: validateStableIdentity(input.runtimeRootIdentity, 'runtime root identity'),
    userDataIdentity: validateStableIdentity(input.userDataIdentity, 'userData identity')
  })
}

function assertRelativeEntry(value, label) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    value.includes('\\') ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:/.test(value) ||
    path.posix.normalize(value) !== value ||
    value === '.' ||
    value.startsWith('../')
  ) {
    fail('UNIX_SUPERVISOR_ENTRY_INVALID', `${label} is not a closed runtime entry`)
  }
  return value
}

function validateEntries(entries) {
  exactKeys(entries, ENTRY_KEYS, 'UNIX_SUPERVISOR_ENTRY_INVALID', 'verified runtime entries')
  const normalized = Object.fromEntries(
    ENTRY_KEYS.map((key) => [key, assertRelativeEntry(entries[key], key)])
  )
  if (
    normalized.privateNode !== 'bin/node' ||
    normalized.supervisor !== 'bin/paperclip-supervisor.mjs' ||
    normalized.postgres !== 'bin/postgres'
  ) {
    fail('UNIX_SUPERVISOR_ENTRY_INVALID', 'Fixed runtime process entry drifted')
  }
  return Object.freeze(normalized)
}

function requireDriver(driver, methods) {
  if (!isPlainObject(driver) || methods.some((method) => typeof driver[method] !== 'function')) {
    fail('UNIX_SUPERVISOR_DRIVER_INVALID', 'Unix supervisor driver is incomplete')
  }
}

function ownershipBinding(envelope) {
  return {
    attemptId: envelope.attemptId,
    installationIdentity: envelope.installationIdentity,
    sessionId: envelope.sessionId,
    generation: envelope.generation,
    launchNonceDigest: envelope.launchNonceDigest,
    runtimeManifestDigest: envelope.runtimeManifestDigest,
    userDataIdentity: envelope.userDataIdentity
  }
}

function makeRecord(envelope, reaper, topology) {
  if (
    !isPlainObject(topology) ||
    !Number.isSafeInteger(topology.sid) ||
    !Number.isSafeInteger(topology.pgid)
  ) {
    fail('UNIX_SUPERVISOR_TOPOLOGY_INVALID', 'Supervisor topology is incomplete')
  }
  const supervisor = validateProcessIdentity(topology.supervisor, 'supervisor')
  const postgres = validateProcessIdentity(topology.postgres, 'postgres')
  const server = validateProcessIdentity(topology.server, 'server')
  if (
    topology.sid !== supervisor.pid ||
    topology.pgid !== supervisor.pid ||
    reaper.pid === topology.pgid
  ) {
    fail('UNIX_SUPERVISOR_TOPOLOGY_INVALID', 'Supervisor is not an external session leader')
  }
  return createProcessOwnershipRecord({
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
      reaper,
      supervisor,
      server,
      postgres,
      sid: topology.sid,
      pgid: topology.pgid
    }
  })
}

function stopReason(control) {
  if (control === 'eof') return 'main_control_eof'
  if (control === 'stop') return 'main_control_stop'
  if (control === 'supervisor_exit') return 'supervisor_exit'
  fail('UNIX_SUPERVISOR_CONTROL_INVALID', 'External reaper received an invalid control event')
}

async function stopProcessGroup(driver, pgid) {
  await driver.requestGracefulStop('server')
  await driver.requestGracefulStop('postgres')
  if (await driver.isProcessGroupEmpty(pgid)) return true
  await driver.signalProcessGroup({ pgid, signal: 'SIGTERM', target: 'process-group' })
  await driver.waitAfterSignal('SIGTERM')
  if (await driver.isProcessGroupEmpty(pgid)) return true
  await driver.signalProcessGroup({ pgid, signal: 'SIGKILL', target: 'process-group' })
  await driver.waitAfterSignal('SIGKILL')
  return driver.isProcessGroupEmpty(pgid)
}

export async function runExternalReaper({ envelope: rawEnvelope, driver } = {}) {
  const envelope = validateUnixLaunchEnvelope(rawEnvelope)
  if (envelope.mode !== 'start') {
    fail('UNIX_SUPERVISOR_ENVELOPE_INVALID', 'External start reaper requires start mode')
  }
  requireDriver(driver, [
    'getSelfIdentity',
    'resolveVerifiedEntries',
    'startDetachedSupervisor',
    'writeLedger',
    'waitForMainControl',
    'requestGracefulStop',
    'isProcessGroupEmpty',
    'signalProcessGroup',
    'waitAfterSignal',
    'removeLedger'
  ])
  const reaper = validateProcessIdentity(await driver.getSelfIdentity(), 'reaper')
  const entries = validateEntries(await driver.resolveVerifiedEntries(envelope))
  const topology = await driver.startDetachedSupervisor({
    envelope,
    entries,
    detached: true,
    setsid: true
  })
  const record = makeRecord(envelope, reaper, topology)
  await driver.writeLedger(record)
  const reason = stopReason(await driver.waitForMainControl(record))
  const processGroupEmpty = await stopProcessGroup(driver, record.processTree.pgid)
  if (!processGroupEmpty) {
    return Object.freeze({
      schemaVersion: 1,
      status: 'orphaned',
      reason: 'process_group_exit_unconfirmed',
      processGroupEmpty: false,
      mode: 'read_only'
    })
  }
  await driver.removeLedger(record.attemptId)
  return Object.freeze({
    schemaVersion: 1,
    status: 'stopped',
    reason,
    processGroupEmpty: true
  })
}

export async function runSessionLeaderSupervisor({ envelope: rawEnvelope, driver } = {}) {
  const envelope = validateUnixLaunchEnvelope(rawEnvelope)
  if (envelope.mode !== 'start') {
    fail('UNIX_SUPERVISOR_ENVELOPE_INVALID', 'Session leader requires start mode')
  }
  requireDriver(driver, [
    'getSelfIdentity',
    'getSessionIdentity',
    'resolveVerifiedEntries',
    'spawnManagedChild',
    'announceReady',
    'waitForReaperControl',
    'requestChildStop',
    'waitForChildExit'
  ])
  const supervisor = validateProcessIdentity(await driver.getSelfIdentity(), 'supervisor')
  const session = await driver.getSessionIdentity()
  if (
    !isPlainObject(session) ||
    session.sid !== supervisor.pid ||
    session.pgid !== supervisor.pid
  ) {
    fail('UNIX_SUPERVISOR_TOPOLOGY_INVALID', 'Supervisor is not its SID and PGID leader')
  }
  const entries = validateEntries(await driver.resolveVerifiedEntries(envelope))
  const postgres = validateProcessIdentity(
    await driver.spawnManagedChild('postgres', {
      detached: false,
      entry: entries.postgres,
      privateNode: entries.privateNode
    }),
    'postgres'
  )
  const server = validateProcessIdentity(
    await driver.spawnManagedChild('server', {
      detached: false,
      entry: entries.server,
      privateNode: entries.privateNode
    }),
    'server'
  )
  await driver.announceReady({ supervisor, postgres, server, sid: session.sid, pgid: session.pgid })
  const control = await driver.waitForReaperControl()
  if (!['stop', 'eof'].includes(control)) {
    fail('UNIX_SUPERVISOR_CONTROL_INVALID', 'Session leader received an invalid control event')
  }
  await driver.requestChildStop('server')
  const serverExited = await driver.waitForChildExit('server')
  await driver.requestChildStop('postgres')
  const postgresExited = await driver.waitForChildExit('postgres')
  if (serverExited !== true || postgresExited !== true) {
    return Object.freeze({
      schemaVersion: 1,
      status: 'children_exit_unconfirmed',
      mode: 'read_only'
    })
  }
  return Object.freeze({ schemaVersion: 1, status: 'children_stopped' })
}

function recoveryRequired(reason) {
  return Object.freeze({
    schemaVersion: 1,
    status: 'recovery_required',
    mode: 'read_only',
    reason
  })
}

export async function recoverUnixProcessGroup({ envelope: rawEnvelope, record, driver } = {}) {
  const envelope = validateUnixLaunchEnvelope(rawEnvelope)
  if (envelope.mode !== 'recover') {
    fail('UNIX_SUPERVISOR_ENVELOPE_INVALID', 'Recovery reaper requires recover mode')
  }
  if (!isPlainObject(driver) || typeof driver.verifyControlNonceProof !== 'function') {
    fail('UNIX_SUPERVISOR_DRIVER_INVALID', 'Recovery control verifier is unavailable')
  }
  const proof = await driver.verifyControlNonceProof(envelope)
  if (
    !isPlainObject(proof) ||
    proof.valid !== true ||
    proof.launchNonceDigest !== envelope.launchNonceDigest
  ) {
    return recoveryRequired('control_nonce_mismatch')
  }
  const validatedRecord = createProcessOwnershipRecord(record)
  if (validatedRecord.platform !== envelope.platform) return recoveryRequired('binding_mismatch')
  return recoverOwnedProcessTree({
    record: validatedRecord,
    expected: ownershipBinding(envelope),
    observeProcess: driver.observeProcess,
    async stopAndWait(processTree) {
      if (
        typeof driver.signalProcessGroup !== 'function' ||
        typeof driver.isProcessGroupEmpty !== 'function' ||
        typeof driver.waitAfterSignal !== 'function'
      ) {
        return { confirmedExited: false }
      }
      if (await driver.isProcessGroupEmpty(processTree.pgid)) return { confirmedExited: true }
      await driver.signalProcessGroup({
        pgid: processTree.pgid,
        signal: 'SIGTERM',
        target: 'process-group'
      })
      await driver.waitAfterSignal('SIGTERM')
      if (await driver.isProcessGroupEmpty(processTree.pgid)) return { confirmedExited: true }
      await driver.signalProcessGroup({
        pgid: processTree.pgid,
        signal: 'SIGKILL',
        target: 'process-group'
      })
      await driver.waitAfterSignal('SIGKILL')
      return { confirmedExited: await driver.isProcessGroupEmpty(processTree.pgid) }
    }
  })
}

function inheritedIdentity(destination) {
  let stat
  try {
    stat = fs.lstatSync(destination)
  } catch {
    fail('UNIX_SUPERVISOR_INHERITED_FRAME_INVALID', 'Inherited filesystem identity is unavailable')
  }
  return Object.freeze({ device: String(stat.dev), inode: String(stat.ino) })
}

function readInheritedBytes(fd, maximumBytes, code) {
  let bytes
  try {
    bytes = fs.readFileSync(fd)
    fs.closeSync(fd)
  } catch {
    fail(code, 'Inherited descriptor is unavailable')
  }
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > maximumBytes) {
    fail(code, 'Inherited descriptor payload is invalid')
  }
  return bytes
}

function parseInheritedJson(bytes) {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    fail('UNIX_SUPERVISOR_INHERITED_FRAME_INVALID', 'Inherited launch frame is not JSON')
  }
}

function validateInheritedLaunch(value) {
  exactKeys(
    value,
    [
      'schemaVersion',
      'runtimeRoot',
      'runtimeRootIdentity',
      'runtimeManifestDigest',
      'serverEntry',
      'userDataRoot',
      'userDataIdentity',
      'configPath',
      'dataDir',
      'serverPort',
      'postgresPort'
    ],
    'UNIX_SUPERVISOR_INHERITED_FRAME_INVALID',
    'inherited runtime launch'
  )
  if (
    value.schemaVersion !== 1 ||
    !path.isAbsolute(value.runtimeRoot) ||
    !path.isAbsolute(value.userDataRoot) ||
    !path.isAbsolute(value.configPath) ||
    !path.isAbsolute(value.dataDir) ||
    !isPlainObject(value.runtimeRootIdentity) ||
    !isPlainObject(value.userDataIdentity) ||
    !SHA256_PATTERN.test(value.runtimeManifestDigest) ||
    value.serverEntry !== 'server/dist/index.js' ||
    !Number.isSafeInteger(value.serverPort) ||
    value.serverPort < 1 ||
    value.serverPort > 65535 ||
    !Number.isSafeInteger(value.postgresPort) ||
    value.postgresPort < 1 ||
    value.postgresPort > 65535 ||
    canonicalJson(inheritedIdentity(value.runtimeRoot)) !==
      canonicalJson(value.runtimeRootIdentity) ||
    canonicalJson(inheritedIdentity(value.userDataRoot)) !== canonicalJson(value.userDataIdentity)
  ) {
    fail('UNIX_SUPERVISOR_INHERITED_FRAME_INVALID', 'Inherited launch binding drifted')
  }
  const server = path.resolve(value.runtimeRoot, ...value.serverEntry.split('/'))
  if (!server.startsWith(`${path.resolve(value.runtimeRoot)}${path.sep}`)) {
    fail('UNIX_SUPERVISOR_INHERITED_FRAME_INVALID', 'Inherited server entry escaped the runtime')
  }
  let realServer
  try {
    realServer = fs.realpathSync(server)
  } catch {
    fail('UNIX_SUPERVISOR_INHERITED_FRAME_INVALID', 'Inherited server entry is unavailable')
  }
  return Object.freeze({ ...value, server: realServer })
}

function processStartTime(pid) {
  let raw
  try {
    raw = execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      maxBuffer: 64 * 1024,
      shell: false
    }).trim()
  } catch {
    fail('UNIX_SUPERVISOR_PROCESS_IDENTITY_INVALID', 'Managed process identity is unavailable')
  }
  const milliseconds = Date.parse(raw)
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    fail('UNIX_SUPERVISOR_PROCESS_IDENTITY_INVALID', 'Managed process identity is invalid')
  }
  return String(milliseconds)
}

function inheritedProcessIdentity(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return null
  try {
    process.kill(pid, 0)
  } catch {
    return null
  }
  return Object.freeze({ pid, startTime: processStartTime(pid) })
}

function appendBounded(current, chunk) {
  const next = `${current}${chunk.toString('utf8')}`
  return Buffer.byteLength(next) <= MAX_INHERITED_LOG_BYTES
    ? next
    : next.slice(Math.max(0, next.length - MAX_INHERITED_LOG_BYTES))
}

function waitForChildExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('managed child exit timeout')), timeoutMs)
    timer.unref?.()
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function waitForHttpHealth({ child, getLog, launch, secret }) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      fail(
        'UNIX_SUPERVISOR_SERVER_START_FAILED',
        `Managed Sidecar exited before readiness: ${getLog().slice(-4096)}`
      )
    }
    try {
      const response = await fetch(`http://127.0.0.1:${launch.serverPort}/api/health`, {
        headers: {
          origin: 'githave://paperclip',
          'x-githave-paperclip-session': secret.toString('base64url')
        },
        signal: AbortSignal.timeout(1_000)
      })
      if (response.status === 200) {
        const body = await response.json()
        if (body?.protocol === 1 && body?.readiness === 'ready') return
      }
    } catch {
      // The private Sidecar is still starting embedded PostgreSQL or migrations.
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  fail('UNIX_SUPERVISOR_SERVER_START_TIMEOUT', 'Managed Sidecar readiness timed out')
}

async function waitForPostgresPid(file, child) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      fail('UNIX_SUPERVISOR_POSTGRES_IDENTITY_INVALID', 'Managed Sidecar exited before PostgreSQL')
    }
    try {
      const value = fs.readFileSync(file, 'utf8').split('\n')[0]?.trim()
      if (/^[1-9][0-9]*$/u.test(value)) return Number(value)
    } catch {
      // Poll the private runtime-owned postmaster identity file.
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  fail('UNIX_SUPERVISOR_POSTGRES_IDENTITY_INVALID', 'Managed PostgreSQL identity timed out')
}

async function* readAuthorityFrames(fd) {
  const stream = fs.createReadStream(null, { fd, autoClose: true })
  let pending = Buffer.alloc(0)
  for await (const chunk of stream) {
    pending = Buffer.concat([pending, chunk])
    while (pending.length >= 4) {
      const size = pending.readUInt32BE(0)
      if (size < 1 || size > MAX_INHERITED_FRAME_BYTES) {
        pending.fill(0)
        fail('UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID', 'Authority frame size is invalid')
      }
      if (pending.length < 4 + size) break
      const bytes = Buffer.from(pending.subarray(4, 4 + size))
      const remainder = Buffer.from(pending.subarray(4 + size))
      pending.fill(0)
      pending = remainder
      let value
      try {
        value = JSON.parse(bytes.toString('utf8'))
      } catch {
        bytes.fill(0)
        fail('UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID', 'Authority frame is not JSON')
      }
      yield { bytes, value }
    }
  }
  if (pending.length !== 0) {
    pending.fill(0)
    fail('UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID', 'Authority frame ended early')
  }
}

function writeAuthorityAck(stream, frame, bytes) {
  stream.write(
    `${canonicalJson({
      schemaVersion: 1,
      kind: frame.kind,
      sequence: frame.sequence,
      status: 'accepted',
      frameDigest: crypto.createHash('sha256').update(bytes).digest('hex')
    })}\n`
  )
}

async function runInheritedSidecarEntry() {
  const frames = readAuthorityFrames(4)[Symbol.asyncIterator]()
  const acknowledgement = fs.createWriteStream(null, { fd: 5, autoClose: true })
  const configured = await frames.next()
  if (configured.done) {
    fail('UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID', 'Authority configuration is unavailable')
  }
  const configureFrame = configured.value.value
  exactKeys(
    configureFrame,
    [
      'schemaVersion',
      'kind',
      'sequence',
      'generation',
      'runtimeManifestDigest',
      'sourceLockDigest'
    ],
    'UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID',
    'authority configuration'
  )
  if (
    configureFrame.schemaVersion !== 1 ||
    configureFrame.kind !== 'configure' ||
    configureFrame.sequence !== 1 ||
    !Number.isSafeInteger(configureFrame.generation) ||
    configureFrame.generation < 1 ||
    !SHA256_PATTERN.test(configureFrame.runtimeManifestDigest) ||
    !SHA256_PATTERN.test(configureFrame.sourceLockDigest)
  ) {
    fail('UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID', 'Authority configuration drifted')
  }
  const authorityModule = await import(
    pathToFileURL(
      path.join(
        process.cwd(),
        'server/node_modules/@paperclipai/adapter-utils/dist/verified-cli-authority.js'
      )
    ).href
  )
  authorityModule.configureVerifiedManagedExecutableAuthorityRegistry({
    generation: configureFrame.generation,
    runtimeManifestDigest: configureFrame.runtimeManifestDigest,
    sourceLockDigest: configureFrame.sourceLockDigest,
    now: Date.now
  })
  writeAuthorityAck(acknowledgement, configureFrame, configured.value.bytes)
  configured.value.bytes.fill(0)

  let expectedSequence = 2
  const authorityLoop = (async () => {
    while (true) {
      const next = await frames.next()
      if (next.done) return
      const frame = next.value.value
      exactKeys(
        frame,
        ['schemaVersion', 'kind', 'sequence', 'authority'],
        'UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID',
        'managed executable authority'
      )
      if (
        frame.schemaVersion !== 1 ||
        frame.kind !== 'authority' ||
        frame.sequence !== expectedSequence
      ) {
        next.value.bytes.fill(0)
        fail('UNIX_SUPERVISOR_AUTHORITY_FRAME_INVALID', 'Authority frame sequence drifted')
      }
      expectedSequence += 1
      await authorityModule.installVerifiedManagedExecutableAuthority(frame.authority)
      writeAuthorityAck(acknowledgement, frame, next.value.bytes)
      next.value.bytes.fill(0)
    }
  })()
  authorityLoop.catch(() => {
    process.exitCode = 1
  })
  const serverModule = await import(
    pathToFileURL(path.join(process.cwd(), 'server/dist/index.js')).href
  )
  if (typeof serverModule.startServer !== 'function') {
    fail('UNIX_SUPERVISOR_SERVER_START_FAILED', 'Verified Sidecar entry has no start function')
  }
  await serverModule.startServer()
}

async function runInheritedRuntimeEntry() {
  const launch = validateInheritedLaunch(
    parseInheritedJson(
      readInheritedBytes(3, MAX_INHERITED_FRAME_BYTES, 'UNIX_SUPERVISOR_INHERITED_FRAME_INVALID')
    )
  )
  const guardSecret = readInheritedBytes(5, 64, 'UNIX_SUPERVISOR_GUARD_SECRET_INVALID')
  if (guardSecret.length !== 32) {
    guardSecret.fill(0)
    fail('UNIX_SUPERVISOR_GUARD_SECRET_INVALID', 'Guard secret is not 256 bits')
  }
  const requestSecret = Buffer.from(guardSecret)
  const privateNode = fs.realpathSync(path.join(launch.runtimeRoot, 'bin/node'))
  const childEnvironment = Object.freeze({
    HOME: launch.userDataRoot,
    TMPDIR: path.join(launch.userDataRoot, 'tmp'),
    LANG: 'C',
    LC_ALL: 'C',
    PATH: '/usr/bin:/bin',
    NODE_ENV: 'production',
    PAPERCLIP_CONFIG: launch.configPath,
    PORT: String(launch.serverPort),
    PAPERCLIP_DB_BACKUP_ENABLED: 'false',
    PAPERCLIP_MIGRATION_AUTO_APPLY: 'true',
    PAPERCLIP_MIGRATION_PROMPT: 'never',
    PAPERCLIP_SECRETS_STRICT_MODE: 'true',
    GITHAVE_PAPERCLIP_EMBEDDED_PROFILE: 'githave-embedded-v1',
    GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: '3'
  })
  fs.mkdirSync(childEnvironment.TMPDIR, { recursive: true, mode: 0o700 })
  const child = spawn(privateNode, [fileURLToPath(import.meta.url), '--sidecar-entry'], {
    cwd: launch.runtimeRoot,
    env: childEnvironment,
    detached: false,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe']
  })
  let output = ''
  child.stdout.on('data', (chunk) => {
    output = appendBounded(output, chunk)
  })
  child.stderr.on('data', (chunk) => {
    output = appendBounded(output, chunk)
  })
  child.stdio[3].end(Buffer.from(guardSecret))
  const authorityInput = fs.createReadStream(null, { fd: 6, autoClose: true })
  const authorityAcknowledgement = fs.createWriteStream(null, { fd: 7, autoClose: true })
  authorityInput.pipe(child.stdio[4])
  child.stdio[5].pipe(authorityAcknowledgement)
  guardSecret.fill(0)
  try {
    await waitForHttpHealth({
      child,
      getLog: () => output,
      launch,
      secret: requestSecret
    })
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
    await waitForChildExit(child, 10_000).catch(() => undefined)
    throw error
  } finally {
    requestSecret.fill(0)
  }
  const postgresPid = await waitForPostgresPid(path.join(launch.dataDir, 'postmaster.pid'), child)
  const ready = {
    schemaVersion: 1,
    status: 'ready',
    supervisor: inheritedProcessIdentity(process.pid),
    server: inheritedProcessIdentity(child.pid),
    postgres: inheritedProcessIdentity(postgresPid),
    pgid: process.pid
  }
  if (!ready.supervisor || !ready.server || !ready.postgres) {
    fail('UNIX_SUPERVISOR_TOPOLOGY_INVALID', 'Managed runtime process identity is incomplete')
  }
  process.stdout.write(`${canonicalJson(ready)}\n`)

  await new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve()
    }
    const control = fs.createReadStream(null, { fd: 4, autoClose: true })
    control.once('data', finish)
    control.once('end', finish)
    control.once('error', finish)
    child.once('exit', finish)
  })
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
  await waitForChildExit(child, 30_000).catch(() => {
    process.exitCode = 2
  })
}

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.length !== 1) {
    fail('UNIX_SUPERVISOR_CLI_INVALID', 'Supervisor CLI requires one fixed mode')
  }
  if (argv[0] === '--mode=external-reaper') return { mode: 'external-reaper' }
  if (argv[0] === '--mode=session-leader') return { mode: 'session-leader' }
  if (argv[0] === '--runtime-entry') return { mode: 'runtime-entry' }
  fail('UNIX_SUPERVISOR_CLI_INVALID', 'Supervisor CLI mode is invalid')
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === '--sidecar-entry') {
    await runInheritedSidecarEntry()
    return
  }
  const parsed = parseArguments(process.argv.slice(2))
  if (parsed.mode === 'runtime-entry') {
    await runInheritedRuntimeEntry()
    return
  }
  fail(
    'UNIX_SUPERVISOR_INHERITED_DRIVER_UNAVAILABLE',
    'Supervisor requires the P1 verified inherited runtime/control descriptors'
  )
}

if (
  process.argv[1] &&
  fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({ code: error?.code ?? 'UNIX_SUPERVISOR_FAILED', message: error?.message })}\n`
    )
    process.exitCode = 1
  })
}
