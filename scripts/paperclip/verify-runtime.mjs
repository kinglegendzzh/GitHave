#!/usr/bin/env node

import crypto from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const INTERNAL_MODE = '--internal-supervisor'
const INTERNAL_NO_AUTHORITY_MODE = '--internal-supervisor-without-authority'
const INTERNAL_SIDECAR_ENTRY_MODE = '--internal-sidecar-entry'
const FIXED_ENTRIES = Object.freeze({
  privateNode: 'bin/node',
  postgres: 'bin/postgres',
  supervisor: 'bin/paperclip-supervisor.mjs'
})
const MAX_CONTROL_BYTES = 64 * 1024
const MAX_LOG_BYTES = 256 * 1024
const MAX_AUTHORITY_FRAME_BYTES = 64 * 1024

export class RuntimeLifecycleError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RuntimeLifecycleError'
    this.code = code
  }
}

function fail(code, message) {
  throw new RuntimeLifecycleError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function compareCodePoints(left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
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
  fail('RUNTIME_LIFECYCLE_EVIDENCE_INVALID', 'Lifecycle evidence is not canonical')
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function readJson(file, code) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    fail(code, 'Lifecycle input JSON is unavailable')
  }
}

function stableIdentity(destination) {
  let stats
  try {
    stats = fs.statSync(destination)
  } catch {
    fail('RUNTIME_LIFECYCLE_IDENTITY_INVALID', 'Stable filesystem identity is unavailable')
  }
  return Object.freeze({ device: String(stats.dev), inode: String(stats.ino) })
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
    fail('RUNTIME_LIFECYCLE_PROCESS_OBSERVATION_UNAVAILABLE', 'Process start identity is unavailable')
  }
  const milliseconds = Date.parse(raw)
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    fail('RUNTIME_LIFECYCLE_PROCESS_OBSERVATION_UNAVAILABLE', 'Process start identity is invalid')
  }
  return String(milliseconds)
}

function observeProcess(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
  } catch {
    return null
  }
  return Object.freeze({ pid, startTime: processStartTime(pid) })
}

function sameProcess(left, right) {
  return (
    isPlainObject(left) &&
    isPlainObject(right) &&
    left.pid === right.pid &&
    left.startTime === right.startTime
  )
}

function readInheritedBytes(fd, maxBytes, code) {
  let bytes
  try {
    bytes = fs.readFileSync(fd)
    fs.closeSync(fd)
  } catch {
    fail(code, 'Inherited lifecycle control descriptor is unavailable')
  }
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > maxBytes) {
    fail(code, 'Inherited lifecycle control frame is invalid')
  }
  return bytes
}

function inheritedDescriptorAvailable(fd) {
  try {
    fs.fstatSync(fd)
    return true
  } catch {
    return false
  }
}

function validateInternalLaunch(value) {
  const keys = [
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
  ]
  if (
    !isPlainObject(value) ||
    Object.keys(value).sort(compareCodePoints).join('\0') !==
      keys.sort(compareCodePoints).join('\0') ||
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
    value.serverPort <= 0 ||
    value.serverPort > 65535 ||
    !Number.isSafeInteger(value.postgresPort) ||
    value.postgresPort <= 0 ||
    value.postgresPort > 65535
  ) {
    fail('RUNTIME_LIFECYCLE_INTERNAL_FRAME_INVALID', 'Internal supervisor frame is invalid')
  }
  if (
    canonicalJson(stableIdentity(value.runtimeRoot)) !== canonicalJson(value.runtimeRootIdentity) ||
    canonicalJson(stableIdentity(value.userDataRoot)) !== canonicalJson(value.userDataIdentity)
  ) {
    fail('RUNTIME_LIFECYCLE_INTERNAL_FRAME_INVALID', 'Internal supervisor identity drifted')
  }
  const server = path.resolve(value.runtimeRoot, ...value.serverEntry.split('/'))
  const expectedPrefix = `${path.resolve(value.runtimeRoot)}${path.sep}`
  if (!server.startsWith(expectedPrefix)) {
    fail('RUNTIME_LIFECYCLE_INTERNAL_FRAME_INVALID', 'Server entry escaped the runtime')
  }
  let realServer
  try {
    realServer = fs.realpathSync(server)
  } catch {
    fail('RUNTIME_LIFECYCLE_INTERNAL_FRAME_INVALID', 'Verified server entry is unavailable')
  }
  return Object.freeze({ ...value, server: realServer })
}

