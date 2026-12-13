import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { consumeVerifiedManagedExecutableAuthorityReceipt } from './ManagedAgentEnvironment.js'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const CHANNELS = new WeakMap()
const MAX_FRAME_BYTES = 64 * 1024
const MAX_ACK_BYTES = 4096
const MAX_DIAGNOSTIC_BYTES = 4096
const DIAGNOSTIC_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,127}$/
const ALLOWED_ENV_KEYS = new Set(['HOME', 'LANG', 'LC_ALL', 'PATH', 'TMPDIR'])

export class VerifiedManagedExecutableAuthorityChannelError extends Error {
  constructor(code, message, diagnosticCode) {
    super(message)
    this.name = 'VerifiedManagedExecutableAuthorityChannelError'
    this.code = code
    if (DIAGNOSTIC_CODE_PATTERN.test(diagnosticCode)) {
      Object.defineProperty(this, 'diagnosticCode', {
        configurable: false,
        enumerable: false,
        value: diagnosticCode,
        writable: false
      })
    }
  }
}

function fail(code, message) {
  throw new VerifiedManagedExecutableAuthorityChannelError(code, message)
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

function exactKeys(value, expected, code = 'MANAGED_EXECUTABLE_AUTHORITY_CHANNEL_INVALID') {
  if (!isPlainObject(value)) fail(code, 'Authority channel input must be a closed object')
  const actual = Reflect.ownKeys(value)
  if (actual.some((key) => typeof key !== 'string')) {
    fail(code, 'Authority channel input contains a symbol field')
  }
  actual.sort(compareCodePoints)
  const wanted = [...expected].sort(compareCodePoints)
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(code, 'Authority channel input has unknown or missing fields')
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
  fail('MANAGED_EXECUTABLE_AUTHORITY_CHANNEL_INVALID', 'Authority frame is not canonical')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function validateOptions(options) {
  exactKeys(options, [
    'runtimeManifestDigest',
    'sourceLockDigest',
    'generation',
    'timeoutMs',
    'now'
  ])
  if (
    !SHA256_PATTERN.test(options.runtimeManifestDigest) ||
    !SHA256_PATTERN.test(options.sourceLockDigest) ||
    !Number.isSafeInteger(options.generation) ||
    options.generation < 1 ||
    !Number.isSafeInteger(options.timeoutMs) ||
    options.timeoutMs < 1 ||
    options.timeoutMs > 60_000 ||
    typeof options.now !== 'function'
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_CHANNEL_INVALID', 'Authority channel binding is invalid')
  }
}

function validateEnvironment(env) {
  if (!isPlainObject(env)) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_LAUNCH_INVALID', 'Sidecar environment is invalid')
  }
  for (const [key, value] of Object.entries(env)) {
    if (
      !ALLOWED_ENV_KEYS.has(key) ||
      typeof value !== 'string' ||
      value.includes('\0') ||
      /(?:SECRET|TOKEN|NONCE|AUTHORITY|EXECUTABLE|COMMAND)/i.test(key)
    ) {
      fail('MANAGED_EXECUTABLE_AUTHORITY_LAUNCH_INVALID', 'Sidecar environment is not closed')
    }
  }
  return Object.freeze({ ...env })
}

function validateLaunchInput(input) {
  exactKeys(
    input,
    ['command', 'args', 'cwd', 'env', 'launchFrame', 'guardSecret', 'detached'],
    'MANAGED_EXECUTABLE_AUTHORITY_LAUNCH_INVALID'
  )
  if (
    typeof input.command !== 'string' ||
    !path.isAbsolute(input.command) ||
    !Array.isArray(input.args) ||
    input.args.some(
      (argument) => typeof argument !== 'string' || argument.length < 1 || argument.includes('\0')
    ) ||
    typeof input.cwd !== 'string' ||
    !path.isAbsolute(input.cwd) ||
    !fs.statSync(input.cwd).isDirectory() ||
    !Buffer.isBuffer(input.launchFrame) ||
    input.launchFrame.length < 1 ||
    input.launchFrame.length > MAX_FRAME_BYTES ||
    !Buffer.isBuffer(input.guardSecret) ||
    input.guardSecret.length !== 32 ||
    typeof input.detached !== 'boolean'
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_LAUNCH_INVALID', 'Sidecar launch input is invalid')
  }
  return validateEnvironment(input.env)
}

function encodeFrame(frame) {
  const bytes = Buffer.from(canonicalJson(frame))
  if (bytes.length < 1 || bytes.length > MAX_FRAME_BYTES) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_FRAME_INVALID', 'Authority frame is too large')
  }
  const packet = Buffer.allocUnsafe(4 + bytes.length)
  packet.writeUInt32BE(bytes.length, 0)
  bytes.copy(packet, 4)
  return { bytes, packet, digest: sha256(bytes) }
}

