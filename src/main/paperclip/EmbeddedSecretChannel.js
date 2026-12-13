import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const POSITIVE_DECIMAL_PATTERN = /^(?:0|[1-9][0-9]*)$/
const CHANNELS = new WeakMap()
const MAX_ACK_BYTES = 4096
const COMMON_ENV_KEYS = Object.freeze([
  'HOME',
  'LANG',
  'LC_ALL',
  'PATH',
  'SystemRoot',
  'TMPDIR',
  'TEMP',
  'TMP',
  'WINDIR'
])
const PROFILE_KEYS = Object.freeze({
  sidecar: Object.freeze([
    ...COMMON_ENV_KEYS,
    'GITHAVE_PAPERCLIP_GUARD_CONTROL_FD',
    'GITHAVE_PAPERCLIP_GUARD_ACK_FD'
  ]),
  supervisor: COMMON_ENV_KEYS,
  postgres: COMMON_ENV_KEYS,
  agent: COMMON_ENV_KEYS,
  'board-chat': COMMON_ENV_KEYS,
  'core-server-plugin': COMMON_ENV_KEYS,
  terminal: COMMON_ENV_KEYS
})
const SENSITIVE_ENV_KEY = /(?:SECRET|TOKEN|NONCE|HOST_GRANT|INSTALL)/i

export class EmbeddedSecretChannelError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'EmbeddedSecretChannelError'
    this.code = code
  }
}

function fail(code, message) {
  throw new EmbeddedSecretChannelError(code, message)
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

function exactKeys(value, expected, code, label) {
  if (!isPlainObject(value)) fail(code, `${label} must be an object`)
  const actual = Object.keys(value).sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, `${label} has unknown or missing fields`)
  }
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
  fail('EMBEDDED_SECRET_BINDING_INVALID', 'Binding contains non-canonical data')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function validateBinding(binding) {
  exactKeys(
    binding,
    ['installationIdentity', 'launchNonce', 'runtimeManifestDigest', 'userDataIdentity'],
    'EMBEDDED_SECRET_BINDING_INVALID',
    'secret binding'
  )
  exactKeys(
    binding.userDataIdentity,
    ['device', 'inode'],
    'EMBEDDED_SECRET_BINDING_INVALID',
    'userData identity'
  )
  if (
    !SHA256_PATTERN.test(binding.installationIdentity) ||
    !SHA256_PATTERN.test(binding.launchNonce) ||
    !SHA256_PATTERN.test(binding.runtimeManifestDigest) ||
    !POSITIVE_DECIMAL_PATTERN.test(binding.userDataIdentity.device) ||
    !POSITIVE_DECIMAL_PATTERN.test(binding.userDataIdentity.inode)
  ) {
    fail('EMBEDDED_SECRET_BINDING_INVALID', 'Secret binding identity is invalid')
  }
  return Object.freeze({
    installationIdentity: binding.installationIdentity,
    launchNonce: binding.launchNonce,
    runtimeManifestDigest: binding.runtimeManifestDigest,
    userDataIdentity: Object.freeze({
      device: binding.userDataIdentity.device,
      inode: binding.userDataIdentity.inode
    })
  })
}

export function buildScrubbedChildEnv(profile, overrides = {}, inheritedEnv = process.env) {
  if (!Object.hasOwn(PROFILE_KEYS, profile)) {
    fail('EMBEDDED_SECRET_ENV_PROFILE_INVALID', 'Unknown child environment profile')
  }
  if (!isPlainObject(overrides) || !isPlainObject(inheritedEnv)) {
    fail('EMBEDDED_SECRET_ENV_OVERRIDE_INVALID', 'Child environment inputs must be objects')
  }
  const allowed = new Set(PROFILE_KEYS[profile])
  for (const key of Object.keys(overrides)) {
    if (!allowed.has(key) || (SENSITIVE_ENV_KEY.test(key) && !key.endsWith('_FD'))) {
      fail('EMBEDDED_SECRET_ENV_OVERRIDE_INVALID', 'Child environment override is not allowed')
    }
  }
  const result = {}
  for (const key of PROFILE_KEYS[profile]) {
    const internalDescriptor =
      key === 'GITHAVE_PAPERCLIP_GUARD_CONTROL_FD' || key === 'GITHAVE_PAPERCLIP_GUARD_ACK_FD'
    const value = Object.hasOwn(overrides, key)
      ? overrides[key]
      : internalDescriptor
        ? undefined
        : inheritedEnv[key]
    if (typeof value === 'string') result[key] = value
  }
  return result
}