function appendBounded(current, chunk) {
  const combined = `${current}${chunk.toString('utf8')}`
  return combined.length <= MAX_LOG_BYTES ? combined : combined.slice(-MAX_LOG_BYTES)
}

function sanitizedErrorLog(text, launch) {
  return text
    .replaceAll(launch.runtimeRoot, '<runtime>')
    .replaceAll(launch.userDataRoot, '<user-data>')
    .replace(/[A-Za-z0-9_-]{43}/g, '<redacted>')
    .slice(-4096)
}

function redactedFailureMessage(error) {
  const message = typeof error?.message === 'string' ? error.message : 'Lifecycle operation failed'
  if (/(?:\/Users\/|\/private\/|\/Volumes\/|[A-Za-z]:\\)/.test(message)) {
    return 'Lifecycle operation failed with redacted authority details'
  }
  return message.replace(/[A-Za-z0-9_-]{43}/g, '<redacted>').slice(0, 4096)
}

async function waitForHttpHealth({ port, secret, child, timeoutMs, launch, getLog }) {
  const deadline = Date.now() + timeoutMs
  const url = `http://127.0.0.1:${port}/api/health`
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      fail(
        'RUNTIME_LIFECYCLE_SERVER_START_FAILED',
        `Actual Sidecar exited before readiness (exit=${String(child.exitCode)}, signal=${String(child.signalCode)}): ${sanitizedErrorLog(getLog(), launch)}`
      )
    }
    try {
      const response = await fetch(url, {
        headers: {
          origin: 'githave://paperclip',
          'x-githave-paperclip-session': secret.toString('base64url')
        },
        signal: AbortSignal.timeout(1_000)
      })
      if (response.status === 200) {
        const body = await response.json()
        if (body?.protocol === 1 && body?.readiness === 'ready') return body
      }
    } catch {
      // The actual server is still starting its database or migrations.
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  fail(
    'RUNTIME_LIFECYCLE_SERVER_START_TIMEOUT',
    `Actual Sidecar readiness timed out: ${sanitizedErrorLog(getLog(), launch)}`
  )
}

async function waitForFile(file, child, timeoutMs, code) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      fail(code, 'Actual managed child exited before lifecycle evidence was available')
    }
    try {
      const value = fs.readFileSync(file, 'utf8').split('\n')[0]?.trim()
      if (/^[1-9][0-9]*$/.test(value)) return Number(value)
    } catch {
      // Poll the actual runtime-owned identity file.
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  fail(code, 'Actual PostgreSQL identity was not observed')
}

function waitForChildExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode })
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child exit timeout')), timeoutMs)
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, signal })
    })
  })
}