function parseAck(line, expected) {
  let ack
  try {
    ack = JSON.parse(line)
  } catch {
    fail('MANAGED_EXECUTABLE_AUTHORITY_ACK_INVALID', 'Sidecar authority acknowledgement is invalid')
  }
  exactKeys(
    ack,
    ['schemaVersion', 'kind', 'sequence', 'status', 'frameDigest'],
    'MANAGED_EXECUTABLE_AUTHORITY_ACK_INVALID'
  )
  if (
    ack.schemaVersion !== 1 ||
    ack.kind !== expected.kind ||
    ack.sequence !== expected.sequence ||
    ack.status !== 'accepted' ||
    ack.frameDigest !== expected.frameDigest
  ) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_ACK_INVALID', 'Sidecar authority acknowledgement drifted')
  }
}

function publicLaunch(child) {
  const result = { schemaVersion: 1, status: 'acknowledged' }
  for (const [key, value] of [
    ['child', child],
    ['stdout', child.stdout],
    ['stderr', child.stderr],
    ['control', child.stdio[4]]
  ]) {
    Object.defineProperty(result, key, {
      configurable: false,
      enumerable: false,
      value,
      writable: false
    })
  }
  return Object.freeze(result)
}

function captureStableDiagnostic(state, chunk) {
  if (state.diagnosticCode !== null) return
  state.diagnosticBuffer += String(chunk)
  if (Buffer.byteLength(state.diagnosticBuffer) > MAX_DIAGNOSTIC_BYTES) {
    state.diagnosticBuffer = state.diagnosticBuffer.slice(-MAX_DIAGNOSTIC_BYTES)
  }
  for (const line of state.diagnosticBuffer.split('\n')) {
    try {
      const value = JSON.parse(line)
      if (isPlainObject(value) && DIAGNOSTIC_CODE_PATTERN.test(value.code)) {
        state.diagnosticCode = value.code
        state.diagnosticBuffer = ''
        return
      }
    } catch {
      // Ignore ordinary Sidecar stderr and retain no raw diagnostic in public state.
    }
  }
}

function acknowledgementFailure(state, message) {
  return new VerifiedManagedExecutableAuthorityChannelError(
    'MANAGED_EXECUTABLE_AUTHORITY_ACK_FAILED',
    message,
    state.diagnosticCode
  )
}

function createAckReader(state, acknowledgement) {
  let buffered = ''
  acknowledgement.setEncoding('utf8')
  acknowledgement.on('data', (chunk) => {
    buffered += chunk
    if (Buffer.byteLength(buffered) > MAX_ACK_BYTES) {
      state.rejectPending?.(
        new VerifiedManagedExecutableAuthorityChannelError(
          'MANAGED_EXECUTABLE_AUTHORITY_ACK_INVALID',
          'Sidecar authority acknowledgement exceeded its bound'
        )
      )
      acknowledgement.destroy()
      return
    }
    while (true) {
      const newline = buffered.indexOf('\n')
      if (newline < 0) return
      const line = buffered.slice(0, newline)
      buffered = buffered.slice(newline + 1)
      if (state.pending === null) continue
      const pending = state.pending
      try {
        parseAck(line, pending)
        state.resolvePending()
      } catch (error) {
        state.rejectPending(error)
      }
    }
  })
  const reject = () => {
    state.rejectPending?.(acknowledgementFailure(
      state,
      'Sidecar authority channel closed without acknowledgement'
    ))
  }
  acknowledgement.once('error', reject)
  acknowledgement.once('end', reject)
}

async function sendFrame(state, frame) {
  if (state.pending !== null || !state.authorityInput || state.authorityInput.destroyed) {
    fail('MANAGED_EXECUTABLE_AUTHORITY_CHANNEL_BUSY', 'Authority channel is not writable')
  }
  const encoded = encodeFrame(frame)
  const expected = Object.freeze({
    kind: frame.kind,
    sequence: frame.sequence,
    frameDigest: encoded.digest
  })
  const acknowledgement = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      state.rejectPending?.(
        new VerifiedManagedExecutableAuthorityChannelError(
          'MANAGED_EXECUTABLE_AUTHORITY_ACK_TIMEOUT',
          'Sidecar authority acknowledgement timed out'
        )
      )
    }, state.timeoutMs)
    timer.unref?.()
    state.pending = expected
    state.resolvePending = () => {
      clearTimeout(timer)
      state.pending = null
      state.resolvePending = null
      state.rejectPending = null
      resolve()
    }
    state.rejectPending = (error) => {
      clearTimeout(timer)
      state.pending = null
      state.resolvePending = null
      state.rejectPending = null
      reject(error)
    }
  })
  await new Promise((resolve, reject) => {
    state.authorityInput.write(encoded.packet, (error) => {
      encoded.packet.fill(0)
      if (error) reject(error)
      else resolve()
    })
  }).catch(() => {
    state.rejectPending?.(
      new VerifiedManagedExecutableAuthorityChannelError(
        'MANAGED_EXECUTABLE_AUTHORITY_CHANNEL_CLOSED',
        'Sidecar authority channel could not write a frame'
      )
    )
  })
  await acknowledgement
}