function makeHeader(binding) {
  const header = {
    schemaVersion: 1,
    secretBytes: 32,
    binding
  }
  const bytes = Buffer.from(canonicalJson(header))
  if (bytes.length > 4096) {
    fail('EMBEDDED_SECRET_BINDING_INVALID', 'Secret binding header is too large')
  }
  return bytes
}

export function createEmbeddedSecretChannel(binding, { randomBytes = crypto.randomBytes } = {}) {
  if (typeof randomBytes !== 'function') {
    fail('EMBEDDED_SECRET_RANDOM_INVALID', 'Secret random source is unavailable')
  }
  const validatedBinding = validateBinding(binding)
  const secret = randomBytes(32)
  if (!Buffer.isBuffer(secret) || secret.length !== 32) {
    if (Buffer.isBuffer(secret)) secret.fill(0)
    fail('EMBEDDED_SECRET_RANDOM_INVALID', 'Secret random source did not produce 256 bits')
  }
  const headerBytes = makeHeader(validatedBinding)
  const bindingDigest = sha256(headerBytes)
  const state = {
    binding: validatedBinding,
    bindingDigest,
    headerBytes,
    secret,
    status: 'issued'
  }
  const channel = Object.freeze({
    schemaVersion: 1,
    bindingDigest,
    get status() {
      return state.status
    }
  })
  CHANNELS.set(channel, state)
  return channel
}

function validateLaunchInput(input) {
  if (!isPlainObject(input)) {
    fail('EMBEDDED_SECRET_LAUNCH_INVALID', 'Sidecar launch input must be an object')
  }
  const allowed = new Set([
    'command',
    'args',
    'cwd',
    'inheritedEnv',
    'envOverrides',
    'timeoutMs',
    'afterSpawn'
  ])
  if (Object.keys(input).some((key) => !allowed.has(key))) {
    fail('EMBEDDED_SECRET_LAUNCH_INVALID', 'Sidecar launch input has unknown fields')
  }
  if (
    typeof input.command !== 'string' ||
    !path.isAbsolute(input.command) ||
    !Array.isArray(input.args) ||
    input.args.some(
      (argument) => typeof argument !== 'string' || argument.length === 0 || argument.includes('\0')
    ) ||
    typeof input.cwd !== 'string' ||
    !path.isAbsolute(input.cwd) ||
    !fs.statSync(input.cwd).isDirectory() ||
    !Number.isSafeInteger(input.timeoutMs) ||
    input.timeoutMs < 1 ||
    input.timeoutMs > 60_000 ||
    (input.afterSpawn !== undefined && typeof input.afterSpawn !== 'function')
  ) {
    fail('EMBEDDED_SECRET_LAUNCH_INVALID', 'Sidecar launch input is invalid')
  }
  if (!isPlainObject(input.inheritedEnv) || !isPlainObject(input.envOverrides ?? {})) {
    fail('EMBEDDED_SECRET_LAUNCH_INVALID', 'Sidecar environment input is invalid')
  }
}

function makeFrame(state) {
  const frame = Buffer.allocUnsafe(4 + state.headerBytes.length + state.secret.length + 1)
  frame.writeUInt32BE(state.headerBytes.length, 0)
  state.headerBytes.copy(frame, 4)
  state.secret.copy(frame, 4 + state.headerBytes.length)
  frame[frame.length - 1] = 0
  const proof = crypto.createHmac('sha256', state.secret).update(state.headerBytes).digest('hex')
  const secretDigest = sha256(state.secret)
  state.secret.fill(0)
  return { frame, proof, secretDigest }
}