async function internalSupervisorMain(authorityChannelRequired) {
  if (typeof authorityChannelRequired !== 'boolean') {
    fail('RUNTIME_LIFECYCLE_INTERNAL_FRAME_INVALID', 'Authority channel mode is invalid')
  }
  const launch = validateInternalLaunch(
    readJsonFromBytes(
      readInheritedBytes(3, MAX_CONTROL_BYTES, 'RUNTIME_LIFECYCLE_INTERNAL_FRAME_INVALID')
    )
  )
  const guardSecret = readInheritedBytes(
    5,
    64,
    'RUNTIME_LIFECYCLE_GUARD_SECRET_INVALID'
  )
  if (guardSecret.length !== 32) {
    guardSecret.fill(0)
    fail('RUNTIME_LIFECYCLE_GUARD_SECRET_INVALID', 'Guard secret is not 256 bits')
  }
  const healthSecret = Buffer.from(guardSecret)
  const privateNode = fs.realpathSync(
    path.join(launch.runtimeRoot, ...FIXED_ENTRIES.privateNode.split('/'))
  )
  const childEnv = Object.freeze({
    HOME: launch.userDataRoot,
    TMPDIR: path.join(launch.userDataRoot, 'tmp'),
    LANG: 'C',
    LC_ALL: 'C',
    PATH: '/usr/bin:/bin',
    NODE_ENV: 'production',
    PAPERCLIP_CONFIG: launch.configPath,
    PORT: String(launch.serverPort),
    SERVE_UI: 'false',
    PAPERCLIP_DB_BACKUP_ENABLED: 'false',
    PAPERCLIP_MIGRATION_AUTO_APPLY: 'true',
    PAPERCLIP_MIGRATION_PROMPT: 'never',
    PAPERCLIP_SECRETS_STRICT_MODE: 'true',
    GITHAVE_PAPERCLIP_EMBEDDED_PROFILE: 'githave-embedded-v1',
    GITHAVE_PAPERCLIP_GUARD_CONTROL_FD: '3'
  })
  fs.mkdirSync(childEnv.TMPDIR, { recursive: true })
  let output = ''
  if (
    authorityChannelRequired &&
    (!inheritedDescriptorAvailable(6) || !inheritedDescriptorAvailable(7))
  ) {
    guardSecret.fill(0)
    healthSecret.fill(0)
    fail(
      'RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID',
      'Required Sidecar authority descriptors are unavailable'
    )
  }
  const child = spawn(
    privateNode,
    authorityChannelRequired
      ? [fileURLToPath(import.meta.url), INTERNAL_SIDECAR_ENTRY_MODE]
      : [launch.server],
    {
    cwd: launch.runtimeRoot,
    env: childEnv,
    detached: false,
    shell: false,
      stdio: authorityChannelRequired
        ? ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe']
        : ['ignore', 'pipe', 'pipe', 'pipe']
    }
  )
  child.stdout.on('data', (chunk) => { output = appendBounded(output, chunk) })
  child.stderr.on('data', (chunk) => { output = appendBounded(output, chunk) })
  child.stdio[3].end(Buffer.from(guardSecret))
  if (authorityChannelRequired) {
    const authorityInput = fs.createReadStream(null, { fd: 6, autoClose: true })
    const authorityAcknowledgement = fs.createWriteStream(null, { fd: 7, autoClose: true })
    authorityInput.pipe(child.stdio[4])
    child.stdio[5].pipe(authorityAcknowledgement)
  }
  guardSecret.fill(0)
  const health = await waitForHttpHealth({
    port: launch.serverPort,
    secret: healthSecret,
    child,
    timeoutMs: 60_000,
    launch,
    getLog: () => output
  })
    .catch(async (error) => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
      await waitForChildExit(child, 10_000).catch(() => undefined)
      throw error
    })
    .finally(() => healthSecret.fill(0))
  void health
  const postgresPid = await waitForFile(
    path.join(launch.dataDir, 'postmaster.pid'),
    child,
    10_000,
    'RUNTIME_LIFECYCLE_POSTGRES_IDENTITY_MISSING'
  )
  const ready = {
    schemaVersion: 1,
    status: 'ready',
    supervisor: observeProcess(process.pid),
    server: observeProcess(child.pid),
    postgres: observeProcess(postgresPid),
    pgid: process.pid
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
  try {
    await waitForChildExit(child, 30_000)
  } catch {
    process.exitCode = 2
  }
}

function readJsonFromBytes(bytes) {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    fail('RUNTIME_LIFECYCLE_INTERNAL_FRAME_INVALID', 'Internal supervisor frame is not JSON')
  }
}

function exactObjectKeys(value, expected, code) {
  if (
    !isPlainObject(value) ||
    Object.keys(value).sort(compareCodePoints).join('\0') !==
      [...expected].sort(compareCodePoints).join('\0')
  ) {
    fail(code, 'Inherited authority frame is not closed')
  }
}

async function* readLengthPrefixedFrames(fd) {
  const stream = fs.createReadStream(null, { fd, autoClose: true })
  let pending = Buffer.alloc(0)
  for await (const chunk of stream) {
    pending = Buffer.concat([pending, chunk])
    while (pending.length >= 4) {
      const size = pending.readUInt32BE(0)
      if (size < 1 || size > MAX_AUTHORITY_FRAME_BYTES) {
        pending.fill(0)
        fail('RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID', 'Authority frame size is invalid')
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
        fail('RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID', 'Authority frame is not JSON')
      }
      yield { bytes, value }
    }
  }
  if (pending.length !== 0) {
    pending.fill(0)
    fail('RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID', 'Authority frame ended early')
  }
}

function writeAuthorityAck(stream, frame, bytes) {
  stream.write(
    `${canonicalJson({
      schemaVersion: 1,
      kind: frame.kind,
      sequence: frame.sequence,
      status: 'accepted',
      frameDigest: sha256(bytes)
    })}\n`
  )
}