export function createVerifiedManagedExecutableAuthorityChannel(options) {
  validateOptions(options)
  const state = {
    runtimeManifestDigest: options.runtimeManifestDigest,
    sourceLockDigest: options.sourceLockDigest,
    generation: options.generation,
    timeoutMs: options.timeoutMs,
    now: options.now,
    status: 'issued',
    nextSequence: 1,
    child: null,
    authorityInput: null,
    acknowledgement: null,
    pending: null,
    resolvePending: null,
    rejectPending: null,
    diagnosticBuffer: '',
    diagnosticCode: null
  }
  const channel = Object.freeze({
    schemaVersion: 1,
    get status() {
      return state.status
    },
    async launch(input) {
      if (state.status !== 'issued') {
        fail('MANAGED_EXECUTABLE_AUTHORITY_REPLAY', 'Authority channel has already launched')
      }
      const env = validateLaunchInput(input)
      state.status = 'launching'
      let child
      try {
        child = spawn(input.command, input.args, {
          cwd: input.cwd,
          env,
          detached: input.detached,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe'],
          windowsHide: true
        })
        state.child = child
        child.stderr.on('data', (chunk) => captureStableDiagnostic(state, chunk))
        state.authorityInput = child.stdio[6]
        state.acknowledgement = child.stdio[7]
        if (!state.authorityInput || !state.acknowledgement || !child.stdio[3] || !child.stdio[4] || !child.stdio[5]) {
          fail('MANAGED_EXECUTABLE_AUTHORITY_LAUNCH_FAILED', 'Sidecar inherited pipes are unavailable')
        }
        createAckReader(state, state.acknowledgement)
        child.once('error', () => state.rejectPending?.(
          new VerifiedManagedExecutableAuthorityChannelError(
            'MANAGED_EXECUTABLE_AUTHORITY_LAUNCH_FAILED',
            'Sidecar launch failed before authority acknowledgement'
          )
        ))
        child.once('exit', () => state.rejectPending?.(
          acknowledgementFailure(state, 'Sidecar exited before authority acknowledgement')
        ))
        const launchFrame = Buffer.from(input.launchFrame)
        const guardSecret = Buffer.from(input.guardSecret)
        child.stdio[3].end(launchFrame, () => launchFrame.fill(0))
        child.stdio[5].end(guardSecret, () => guardSecret.fill(0))
        const sequence = state.nextSequence
        state.nextSequence += 1
        await sendFrame(state, {
          schemaVersion: 1,
          kind: 'configure',
          sequence,
          generation: state.generation,
          runtimeManifestDigest: state.runtimeManifestDigest,
          sourceLockDigest: state.sourceLockDigest
        })
        state.diagnosticBuffer = ''
        state.status = 'acknowledged'
        return publicLaunch(child)
      } catch (error) {
        state.status = 'failed'
        state.authorityInput?.destroy()
        state.acknowledgement?.destroy()
        if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
        if (error instanceof VerifiedManagedExecutableAuthorityChannelError) throw error
        throw new VerifiedManagedExecutableAuthorityChannelError(
          'MANAGED_EXECUTABLE_AUTHORITY_LAUNCH_FAILED',
          'Sidecar launch failed closed'
        )
      }
    },
    async install(receipt) {
      if (state.status !== 'acknowledged') {
        fail('MANAGED_EXECUTABLE_AUTHORITY_CHANNEL_CLOSED', 'Authority channel is not ready')
      }
      const authority = consumeVerifiedManagedExecutableAuthorityReceipt(
        receipt,
        {
          runtimeManifestDigest: state.runtimeManifestDigest,
          sourceLockDigest: state.sourceLockDigest,
          generation: state.generation
        },
        { now: state.now }
      )
      const sequence = state.nextSequence
      state.nextSequence += 1
      await sendFrame(state, {
        schemaVersion: 1,
        kind: 'authority',
        sequence,
        authority
      })
      return Object.freeze({
        schemaVersion: 1,
        status: 'acknowledged',
        cliId: receipt.cliId,
        authorityDigest: receipt.authorityDigest
      })
    },
    async close() {
      if (state.status === 'closed') return false
      state.status = 'closed'
      state.rejectPending?.(
        new VerifiedManagedExecutableAuthorityChannelError(
          'MANAGED_EXECUTABLE_AUTHORITY_CHANNEL_CLOSED',
          'Authority channel closed'
        )
      )
      state.authorityInput?.end()
      state.acknowledgement?.destroy()
      const control = state.child?.stdio?.[4]
      if (control && !control.destroyed && !control.writableEnded) control.end()
      return true
    }
  })
  CHANNELS.set(channel, state)
  return channel
}
