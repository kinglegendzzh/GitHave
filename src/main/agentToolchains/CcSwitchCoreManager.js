import fs from 'node:fs'
import path from 'node:path'
import { spawn as defaultSpawn } from 'node:child_process'

import { compareCodePoints, frozenClone, isPlainObject } from './durableJson.js'

const MAX_FRAME_BYTES = 1024 * 1024
const MAX_DIAGNOSTIC_BYTES = 64 * 1024
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const READ_OPERATIONS = new Set([
  'system.ping',
  'system.snapshot',
  'providers.list',
  'mcp.list',
  'skills.list',
  'database.snapshots.list'
])
const MUTATION_OPERATIONS = new Set([
  'providers.add',
  'providers.update',
  'providers.delete',
  'providers.switch',
  'mcp.upsert',
  'mcp.delete',
  'mcp.toggle',
  'skills.uninstall',
  'skills.backups.restore',
  'database.snapshots.create',
  'database.snapshots.restore'
])
const SNAPSHOT_EXEMPT_OPERATIONS = new Set([
  'database.snapshots.create',
  'database.snapshots.restore'
])

export class CcSwitchCoreManagerError extends Error {
  constructor(code, message, details = undefined) {
    super(message)
    this.name = 'CcSwitchCoreManagerError'
    this.code = code
    if (details !== undefined) this.details = frozenClone(details)
  }
}

function fail(code, message, details) {
  throw new CcSwitchCoreManagerError(code, message, details)
}