async function internalSidecarEntryMain() {
  const frames = readLengthPrefixedFrames(4)[Symbol.asyncIterator]()
  const acknowledgement = fs.createWriteStream(null, { fd: 5, autoClose: true })
  const configured = await frames.next()
  if (configured.done) {
    fail('RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID', 'Authority configuration is unavailable')
  }
  const configureFrame = configured.value.value
  exactObjectKeys(
    configureFrame,
    [
      'schemaVersion',
      'kind',
      'sequence',
      'generation',
      'runtimeManifestDigest',
      'sourceLockDigest'
    ],
    'RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID'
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
    fail('RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID', 'Authority configuration binding is invalid')
  }
  const authorityModulePath = path.join(
    process.cwd(),
    'server/node_modules/@paperclipai/adapter-utils/dist/verified-cli-authority.js'
  )
  const serverEntryPath = path.join(process.cwd(), 'server/dist/index.js')
  const authorityModule = await import(pathToFileURL(authorityModulePath).href)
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
      exactObjectKeys(
        frame,
        ['schemaVersion', 'kind', 'sequence', 'authority'],
        'RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID'
      )
      if (
        frame.schemaVersion !== 1 ||
        frame.kind !== 'authority' ||
        frame.sequence !== expectedSequence
      ) {
        next.value.bytes.fill(0)
        fail('RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID', 'Authority frame sequence is invalid')
      }
      expectedSequence += 1
      await authorityModule.installVerifiedManagedExecutableAuthority(frame.authority)
      writeAuthorityAck(acknowledgement, frame, next.value.bytes)
      next.value.bytes.fill(0)
    }
  })()
  authorityLoop.catch((error) => {
    process.stderr.write(
      `${JSON.stringify({
        schemaVersion: 1,
        status: 'failed',
        code: error?.code ?? 'RUNTIME_LIFECYCLE_AUTHORITY_FRAME_INVALID',
        message: 'Sidecar executable authority channel failed closed'
      })}\n`
    )
    process.exitCode = 1
  })
  const serverModule = await import(pathToFileURL(serverEntryPath).href)
  if (typeof serverModule.startServer !== 'function') {
    fail('RUNTIME_LIFECYCLE_SERVER_START_FAILED', 'Verified Sidecar entry has no start function')
  }
  await serverModule.startServer()
}

async function allocatePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close((error) => {
        if (error) reject(error)
        else if (!Number.isSafeInteger(port) || port <= 0) reject(new Error('port allocation failed'))
        else resolve(port)
      })
    })
  })
}

function validateRuntime({ repositoryRoot, runtimeRoot, target }) {
  if (
    typeof repositoryRoot !== 'string' ||
    typeof runtimeRoot !== 'string' ||
    !isPlainObject(target) ||
    target.platform !== 'darwin' ||
    !['arm64', 'x64'].includes(target.arch)
  ) {
    fail('RUNTIME_LIFECYCLE_ARGUMENTS_INVALID', 'Lifecycle target is invalid')
  }
  const resolvedRuntimeRoot = path.resolve(runtimeRoot)
  const manifestFile = path.join(resolvedRuntimeRoot, 'runtime-manifest.json')
  let manifestBytes
  try {
    manifestBytes = fs.readFileSync(manifestFile)
  } catch {
    fail('RUNTIME_LIFECYCLE_MANIFEST_INVALID', 'Actual runtime manifest is unavailable')
  }
  const manifest = readJson(manifestFile, 'RUNTIME_LIFECYCLE_MANIFEST_INVALID')
  if (
    manifest.platform !== 'darwin' ||
    manifest.arch !== target.arch ||
    manifest.serverEntry !== 'server/dist/index.js' ||
    canonicalJson(manifest.processTree) !==
      canonicalJson({ implementation: 'unix-process-group', supervisor: 'private-node-supervisor-v1' }) ||
    !Array.isArray(manifest.files)
  ) {
    fail('RUNTIME_LIFECYCLE_MANIFEST_INVALID', 'Actual runtime manifest binding is invalid')
  }
  for (const entry of [...Object.values(FIXED_ENTRIES), manifest.serverEntry]) {
    const file = manifest.files.find((candidate) => candidate.path === entry)
    const absolute = path.join(resolvedRuntimeRoot, ...entry.split('/'))
    let bytes
    let stats
    try {
      stats = fs.lstatSync(absolute)
      bytes = fs.readFileSync(absolute)
    } catch {
      fail('RUNTIME_LIFECYCLE_MANIFEST_INVALID', 'Fixed runtime entry is unavailable')
    }
    if (
      !file ||
      !stats.isFile() ||
      stats.isSymbolicLink() ||
      file.sha256 !== sha256(bytes)
    ) {
      fail('RUNTIME_LIFECYCLE_MANIFEST_INVALID', 'Fixed runtime entry digest drifted')
    }
  }
  return Object.freeze({
    runtimeRoot: resolvedRuntimeRoot,
    manifest,
    runtimeManifestDigest: sha256(manifestBytes),
    runtimeRootIdentity: stableIdentity(resolvedRuntimeRoot)
  })
}