function parseAck(bytes, state, proof) {
  let ack
  try {
    ack = JSON.parse(bytes.toString('utf8').trimEnd())
  } catch {
    fail('EMBEDDED_SECRET_ACK_FAILED', 'Sidecar secret acknowledgement is invalid')
  }
  exactKeys(
    ack,
    ['schemaVersion', 'status', 'bindingDigest', 'proof'],
    'EMBEDDED_SECRET_ACK_FAILED',
    'secret acknowledgement'
  )
  if (
    ack.schemaVersion !== 1 ||
    ack.status !== 'consumed' ||
    ack.bindingDigest !== state.bindingDigest ||
    !SHA256_PATTERN.test(ack.proof) ||
    !crypto.timingSafeEqual(Buffer.from(ack.proof, 'hex'), Buffer.from(proof, 'hex'))
  ) {
    fail('EMBEDDED_SECRET_ACK_FAILED', 'Sidecar secret acknowledgement did not bind the launch')
  }
}

function redactedFailure(code = 'EMBEDDED_SECRET_ACK_FAILED') {
  return new EmbeddedSecretChannelError(code, 'Embedded secret channel did not acknowledge')
}

export async function launchEmbeddedSidecar(channel, input) {
  const state = CHANNELS.get(channel)
  if (!state) fail('EMBEDDED_SECRET_CHANNEL_INVALID', 'Secret channel is not authentic')
  if (state.status !== 'issued') {
    fail('EMBEDDED_SECRET_CHANNEL_CONSUMED', 'Secret channel is no longer usable')
  }
  validateLaunchInput(input)
  state.status = 'launching'

  const env = buildScrubbedChildEnv(
    'sidecar',
    {
      ...(input.envOverrides ?? {}),
      GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: '3',
      GITHAVE_PAPERCLIP_GUARD_ACK_FD: '4'
    },
    input.inheritedEnv
  )
  let child
  let frame
  let timer
  try {
    child = spawn(input.command, input.args, {
      cwd: input.cwd,
      env,
      shell: false,
      stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    const control = child.stdio[3]
    const acknowledgement = child.stdio[4]
    if (!control || !acknowledgement) throw redactedFailure()

    const framed = makeFrame(state)
    frame = framed.frame
    const writeComplete = new Promise((resolve, reject) => {
      control.end(frame, (error) => {
        const secretOffset = 4 + state.headerBytes.length
        frame.fill(0, secretOffset, secretOffset + 32)
        if (error) reject(redactedFailure())
        else resolve()
      })
    })

    const ackComplete = new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      let settled = false
      const rejectOnce = () => {
        if (settled) return
        settled = true
        reject(redactedFailure())
      }
      acknowledgement.on('data', (chunk) => {
        size += chunk.length
        if (size > MAX_ACK_BYTES) {
          acknowledgement.destroy()
          rejectOnce()
          return
        }
        chunks.push(chunk)
      })
      acknowledgement.once('end', () => {
        if (settled) return
        settled = true
        try {
          parseAck(Buffer.concat(chunks), state, framed.proof)
          resolve()
        } catch {
          reject(redactedFailure())
        }
      })
      acknowledgement.once('error', rejectOnce)
      child.once('error', rejectOnce)
      child.once('exit', (code) => {
        if (code !== 0) rejectOnce()
      })
    })

    const spawnNonTarget = (command, args) =>
      spawn(command, args, {
        cwd: input.cwd,
        env: buildScrubbedChildEnv('supervisor', {}, input.inheritedEnv),
        shell: false,
        stdio: 'ignore',
        windowsHide: true
      })
    const afterSpawn =
      input.afterSpawn === undefined
        ? Promise.resolve()
        : Promise.resolve(input.afterSpawn({ spawnNonTarget }))
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(redactedFailure('EMBEDDED_SECRET_ACK_TIMEOUT')),
        input.timeoutMs
      )
      timer.unref?.()
    })

    await Promise.race([Promise.all([writeComplete, ackComplete, afterSpawn]), timeout])
    clearTimeout(timer)
    state.status = 'consumed'
    return Object.freeze({
      schemaVersion: 1,
      status: 'acknowledged',
      bindingDigest: state.bindingDigest,
      secretDigest: framed.secretDigest
    })
  } catch (error) {
    clearTimeout(timer)
    state.secret.fill(0)
    if (frame) frame.fill(0)
    child?.stdio?.[3]?.destroy()
    child?.stdio?.[4]?.destroy()
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    state.status = 'failed'
    if (error instanceof EmbeddedSecretChannelError) throw error
    throw redactedFailure()
  }
}