function exactKeys(value, expected, label) {
  if (!isPlainObject(value)) fail('CC_SWITCH_MANAGER_INPUT_INVALID', `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail('CC_SWITCH_MANAGER_INPUT_INVALID', `${label} has unknown or missing fields`)
  }
}

function assertDataRoot(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value === path.parse(value).root) {
    fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch data root must be a non-root absolute path')
  }
  fs.mkdirSync(value, { recursive: true, mode: 0o700 })
  const identity = fs.lstatSync(value)
  if (!identity.isDirectory() || identity.isSymbolicLink()) {
    fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch data root must be a real directory')
  }
  return fs.realpathSync(value)
}

function validateLaunch(value) {
  exactKeys(value, ['command', 'args', 'bundleDigest'], 'CC Switch launch authority')
  if (
    typeof value.command !== 'string' ||
    !path.isAbsolute(value.command) ||
    !Array.isArray(value.args) ||
    value.args.some((entry) => typeof entry !== 'string') ||
    !SHA256_PATTERN.test(value.bundleDigest)
  ) {
    fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch launch authority is invalid')
  }
  return frozenClone(value)
}

function validatePayload(value) {
  if (!isPlainObject(value))
    fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch payload must be an object')
  const encoded = Buffer.from(JSON.stringify(value), 'utf8')
  if (encoded.byteLength > MAX_FRAME_BYTES / 2) {
    fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch payload exceeds its bound')
  }
  return value
}

function validateExternalWriterProbe(value) {
  exactKeys(value, ['status', 'writerId'], 'external writer probe')
  if (!['clear', 'blocked'].includes(value.status)) {
    fail('CC_SWITCH_MANAGER_EXTERNAL_WRITER', 'External writer probe returned an invalid status')
  }
  if (
    value.writerId !== null &&
    (typeof value.writerId !== 'string' || value.writerId.length > 128)
  ) {
    fail('CC_SWITCH_MANAGER_EXTERNAL_WRITER', 'External writer identity is invalid')
  }
  if (value.status === 'blocked') {
    fail('CC_SWITCH_MANAGER_EXTERNAL_WRITER', 'An external CC Switch writer is active', {
      writerId: value.writerId
    })
  }
}

function boundedAppend(current, bytes) {
  const next = `${current}${bytes.toString('utf8')}`
  return Buffer.byteLength(next) <= MAX_DIAGNOSTIC_BYTES
    ? next
    : next.slice(Math.max(0, next.length - MAX_DIAGNOSTIC_BYTES))
}

function validateResponse(value, requestId) {
  exactKeys(
    value,
    ['schemaVersion', 'requestId', 'status', 'generation', 'result', 'error'],
    'CC Switch response'
  )
  if (
    value.schemaVersion !== 1 ||
    value.requestId !== requestId ||
    !['ok', 'error'].includes(value.status) ||
    !Number.isSafeInteger(value.generation) ||
    value.generation < 1
  ) {
    fail('CC_SWITCH_MANAGER_PROTOCOL_INVALID', 'CC Switch response identity is invalid')
  }
  if (value.status === 'ok') {
    if (value.error !== null || value.result === undefined) {
      fail('CC_SWITCH_MANAGER_PROTOCOL_INVALID', 'CC Switch success response is invalid')
    }
  } else {
    exactKeys(value.error, ['code'], 'CC Switch error')
    if (
      value.result !== null ||
      typeof value.error.code !== 'string' ||
      !/^[A-Z][A-Z0-9_]{2,127}$/u.test(value.error.code)
    ) {
      fail('CC_SWITCH_MANAGER_PROTOCOL_INVALID', 'CC Switch error response is invalid')
    }
  }
  return value
}

export function createCcSwitchCoreManager({
  launch,
  dataRoot,
  verifyBundle,
  externalWriterProbe,
  requestIdFactory,
  spawnImpl = defaultSpawn,
  platform = process.platform,
  hostEnvironment = process.env,
  timeoutMs = 10_000
} = {}) {
  const authority = validateLaunch(launch)
  const privateRoot = assertDataRoot(dataRoot)
  if (
    typeof verifyBundle !== 'function' ||
    typeof externalWriterProbe !== 'function' ||
    typeof requestIdFactory !== 'function' ||
    typeof spawnImpl !== 'function' ||
    !['darwin', 'win32'].includes(platform) ||
    hostEnvironment === null ||
    typeof hostEnvironment !== 'object' ||
    Array.isArray(hostEnvironment) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 100 ||
    timeoutMs > 60_000
  ) {
    fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch manager dependencies are incomplete')
  }

  let child = null
  let generation = null
  let stderr = ''
  let stdoutBuffer = ''
  let pending = null
  let queue = Promise.resolve()
  let poisoned = false

  function launchEnvironment() {
    const temporaryRoot = path.join(privateRoot, 'tmp')
    fs.mkdirSync(temporaryRoot, { recursive: true, mode: 0o700 })
    const environment = {
      CC_SWITCH_TEST_HOME: privateRoot,
      HOME: privateRoot,
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      PATH: path.dirname(authority.command),
      TMP: temporaryRoot,
      TEMP: temporaryRoot
    }
    if (platform === 'win32') {
      environment.USERPROFILE = privateRoot
      environment.APPDATA = path.join(privateRoot, 'AppData', 'Roaming')
      environment.LOCALAPPDATA = path.join(privateRoot, 'AppData', 'Local')
      if (
        typeof hostEnvironment.SystemRoot === 'string' &&
        path.win32.isAbsolute(hostEnvironment.SystemRoot)
      ) {
        environment.SystemRoot = hostEnvironment.SystemRoot
        environment.PATH = `${path.dirname(authority.command)};${path.win32.join(hostEnvironment.SystemRoot, 'System32')}`
      }
    }
    return environment
  }

  function rejectPending(error) {
    if (pending === null) return
    const current = pending
    pending = null
    clearTimeout(current.timer)
    current.reject(error)
  }

  function receiveStdout(bytes) {
    stdoutBuffer += bytes.toString('utf8')
    if (Buffer.byteLength(stdoutBuffer) > MAX_FRAME_BYTES) {
      poisoned = true
      rejectPending(
        new CcSwitchCoreManagerError(
          'CC_SWITCH_MANAGER_PROTOCOL_INVALID',
          'CC Switch response exceeded its frame bound'
        )
      )
      return
    }
    const newline = stdoutBuffer.indexOf('\n')
    if (newline < 0 || pending === null) return
    const line = stdoutBuffer.slice(0, newline)
    stdoutBuffer = stdoutBuffer.slice(newline + 1)
    const current = pending
    pending = null
    clearTimeout(current.timer)
    try {
      const decoded = validateResponse(JSON.parse(line), current.requestId)
      generation = decoded.generation
      current.resolve(decoded)
    } catch (error) {
      poisoned = true
      current.reject(error)
    }
  }

  async function ensureNoExternalWriter() {
    validateExternalWriterProbe(await externalWriterProbe())
  }

  async function start() {
    if (child !== null) return snapshot()
    if (poisoned) fail('CC_SWITCH_MANAGER_RECOVERY_REQUIRED', 'CC Switch manager requires restart')
    await ensureNoExternalWriter()
    const verified = await verifyBundle(authority)
    exactKeys(verified, ['bundleDigest', 'executablePath'], 'verified CC Switch bundle')
    if (
      verified.bundleDigest !== authority.bundleDigest ||
      verified.executablePath !== authority.command
    ) {
      fail('CC_SWITCH_MANAGER_BUNDLE_INVALID', 'CC Switch bundle identity drifted')
    }
    const launched = spawnImpl(authority.command, [...authority.args], {
      cwd: privateRoot,
      env: launchEnvironment(),
      detached: false,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
    if (
      launched === null ||
      typeof launched?.once !== 'function' ||
      typeof launched.stdin?.write !== 'function' ||
      typeof launched.stdout?.on !== 'function' ||
      typeof launched.stderr?.on !== 'function'
    ) {
      fail('CC_SWITCH_MANAGER_LAUNCH_FAILED', 'CC Switch sidecar launch failed')
    }
    child = launched
    child.stdout.on('data', receiveStdout)
    child.stderr.on('data', (bytes) => {
      stderr = boundedAppend(stderr, bytes)
    })
    child.once('error', () => {
      poisoned = true
      child = null
      rejectPending(
        new CcSwitchCoreManagerError(
          'CC_SWITCH_MANAGER_LAUNCH_FAILED',
          'CC Switch sidecar emitted a launch error'
        )
      )
    })
    child.once('exit', (code, signal) => {
      const unexpected = child !== null
      child = null
      generation = null
      if (unexpected) poisoned = true
      rejectPending(
        new CcSwitchCoreManagerError('CC_SWITCH_MANAGER_EXITED', 'CC Switch sidecar exited', {
          code,
          signal
        })
      )
    })
    const ping = await sendNow('system.ping', {})
    if (ping.status !== 'ok' || ping.result?.service !== 'githave-cc-switch-core') {
      poisoned = true
      fail('CC_SWITCH_MANAGER_PROTOCOL_INVALID', 'CC Switch sidecar readiness drifted')
    }
    return snapshot()
  }

  function sendNow(operation, payload) {
    if (child === null || poisoned) {
      fail('CC_SWITCH_MANAGER_UNAVAILABLE', 'CC Switch sidecar is not available')
    }
    const mutation = MUTATION_OPERATIONS.has(operation)
    if (!mutation && !READ_OPERATIONS.has(operation)) {
      fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch operation is not allowed')
    }
    const requestId = requestIdFactory()
    if (typeof requestId !== 'string' || !ID_PATTERN.test(requestId)) {
      fail('CC_SWITCH_MANAGER_INPUT_INVALID', 'CC Switch request ID is invalid')
    }
    const request = {
      schemaVersion: 1,
      requestId,
      operation,
      expectedGeneration: mutation ? generation : null,
      payload: validatePayload(payload)
    }
    const bytes = Buffer.from(`${JSON.stringify(request)}\n`, 'utf8')
    if (bytes.byteLength > MAX_FRAME_BYTES || pending !== null) {
      fail('CC_SWITCH_MANAGER_PROTOCOL_INVALID', 'CC Switch request cannot be framed')
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pending?.requestId !== requestId) return
        pending = null
        poisoned = true
        reject(
          new CcSwitchCoreManagerError(
            'CC_SWITCH_MANAGER_TIMEOUT',
            'CC Switch sidecar request timed out'
          )
        )
      }, timeoutMs)
      timer.unref?.()
      pending = { requestId, resolve, reject, timer }
      child.stdin.write(bytes, (error) => {
        if (!error || pending?.requestId !== requestId) return
        pending = null
        clearTimeout(timer)
        poisoned = true
        reject(
          new CcSwitchCoreManagerError(
            'CC_SWITCH_MANAGER_PROTOCOL_INVALID',
            'CC Switch request write failed'
          )
        )
      })
    })
  }

  function serialize(operation) {
    const next = queue.then(operation, operation)
    queue = next.catch(() => undefined)
    return next
  }

  function request(operation, payload = {}) {
    return serialize(async () => {
      await start()
      const response = await sendNow(operation, payload)
      if (response.status === 'error') {
        fail(response.error.code, 'CC Switch operation failed')
      }
      return frozenClone({ generation: response.generation, result: response.result })
    })
  }

  function mutate(operation, payload = {}) {
    if (!MUTATION_OPERATIONS.has(operation)) {
      return Promise.reject(
        new CcSwitchCoreManagerError(
          'CC_SWITCH_MANAGER_INPUT_INVALID',
          'CC Switch mutation is not allowed'
        )
      )
    }
    return serialize(async () => {
      await start()
      await ensureNoExternalWriter()
      let rollbackSnapshotId = null
      if (!SNAPSHOT_EXEMPT_OPERATIONS.has(operation)) {
        const backup = await sendNow('database.snapshots.create', {})
        if (backup.status === 'error' || typeof backup.result?.id !== 'string') {
          fail('CC_SWITCH_MANAGER_BACKUP_FAILED', 'CC Switch mutation backup failed')
        }
        rollbackSnapshotId = backup.result.id
      }
      const response = await sendNow(operation, payload)
      if (response.status === 'ok') {
        return frozenClone({
          generation: response.generation,
          result: response.result,
          rollbackSnapshotId
        })
      }
      let restored = false
      if (rollbackSnapshotId !== null) {
        const rollback = await sendNow('database.snapshots.restore', { id: rollbackSnapshotId })
        restored = rollback.status === 'ok'
        if (!restored) poisoned = true
      }
      throw new CcSwitchCoreManagerError(response.error.code, 'CC Switch mutation failed', {
        restored,
        rollbackSnapshotId
      })
    })
  }

  async function stop() {
    await queue.catch(() => undefined)
    const active = child
    if (active === null) return frozenClone({ status: 'stopped' })
    child = null
    generation = null
    await new Promise((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(
        () => {
          if (platform === 'win32') active.kill()
          else active.kill('SIGTERM')
          finish()
        },
        Math.min(timeoutMs, 2_000)
      )
      timer.unref?.()
      active.once('exit', finish)
      active.stdin.end()
    })
    return frozenClone({ status: 'stopped' })
  }

  function snapshot() {
    return frozenClone({
      status: child === null ? (poisoned ? 'recovery_required' : 'stopped') : 'running',
      generation,
      bundleDigest: authority.bundleDigest,
      diagnosticCode: stderr.length === 0 ? null : 'CC_SWITCH_CORE_STDERR_OBSERVED'
    })
  }

  return Object.freeze({ start, stop, request, mutate, snapshot })
}