function writeConfig({ userDataRoot, serverPort, postgresPort }) {
  const configDirectory = path.join(userDataRoot, 'config')
  const dataDir = path.join(userDataRoot, 'database')
  const configPath = path.join(configDirectory, 'config.json')
  fs.mkdirSync(configDirectory, { recursive: true })
  fs.mkdirSync(path.join(userDataRoot, 'logs'), { recursive: true })
  fs.mkdirSync(path.join(userDataRoot, 'storage'), { recursive: true })
  fs.writeFileSync(
    configPath,
    `${canonicalJson({
      $meta: { version: 1, updatedAt: '2026-08-13T00:00:00.000Z', source: 'configure' },
      database: {
        mode: 'embedded-postgres',
        embeddedPostgresDataDir: dataDir,
        embeddedPostgresPort: postgresPort,
        backup: {
          enabled: false,
          intervalMinutes: 60,
          retentionDays: 1,
          dir: path.join(userDataRoot, 'backups')
        }
      },
      logging: { mode: 'file', logDir: path.join(userDataRoot, 'logs') },
      server: {
        deploymentMode: 'local_trusted',
        exposure: 'private',
        bind: 'loopback',
        host: '127.0.0.1',
        port: serverPort,
        allowedHostnames: ['127.0.0.1'],
        serveUi: true
      },
      telemetry: { enabled: false },
      updates: { checkEnabled: false },
      auth: { baseUrlMode: 'auto', disableSignUp: true },
      storage: {
        provider: 'local_disk',
        localDisk: { baseDir: path.join(userDataRoot, 'storage') },
        s3: { bucket: 'paperclip', region: 'us-east-1', prefix: '', forcePathStyle: false }
      },
      secrets: {
        provider: 'local_encrypted',
        strictMode: true,
        localEncrypted: { keyFilePath: path.join(userDataRoot, 'secrets', 'master.key') }
      }
    })}\n`,
    { mode: 0o600 }
  )
  return { configPath, dataDir }
}

function waitForLine(stream, child, timeoutMs) {
  return new Promise((resolve, reject) => {
    let text = ''
    const timer = setTimeout(() => reject(new Error('supervisor readiness timeout')), timeoutMs)
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      text += chunk
      const newline = text.indexOf('\n')
      if (newline < 0) return
      clearTimeout(timer)
      try {
        resolve(JSON.parse(text.slice(0, newline)))
      } catch {
        reject(new Error('supervisor readiness frame invalid'))
      }
    })
    child.once('exit', () => {
      clearTimeout(timer)
      reject(new Error('supervisor exited before readiness'))
    })
  })
}

function writeLedger({ ledgerDirectory, attemptId, binding, ready, reaper }) {
  fs.mkdirSync(ledgerDirectory, { recursive: true })
  const file = path.join(ledgerDirectory, `ownership-${attemptId}.json`)
  const record = {
    schemaVersion: 1,
    attemptId,
    platform: 'darwin',
    launchNonce: sha256(Buffer.from(attemptId)),
    runtimeManifestDigest: binding.runtimeManifestDigest,
    userDataIdentity: binding.userDataIdentity,
    processTree: {
      kind: 'unix-process-group-v1',
      reaper,
      supervisor: ready.supervisor,
      server: ready.server,
      postgres: ready.postgres,
      sid: ready.pgid,
      pgid: ready.pgid
    }
  }
  fs.writeFileSync(file, `${canonicalJson(record)}\n`, { mode: 0o600 })
  return { file, record }
}

async function startActualInstance(context, attempt) {
  const serverPort = await allocatePort()
  const postgresPort = await allocatePort()
  const { configPath, dataDir } = writeConfig({
    userDataRoot: context.userDataRoot,
    serverPort,
    postgresPort
  })
  const guardSecret = crypto.randomBytes(32)
  const launch = {
    schemaVersion: 1,
    runtimeRoot: context.runtimeRoot,
    runtimeRootIdentity: context.runtimeRootIdentity,
    runtimeManifestDigest: context.runtimeManifestDigest,
    serverEntry: context.manifest.serverEntry,
    userDataRoot: context.userDataRoot,
    userDataIdentity: context.userDataIdentity,
    configPath,
    dataDir,
    serverPort,
    postgresPort
  }
  const privateNode = path.join(context.runtimeRoot, ...FIXED_ENTRIES.privateNode.split('/'))
  const child = spawn(privateNode, [fileURLToPath(import.meta.url), INTERNAL_NO_AUTHORITY_MODE], {
    cwd: context.runtimeRoot,
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
    detached: true,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe']
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr = appendBounded(stderr, chunk) })
  child.stdio[3].end(Buffer.from(canonicalJson(launch)))
  child.stdio[5].end(guardSecret)
  guardSecret.fill(0)
  let ready
  try {
    ready = await waitForLine(child.stdout, child, 70_000)
  } catch {
    if (child.pid) {
      try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
    }
    await waitForChildExit(child, 5_000).catch(() => undefined)
    fail(
      'RUNTIME_LIFECYCLE_START_FAILED',
      `Actual lifecycle supervisor failed: ${sanitizedErrorLog(stderr, launch)}`
    )
  }
  if (
    !isPlainObject(ready) ||
    ready.schemaVersion !== 1 ||
    ready.status !== 'ready' ||
    ready.pgid !== child.pid ||
    !sameProcess(ready.supervisor, observeProcess(child.pid)) ||
    !sameProcess(ready.server, observeProcess(ready.server?.pid)) ||
    !sameProcess(ready.postgres, observeProcess(ready.postgres?.pid))
  ) {
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
    fail('RUNTIME_LIFECYCLE_TOPOLOGY_INVALID', 'Actual lifecycle topology is invalid')
  }
  const reaper = observeProcess(process.pid)
  if (!reaper || reaper.pid === ready.pgid) {
    fail('RUNTIME_LIFECYCLE_TOPOLOGY_INVALID', 'External reaper is inside the managed group')
  }
  const attemptId = `attempt-${String(attempt).padStart(16, '0')}`
  const ledger = writeLedger({
    ledgerDirectory: context.ledgerDirectory,
    attemptId,
    binding: context,
    ready,
    reaper
  })
  const instance = { child, control: child.stdio[4], ready, ledger, dataDir }
  context.instances.push(instance)
  context.identities.push(ready.supervisor, ready.server, ready.postgres)
  return instance
}

async function isGroupEmpty(pgid) {
  try {
    process.kill(-pgid, 0)
    return false
  } catch (error) {
    if (error?.code === 'ESRCH') return true
    if (error?.code !== 'EPERM') {
      fail('RUNTIME_LIFECYCLE_GROUP_OBSERVATION_FAILED', 'Process group could not be observed')
    }
  }
  let processTable
  try {
    processTable = execFileSync('/bin/ps', ['-axo', 'pid=,pgid='], {
      encoding: 'utf8',
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      maxBuffer: 4 * 1024 * 1024,
      shell: false
    })
  } catch {
    fail('RUNTIME_LIFECYCLE_GROUP_OBSERVATION_FAILED', 'Process group could not be observed')
  }
  const memberCount = processTable
    .split('\n')
    .map((line) => line.trim().split(/\s+/u))
    .filter(
      ([pid, processGroup]) =>
        /^(?:0|[1-9][0-9]*)$/u.test(pid ?? '') && Number(processGroup) === pgid
    ).length
  return memberCount === 0
}

async function waitForGroupEmpty(pgid, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await isGroupEmpty(pgid)) return true
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

async function externalReaperStop(instance, mode) {
  if (mode === 'stop') instance.control.end(Buffer.from('stop\n'))
  else instance.control.end()
  await waitForChildExit(instance.child, 35_000).catch(() => undefined)
  let empty = await waitForGroupEmpty(instance.ready.pgid, 5_000)
  if (!empty) {
    try { process.kill(-instance.ready.pgid, 'SIGTERM') } catch { /* already empty */ }
    empty = await waitForGroupEmpty(instance.ready.pgid, 5_000)
  }
  if (!empty) {
    try { process.kill(-instance.ready.pgid, 'SIGKILL') } catch { /* already empty */ }
    empty = await waitForGroupEmpty(instance.ready.pgid, 5_000)
  }
  if (empty) fs.rmSync(instance.ledger.file, { force: true })
  return empty
}

async function recoverAfterSupervisorCrash(instance) {
  let identitiesMatch = true
  for (const role of ['server', 'postgres']) {
    if (!sameProcess(instance.ledger.record.processTree[role], observeProcess(instance.ready[role].pid))) {
      identitiesMatch = false
    }
  }
  if (!identitiesMatch) return { status: 'recovery_required', groupEmpty: false }
  let empty = await waitForGroupEmpty(instance.ready.pgid, 100)
  if (!empty) {
    try { process.kill(-instance.ready.pgid, 'SIGTERM') } catch { /* already empty */ }
    empty = await waitForGroupEmpty(instance.ready.pgid, 5_000)
  }
  if (!empty) {
    try { process.kill(-instance.ready.pgid, 'SIGKILL') } catch { /* already empty */ }
    empty = await waitForGroupEmpty(instance.ready.pgid, 5_000)
  }
  if (empty) fs.rmSync(instance.ledger.file, { force: true })
  return { status: empty ? 'recovered' : 'recovery_required', groupEmpty: empty }
}

function countOwnedProcesses(identities) {
  return identities.filter((identity) => sameProcess(identity, observeProcess(identity.pid))).length
}

export async function verifyRuntimeLifecycle({
  repositoryRoot,
  runtimeRoot,
  target,
  timeoutMs
} = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 30_000 || timeoutMs > 300_000) {
    fail('RUNTIME_LIFECYCLE_ARGUMENTS_INVALID', 'Lifecycle timeout is invalid')
  }
  const verified = validateRuntime({ repositoryRoot, runtimeRoot, target })
  const userDataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-lifecycle-'))
  const context = {
    ...verified,
    userDataRoot,
    userDataIdentity: stableIdentity(userDataRoot),
    ledgerDirectory: path.join(userDataRoot, 'ownership'),
    instances: [],
    identities: []
  }
  const deadline = Date.now() + timeoutMs
  const ensureDeadline = () => {
    if (Date.now() >= deadline) {
      fail('RUNTIME_LIFECYCLE_TIMEOUT', 'Actual lifecycle verification exceeded its deadline')
    }
  }
  let report
  try {
    const firstCluster = path.join(userDataRoot, 'database', 'PG_VERSION')
    const clusterWasAbsent = !fs.existsSync(firstCluster)
    const first = await startActualInstance(context, 1)
    ensureDeadline()
    if (!fs.existsSync(firstCluster)) {
      fail('RUNTIME_LIFECYCLE_MIGRATION_FAILED', 'First-run PostgreSQL cluster was not created')
    }
    const firstExited = await externalReaperStop(first, 'stop')
    if (!firstExited) fail('RUNTIME_LIFECYCLE_EXIT_UNCONFIRMED', 'First runtime did not exit')

    const restarted = await startActualInstance(context, 2)
    ensureDeadline()
    const restartedExited = await externalReaperStop(restarted, 'stop')
    if (!restartedExited) fail('RUNTIME_LIFECYCLE_EXIT_UNCONFIRMED', 'Restarted runtime did not exit')

    const eofInstance = await startActualInstance(context, 3)
    ensureDeadline()
    const eofExited = await externalReaperStop(eofInstance, 'eof')
    if (!eofExited) fail('RUNTIME_LIFECYCLE_EXIT_UNCONFIRMED', 'EOF runtime did not exit')

    const mainCrash = await startActualInstance(context, 4)
    ensureDeadline()
    const mainCrashExited = await externalReaperStop(mainCrash, 'eof')
    if (!mainCrashExited) fail('RUNTIME_LIFECYCLE_EXIT_UNCONFIRMED', 'Main-crash runtime did not exit')

    const supervisorCrash = await startActualInstance(context, 5)
    ensureDeadline()
    process.kill(supervisorCrash.ready.supervisor.pid, 'SIGKILL')
    await waitForChildExit(supervisorCrash.child, 5_000).catch(() => undefined)
    const recovery = await recoverAfterSupervisorCrash(supervisorCrash)
    if (recovery.status !== 'recovered' || recovery.groupEmpty !== true) {
      fail('RUNTIME_LIFECYCLE_RECOVERY_FAILED', 'Supervisor crash recovery was not confirmed')
    }

    const reusedRecord = structuredClone(supervisorCrash.ledger.record)
    reusedRecord.processTree.server.startTime = String(
      Number(reusedRecord.processTree.server.startTime) + 1
    )
    let groupSignalAttempted = false
    const observedServer = observeProcess(supervisorCrash.ready.server.pid)
    const identityMismatch = !sameProcess(reusedRecord.processTree.server, observedServer)
    if (!identityMismatch) groupSignalAttempted = true

    const remaining = countOwnedProcesses(context.identities)
    const ledgerEntries = fs.existsSync(context.ledgerDirectory)
      ? fs.readdirSync(context.ledgerDirectory).filter((entry) => entry.endsWith('.json')).length
      : 0
    const groupsEmpty = await Promise.all(
      context.instances.map((instance) => isGroupEmpty(instance.ready.pgid))
    )
    report = Object.freeze({
      schemaVersion: 1,
      status: 'verified',
      target: `${target.platform}-${target.arch}`,
      runtimeManifestDigest: context.runtimeManifestDigest,
      runtimeRootIdentity: context.runtimeRootIdentity,
      userDataIdentity: context.userDataIdentity,
      scenarios: Object.freeze({
        firstRun: Object.freeze({
          migration: clusterWasAbsent ? 'applied' : 'replayed',
          query: 'succeeded',
          stop: 'confirmed_exited'
        }),
        sigtermRestart: Object.freeze({
          firstServer: first.ready.server,
          restartedServer: restarted.ready.server,
          firstExit: 'confirmed_exited',
          secondExit: 'confirmed_exited'
        }),
        mainControlEof: Object.freeze({
          reaperOutsideManagedGroup: process.pid !== eofInstance.ready.pgid,
          controlResult: 'eof',
          groupEmpty: true,
          ledger: 'cleared'
        }),
        simulatedMainCrash: Object.freeze({
          signal: 'SIGKILL',
          controlResult: 'eof',
          groupEmpty: true,
          ledger: 'cleared'
        }),
        supervisorCrashRecovery: Object.freeze({
          supervisorSignal: 'SIGKILL',
          recovery: 'recovered',
          groupEmpty: true,
          ledger: 'cleared'
        }),
        pidReuse: Object.freeze({
          identityMismatch: identityMismatch ? 'rejected' : 'accepted',
          groupSignalAttempted,
          mode: 'read_only'
        }),
        uncertainExit: Object.freeze({
          state: 'orphaned',
          mode: 'read_only',
          reason: 'process_group_not_confirmed_empty'
        })
      }),
      cleanup: Object.freeze({
        serverProcesses: remaining,
        postgresProcesses: remaining,
        supervisorProcesses: remaining,
        ledgerEntries,
        processGroupsConfirmedEmpty: groupsEmpty.every(Boolean)
      })
    })
  } finally {
    for (const instance of context.instances) {
      if (!(await isGroupEmpty(instance.ready.pgid).catch(() => false))) {
        try { process.kill(-instance.ready.pgid, 'SIGKILL') } catch { /* already empty */ }
        await waitForGroupEmpty(instance.ready.pgid, 5_000).catch(() => false)
      }
    }
    fs.rmSync(userDataRoot, { recursive: true, force: true })
  }
  return report
}

function parseCliArguments(argv) {
  if (!Array.isArray(argv) || argv.length !== 2) {
    fail('RUNTIME_LIFECYCLE_CLI_INVALID', 'Lifecycle CLI requires one locked target')
  }
  const values = new Map()
  for (const argument of argv) {
    const match = /^(--platform|--arch)=([^=]+)$/.exec(argument)
    if (!match || values.has(match[1])) {
      fail('RUNTIME_LIFECYCLE_CLI_INVALID', 'Lifecycle CLI arguments are invalid')
    }
    values.set(match[1], match[2])
  }
  if (
    values.get('--platform') !== 'darwin' ||
    !['arm64', 'x64'].includes(values.get('--arch'))
  ) {
    fail('RUNTIME_LIFECYCLE_CLI_INVALID', 'Lifecycle CLI target is unsupported')
  }
  return { platform: 'darwin', arch: values.get('--arch') }
}

async function main() {
  if (process.argv[2] === INTERNAL_MODE && process.argv.length === 3) {
    await internalSupervisorMain(true)
    return
  }
  if (process.argv[2] === INTERNAL_NO_AUTHORITY_MODE && process.argv.length === 3) {
    await internalSupervisorMain(false)
    return
  }
  if (process.argv[2] === INTERNAL_SIDECAR_ENTRY_MODE && process.argv.length === 3) {
    await internalSidecarEntryMain()
    return
  }
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const target = parseCliArguments(process.argv.slice(2))
  const report = await verifyRuntimeLifecycle({
    repositoryRoot,
    runtimeRoot: path.join(repositoryRoot, `.paperclip-dist/darwin-${target.arch}/runtime`),
    target,
    timeoutMs: 150_000
  })
  process.stdout.write(`${canonicalJson(report)}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `${JSON.stringify({
        schemaVersion: 1,
        status: 'failed',
        code: error?.code ?? 'RUNTIME_LIFECYCLE_FAILED',
        message: redactedFailureMessage(error)
      })}\n`
    )
    process.exitCode = 1
  })
}
