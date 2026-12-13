import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

import {
  readProcessOwnershipLedger,
  recoverOwnedProcessTree,
  removeProcessOwnershipLedger,
  writeProcessOwnershipLedger
} from './ProcessOwnershipLedger.js'
import { isVerifiedRuntimeReceipt } from './runtimeManifest.js'
import { createVerifiedManagedExecutableAuthorityChannel } from './VerifiedManagedExecutableAuthorityChannel.js'
import {
  provisionProductionManagedCliAuthorities,
  releaseProductionManagedCliAuthorities
} from './agentCliCompatibilityLock.js'

const SECRETS = new WeakMap()
const NATIVE_UI_SESSION_BINDINGS = new WeakMap()
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const DIAGNOSTIC_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,127}$/u
const ID_PATTERN = /^[a-z][a-z0-9-]{15,63}$/u
const MAX_OUTPUT_BYTES = 256 * 1024
const MANAGED_SIDECAR_ORIGIN = 'githave://paperclip'
const RECEIPT_BINDING_FIELDS = Object.freeze([
  'schemaVersion',
  'platform',
  'arch',
  'runtimeManifestDigest',
  'runtimeFilesDigest',
  'sourceLockDigest',
  'runtimeInputLockDigest',
  'operationCatalogDigest'
])

export class PackagedRuntimeManagerDriverError extends Error {
  constructor(code, message, diagnosticCode = null) {
    super(message)
    this.name = 'PackagedRuntimeManagerDriverError'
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
  throw new PackagedRuntimeManagerDriverError(code, message)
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
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sameRuntimeReceiptBinding(expected, actual) {
  return (
    isVerifiedRuntimeReceipt(expected) &&
    isVerifiedRuntimeReceipt(actual) &&
    RECEIPT_BINDING_FIELDS.every((field) => actual[field] === expected[field]) &&
    canonicalJson(actual.runtimeRootIdentity) === canonicalJson(expected.runtimeRootIdentity)
  )
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function stableIdentity(destination) {
  let stat
  try {
    stat = fs.lstatSync(destination)
  } catch {
    fail('PACKAGED_MANAGER_IDENTITY_INVALID', 'Managed runtime filesystem identity is unavailable')
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    fail('PACKAGED_MANAGER_IDENTITY_INVALID', 'Managed runtime filesystem identity is invalid')
  }
  return Object.freeze({ device: String(stat.dev), inode: String(stat.ino) })
}

function processStartTime(pid) {
  try {
    const raw = execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      maxBuffer: 64 * 1024,
      shell: false
    }).trim()
    const milliseconds = Date.parse(raw)
    if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new Error('invalid start time')
    return String(milliseconds)
  } catch {
    return null
  }
}

function observeProcess(identity) {
  if (!isPlainObject(identity) || !Number.isSafeInteger(identity.pid) || identity.pid < 1)
    return null
  try {
    process.kill(identity.pid, 0)
  } catch {
    return null
  }
  const startTime = processStartTime(identity.pid)
  return startTime === null ? null : Object.freeze({ pid: identity.pid, startTime })
}

function sameProcess(expected) {
  const actual = observeProcess(expected)
  return actual !== null && actual.pid === expected.pid && actual.startTime === expected.startTime
}

function boundedOutput(current, chunk) {
  const next = `${current}${chunk.toString('utf8')}`
  return Buffer.byteLength(next) <= MAX_OUTPUT_BYTES
    ? next
    : next.slice(Math.max(0, next.length - MAX_OUTPUT_BYTES))
}

function waitForLine(stream, child, timeoutMs, getErrorOutput) {
  return new Promise((resolve, reject) => {
    let text = ''
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(value)
    }
    const timer = setTimeout(
      () => finish(new Error(`readiness timeout: ${getErrorOutput().slice(-1024)}`)),
      timeoutMs
    )
    timer.unref?.()
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      text += chunk
      if (Buffer.byteLength(text) > 64 * 1024) {
        finish(new Error('readiness frame exceeded its bound'))
        return
      }
      const newline = text.indexOf('\n')
      if (newline < 0) return
      try {
        finish(null, JSON.parse(text.slice(0, newline)))
      } catch {
        finish(new Error('readiness frame is invalid'))
      }
    })
    child.once('error', () => finish(new Error('supervisor launch failed')))
    child.once('exit', () => finish(new Error('supervisor exited before readiness')))
  })
}

function waitForChildExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child exit timeout')), timeoutMs)
    timer.unref?.()
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function waitForIdentityExit(identity, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!sameProcess(identity)) return true
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return !sameProcess(identity)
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
        if (error || !Number.isSafeInteger(port) || port < 1) {
          reject(error ?? new Error('port allocation failed'))
        } else {
          resolve(port)
        }
      })
    })
  })
}

function writeRuntimeConfig(userDataRoot, serverPort, postgresPort) {
  const configDirectory = path.join(userDataRoot, 'config')
  const dataDir = path.join(userDataRoot, 'database')
  const configPath = path.join(configDirectory, 'config.json')
  for (const directory of [
    configDirectory,
    dataDir,
    path.join(userDataRoot, 'logs'),
    path.join(userDataRoot, 'storage'),
    path.join(userDataRoot, 'tmp')
  ]) {
    fs.mkdirSync(directory, { mode: 0o700, recursive: true })
  }
  const document = {
    $meta: { version: 1, updatedAt: '2026-08-20T00:00:00.000Z', source: 'configure' },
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
  }
  fs.writeFileSync(configPath, `${canonicalJson(document)}\n`, { mode: 0o600 })
  return Object.freeze({ configPath, dataDir })
}

function validateFactoryInput(input) {
  if (
    !isPlainObject(input) ||
    !isVerifiedRuntimeReceipt(input.receipt) ||
    typeof input.runtimeRoot !== 'string' ||
    !path.isAbsolute(input.runtimeRoot) ||
    typeof input.userDataRoot !== 'string' ||
    !path.isAbsolute(input.userDataRoot) ||
    !isPlainObject(input.runtimeManifest) ||
    !isPlainObject(input.sourceLock) ||
    !isPlainObject(input.catalog) ||
    typeof input.reverifyRuntime !== 'function'
  ) {
    fail(
      isPlainObject(input) && !isVerifiedRuntimeReceipt(input.receipt)
        ? 'PACKAGED_MANAGER_RECEIPT_REQUIRED'
        : 'PACKAGED_MANAGER_INPUT_INVALID',
      'Packaged Manager driver input is invalid'
    )
  }
  if (
    input.receipt.platform !== process.platform ||
    input.receipt.arch !== process.arch ||
    input.runtimeManifest.platform !== input.receipt.platform ||
    input.runtimeManifest.arch !== input.receipt.arch ||
    input.runtimeManifest.sourceLockDigest !== input.receipt.sourceLockDigest ||
    input.catalog.catalogVersion !== input.sourceLock.operationCatalog.catalogVersion
  ) {
    fail('PACKAGED_MANAGER_BINDING_INVALID', 'Packaged Manager target binding drifted')
  }
}

function validateReady(ready, child) {
  if (
    !isPlainObject(ready) ||
    ready.schemaVersion !== 1 ||
    ready.status !== 'ready' ||
    ready.pgid !== child.pid ||
    !sameProcess(ready.supervisor) ||
    !sameProcess(ready.server) ||
    !sameProcess(ready.postgres) ||
    new Set([ready.supervisor.pid, ready.server.pid, ready.postgres.pid, process.pid]).size !== 4
  ) {
    fail('PACKAGED_MANAGER_TOPOLOGY_INVALID', 'Managed process topology is invalid')
  }
  return Object.freeze({
    kind: 'unix-process-group-v1',
    reaper: Object.freeze({ pid: process.pid, startTime: processStartTime(process.pid) }),
    supervisor: Object.freeze({ ...ready.supervisor }),
    server: Object.freeze({ ...ready.server }),
    postgres: Object.freeze({ ...ready.postgres }),
    sid: ready.pgid,
    pgid: ready.pgid
  })
}

function unavailableManagedCliAuthorities() {
  return Object.freeze({
    claude: Object.freeze({
      cliId: 'claude',
      status: 'external_prerequisite',
      reason: 'production_authority_unconfigured'
    }),
    codex: Object.freeze({
      cliId: 'codex',
      status: 'external_prerequisite',
      reason: 'production_authority_unconfigured'
    })
  })
}

export function createPackagedRuntimeManagerDriver(input = {}) {
  validateFactoryInput(input)
  const runtimeRoot = path.resolve(input.runtimeRoot)
  const userDataRoot = path.resolve(input.userDataRoot)
  const runtimeRootIdentity = stableIdentity(runtimeRoot)
  const userDataIdentity = stableIdentity(userDataRoot)
  const ledgerDirectory = path.join(userDataRoot, 'ownership')
  fs.mkdirSync(ledgerDirectory, { mode: 0o700, recursive: true })
  const installationIdentity = sha256(
    Buffer.from(`${input.receipt.runtimeManifestDigest}:${canonicalJson(runtimeRootIdentity)}`)
  )
  let current = null
  let attemptSequence = 0
  let sessionSequence = 0

  const driver = {
    platform: input.receipt.platform,
    installationIdentity,
    userDataIdentity,
    runtimeVersion: `paperclip-${input.sourceLock.source.commit.slice(0, 12)}`,
    protocolVersion: input.runtimeManifest.protocolVersion,
    async reverifyRuntime() {
      const receipt = await input.reverifyRuntime()
      if (!isVerifiedRuntimeReceipt(receipt)) {
        fail('PACKAGED_MANAGER_RECEIPT_REQUIRED', 'Packaged runtime re-verification failed')
      }
      return receipt
    },
    async resolvePolicy(receipt) {
      if (!isVerifiedRuntimeReceipt(receipt)) {
        fail('PACKAGED_MANAGER_RECEIPT_REQUIRED', 'Packaged runtime policy has no receipt')
      }
      return Object.freeze({ operationCatalogDigest: receipt.operationCatalogDigest })
    },
    async readOwnershipLedger() {
      const files = fs
        .readdirSync(ledgerDirectory)
        .filter((entry) => /^ownership-[a-z][a-z0-9-]{15,63}\.json$/u.test(entry))
      if (files.length === 0) return null
      if (files.length !== 1) {
        fail('PACKAGED_MANAGER_LEDGER_INVALID', 'Managed ownership ledger is ambiguous')
      }
      const attemptId = files[0].slice('ownership-'.length, -'.json'.length)
      return readProcessOwnershipLedger({ ledgerDirectory, attemptId })
    },
    async recoverOwnership(record, expected) {
      if (
        !isPlainObject(expected) ||
        Object.keys(expected).sort().join(',') !==
          'installationIdentity,runtimeManifestDigest,userDataIdentity' ||
        expected.installationIdentity !== record?.installationIdentity ||
        expected.runtimeManifestDigest !== record?.runtimeManifestDigest ||
        canonicalJson(expected.userDataIdentity) !== canonicalJson(record?.userDataIdentity)
      ) {
        return Object.freeze({
          schemaVersion: 1,
          status: 'recovery_required',
          mode: 'read_only',
          reason: 'binding_mismatch'
        })
      }
      const result = await recoverOwnedProcessTree({
        record,
        expected: {
          attemptId: record.attemptId,
          installationIdentity: expected.installationIdentity,
          sessionId: record.sessionId,
          generation: record.generation,
          launchNonceDigest: record.launchNonceDigest,
          runtimeManifestDigest: expected.runtimeManifestDigest,
          userDataIdentity: expected.userDataIdentity
        },
        observeProcess: async (_role, identity) => observeProcess(identity),
        // An all-absent tree returns before this callback. A still-live prior tree requires
        // the locked recovery control-nonce proof; this driver has no such proof and must not kill.
        stopAndWait: async () => ({ confirmedExited: false })
      })
      if (result.status === 'recovered') {
        removeProcessOwnershipLedger({ ledgerDirectory, attemptId: record.attemptId })
      }
      return result
    },
    createSecretChannel(binding) {
      if (
        !isPlainObject(binding) ||
        binding.installationIdentity !== installationIdentity ||
        binding.runtimeManifestDigest !== input.receipt.runtimeManifestDigest ||
        canonicalJson(binding.userDataIdentity) !== canonicalJson(userDataIdentity) ||
        !SHA256_PATTERN.test(binding.launchNonce)
      ) {
        fail('PACKAGED_MANAGER_SECRET_INVALID', 'Managed runtime secret binding drifted')
      }
      const secret = crypto.randomBytes(32)
      const channel = Object.freeze({ schemaVersion: 1, status: 'issued' })
      SECRETS.set(channel, {
        binding: Object.freeze({ ...binding }),
        requestSecret: Buffer.from(secret),
        transferSecret: Buffer.from(secret),
        used: false
      })
      secret.fill(0)
      return channel
    },
    async launchUnix({ receipt, envelope, channel }) {
      const secretState = SECRETS.get(channel)
      if (
        current !== null ||
        !sameRuntimeReceiptBinding(input.receipt, receipt) ||
        !secretState ||
        secretState.used ||
        envelope.platform !== process.platform ||
        envelope.arch !== process.arch ||
        envelope.runtimeManifestDigest !== receipt.runtimeManifestDigest
      ) {
        fail('PACKAGED_MANAGER_LAUNCH_INVALID', 'Managed runtime launch binding drifted')
      }
      secretState.used = true
      const [serverPort, postgresPort] = await Promise.all([allocatePort(), allocatePort()])
      const { configPath, dataDir } = writeRuntimeConfig(userDataRoot, serverPort, postgresPort)
      const launchFrame = Buffer.from(
        canonicalJson({
          schemaVersion: 1,
          runtimeRoot,
          runtimeRootIdentity,
          runtimeManifestDigest: receipt.runtimeManifestDigest,
          serverEntry: input.runtimeManifest.serverEntry,
          userDataRoot,
          userDataIdentity,
          configPath,
          dataDir,
          serverPort,
          postgresPort
        })
      )
      const authorityChannel = createVerifiedManagedExecutableAuthorityChannel({
        runtimeManifestDigest: receipt.runtimeManifestDigest,
        sourceLockDigest: receipt.sourceLockDigest,
        generation: envelope.generation,
        timeoutMs: 60_000,
        now: Date.now
      })
      let launch
      let stderr = ''
      try {
        launch = await authorityChannel.launch({
          command: path.join(runtimeRoot, 'bin/node'),
          args: [path.join(runtimeRoot, 'bin/paperclip-supervisor.mjs'), '--runtime-entry'],
          cwd: runtimeRoot,
          env: {
            HOME: userDataRoot,
            LANG: 'C',
            LC_ALL: 'C',
            PATH: '/usr/bin:/bin',
            TMPDIR: path.join(userDataRoot, 'tmp')
          },
          launchFrame,
          guardSecret: secretState.transferSecret,
          detached: true
        })
        secretState.transferSecret.fill(0)
        const child = launch.child
        child.stderr.on('data', (chunk) => {
          stderr = boundedOutput(stderr, chunk)
        })
        const ready = await waitForLine(child.stdout, child, 70_000, () => stderr)
        const processTree = validateReady(ready, child)
        current = {
          authorityChannel,
          authorityStatuses: unavailableManagedCliAuthorities(),
          child,
          processTree,
          requestSecret: secretState.requestSecret,
          serverPort,
          stoppedRoles: new Set(),
          ledgerAttemptId: null
        }
        if (input.managedCliAuthority !== undefined) {
          try {
            current.authorityStatuses = await provisionProductionManagedCliAuthorities(
              input.managedCliAuthority,
              {
                generation: envelope.generation,
                install: (authorityReceipt) => authorityChannel.install(authorityReceipt),
                runtimeManifestDigest: receipt.runtimeManifestDigest,
                sourceLockDigest: receipt.sourceLockDigest
              }
            )
          } catch {
            current.authorityStatuses = Object.freeze({
              claude: Object.freeze({
                cliId: 'claude',
                status: 'external_prerequisite',
                reason: 'production_authority_failed'
              }),
              codex: Object.freeze({
                cliId: 'codex',
                status: 'external_prerequisite',
                reason: 'production_authority_failed'
              })
            })
          }
        }
        return Object.freeze({ processTree })
      } catch (error) {
        if (input.managedCliAuthority !== undefined) {
          await releaseProductionManagedCliAuthorities(input.managedCliAuthority).catch(
            () => undefined
          )
        }
        secretState.transferSecret.fill(0)
        secretState.requestSecret.fill(0)
        await authorityChannel.close().catch(() => undefined)
        if (launch?.child && launch.child.exitCode === null && launch.child.signalCode === null) {
          try {
            process.kill(-launch.child.pid, 'SIGKILL')
          } catch {
            // The failed process group is already gone.
          }
        }
        if (error instanceof PackagedRuntimeManagerDriverError) throw error
        const diagnosticCode = DIAGNOSTIC_CODE_PATTERN.test(error?.diagnosticCode)
          ? error.diagnosticCode
          : DIAGNOSTIC_CODE_PATTERN.test(error?.code)
            ? error.code
            : null
        throw new PackagedRuntimeManagerDriverError(
          'PACKAGED_MANAGER_LAUNCH_FAILED',
          'Managed runtime did not become ready',
          diagnosticCode
        )
      }
    },
    async launchWindows() {
      fail('PACKAGED_MANAGER_PLATFORM_UNSUPPORTED', 'Windows runtime launch is unavailable')
    },
    async writeOwnershipLedger(record) {
      if (
        current === null ||
        canonicalJson(record.processTree) !== canonicalJson(current.processTree)
      ) {
        fail('PACKAGED_MANAGER_LEDGER_INVALID', 'Managed ownership record drifted')
      }
      const result = writeProcessOwnershipLedger({ ledgerDirectory, record })
      current.ledgerAttemptId = record.attemptId
      return result
    },
    async migrate() {
      if (current === null || !sameProcess(current.processTree.server)) {
        fail('PACKAGED_MANAGER_MIGRATION_FAILED', 'Managed Sidecar is unavailable')
      }
      return Object.freeze({ status: 'migrated' })
    },
    async stopRole(role) {
      if (current === null || !['server', 'postgres'].includes(role)) {
        fail('PACKAGED_MANAGER_STOP_INVALID', 'Managed process role is invalid')
      }
      current.stoppedRoles.add(role)
      if (role === 'server') {
        if (input.managedCliAuthority !== undefined) {
          await releaseProductionManagedCliAuthorities(input.managedCliAuthority).catch(
            () => undefined
          )
        }
        await current.authorityChannel.close()
      }
    },
    async waitForRoleExit(role, identity) {
      if (
        current === null ||
        !['server', 'postgres'].includes(role) ||
        canonicalJson(identity) !== canonicalJson(current.processTree[role])
      ) {
        fail('PACKAGED_MANAGER_STOP_INVALID', 'Managed process identity drifted')
      }
      const confirmedExited = await waitForIdentityExit(identity, 35_000)
      if (role === 'postgres' && confirmedExited) {
        await waitForChildExit(current.child, 5_000).catch(() => undefined)
        if (current.ledgerAttemptId !== null) {
          removeProcessOwnershipLedger({
            ledgerDirectory,
            attemptId: current.ledgerAttemptId
          })
        }
        current.requestSecret.fill(0)
        current = null
      }
      return Object.freeze({ confirmedExited })
    },
    async sleep(milliseconds) {
      await new Promise((resolve) => setTimeout(resolve, milliseconds))
    },
    randomNonce() {
      return crypto.randomBytes(32).toString('hex')
    },
    newAttemptId() {
      attemptSequence += 1
      const value = `attempt-${crypto.randomBytes(12).toString('hex')}-${attemptSequence}`
      if (!ID_PATTERN.test(value)) fail('PACKAGED_MANAGER_ID_INVALID', 'Attempt ID is invalid')
      return value
    },
    newSessionId() {
      sessionSequence += 1
      const value = `session-${crypto.randomBytes(12).toString('hex')}-${sessionSequence}`
      if (!ID_PATTERN.test(value)) fail('PACKAGED_MANAGER_ID_INVALID', 'Session ID is invalid')
      return value
    },
    activeProcessCount() {
      if (current === null) return 0
      return ['supervisor', 'server', 'postgres'].filter((role) =>
        sameProcess(current.processTree[role])
      ).length
    },
    requestAuthority() {
      if (current === null) return Object.freeze({ status: 'unavailable' })
      return Object.freeze({ status: 'ready', clis: current.authorityStatuses })
    },
    bindNativeUiSession(managedSession) {
      if (
        current === null ||
        managedSession === null ||
        typeof managedSession !== 'object' ||
        !managedSession.webRequest ||
        typeof managedSession.webRequest.onBeforeSendHeaders !== 'function' ||
        NATIVE_UI_SESSION_BINDINGS.has(managedSession)
      ) {
        fail('PACKAGED_MANAGER_NATIVE_UI_BINDING_INVALID', 'Managed UI session binding is invalid')
      }
      const boundRuntime = current
      const startUrl = `http://127.0.0.1:${boundRuntime.serverPort}/`
      const filter = Object.freeze({
        urls: Object.freeze([
          `${startUrl}*`,
          `${startUrl.replace(/^http:/u, 'ws:')}*`
        ])
      })
      const listener = (details, callback) => {
        if (typeof callback !== 'function') return
        let requested
        try {
          requested = new URL(details?.url)
        } catch {
          callback({ cancel: true })
          return
        }
        const isBoundAuthority =
          current === boundRuntime &&
          !boundRuntime.stoppedRoles.has('server') &&
          requested.hostname === '127.0.0.1' &&
          requested.port === String(boundRuntime.serverPort) &&
          (requested.protocol === 'http:' || requested.protocol === 'ws:')
        if (!isBoundAuthority) {
          callback({ cancel: true })
          return
        }
        const requestHeaders = {}
        for (const [name, value] of Object.entries(details?.requestHeaders ?? {})) {
          const normalized = name.toLowerCase()
          if (normalized !== 'origin' && normalized !== 'x-githave-paperclip-session') {
            requestHeaders[name] = value
          }
        }
        requestHeaders.Origin = MANAGED_SIDECAR_ORIGIN
        requestHeaders['X-GitHave-Paperclip-Session'] =
          boundRuntime.requestSecret.toString('base64url')
        callback({ requestHeaders })
      }
      let disposed = false
      const binding = Object.freeze({
        startUrl,
        dispose() {
          if (disposed) return
          disposed = true
          managedSession.webRequest.onBeforeSendHeaders(filter, null)
          NATIVE_UI_SESSION_BINDINGS.delete(managedSession)
        }
      })
      NATIVE_UI_SESSION_BINDINGS.set(managedSession, binding)
      managedSession.webRequest.onBeforeSendHeaders(filter, listener)
      return binding
    },
    requestSidecar(descriptor) {
      if (
        current === null ||
        !isPlainObject(descriptor) ||
        typeof descriptor.path !== 'string' ||
        !descriptor.path.startsWith('/') ||
        !['DELETE', 'GET', 'PATCH', 'POST', 'PUT'].includes(descriptor.method)
      ) {
        fail('PACKAGED_MANAGER_REQUEST_INVALID', 'Managed Sidecar request is invalid')
      }
      const controller = new AbortController()
      const abort = () => controller.abort(descriptor.signal?.reason)
      descriptor.signal?.addEventListener('abort', abort, { once: true })
      const response = fetch(`http://127.0.0.1:${current.serverPort}/api${descriptor.path}`, {
        method: descriptor.method,
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          origin: MANAGED_SIDECAR_ORIGIN,
          'x-githave-paperclip-session': current.requestSecret.toString('base64url')
        },
        body: descriptor.body === null ? undefined : JSON.stringify(descriptor.body),
        signal: controller.signal
      })
        .then(async (result) => {
          if (!result.ok) fail('PACKAGED_MANAGER_REQUEST_FAILED', 'Managed Sidecar request failed')
          return result.status === 204 ? null : result.json()
        })
        .finally(() => descriptor.signal?.removeEventListener('abort', abort))
      return Object.freeze({
        cancel(reason) {
          controller.abort(reason)
        },
        response
      })
    },
    async requestNativeUi(request) {
      if (
        current === null ||
        request === null ||
        typeof request !== 'object' ||
        typeof request.url !== 'string' ||
        typeof request.method !== 'string'
      ) {
        fail('PACKAGED_MANAGER_REQUEST_INVALID', 'Managed Paperclip UI request is invalid')
      }
      let requested
      try {
        requested = new URL(request.url)
      } catch {
        fail('PACKAGED_MANAGER_REQUEST_INVALID', 'Managed Paperclip UI request URL is invalid')
      }
      const method = request.method.toUpperCase()
      if (
        requested.origin !== 'null' ||
        requested.protocol !== 'paperclip-ui:' ||
        requested.hostname !== 'app' ||
        (!requested.pathname.startsWith('/api/') && requested.pathname !== '/api') ||
        !['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'].includes(method)
      ) {
        fail('PACKAGED_MANAGER_REQUEST_INVALID', 'Managed Paperclip UI request escaped its API')
      }
      const blockedHeaders = new Set([
        'authorization',
        'connection',
        'cookie',
        'host',
        'origin',
        'proxy-authorization',
        'referer',
        'transfer-encoding',
        'upgrade',
        'x-githave-paperclip-session'
      ])
      const headers = new Headers()
      request.headers?.forEach?.((value, name) => {
        const normalized = name.toLowerCase()
        if (!blockedHeaders.has(normalized) && !normalized.startsWith('sec-')) {
          headers.set(normalized, value)
        }
      })
      headers.set('origin', MANAGED_SIDECAR_ORIGIN)
      headers.set('x-githave-paperclip-session', current.requestSecret.toString('base64url'))
      const controller = new AbortController()
      const abort = () => controller.abort(request.signal?.reason)
      request.signal?.addEventListener?.('abort', abort, { once: true })
      try {
        const init = {
          body: method === 'GET' || method === 'HEAD' ? undefined : request.body,
          headers,
          method,
          redirect: 'manual',
          signal: controller.signal
        }
        if (init.body !== undefined && init.body !== null) init.duplex = 'half'
        const upstream = await fetch(
          `http://127.0.0.1:${current.serverPort}${requested.pathname}${requested.search}`,
          init
        )
        const responseHeaders = new Headers()
        const blockedResponseHeaders = new Set([
          'connection',
          'set-cookie',
          'transfer-encoding',
          'upgrade'
        ])
        upstream.headers.forEach((value, name) => {
          if (!blockedResponseHeaders.has(name.toLowerCase())) responseHeaders.set(name, value)
        })
        const location = responseHeaders.get('location')
        if (location) {
          try {
            const resolvedLocation = new URL(location, `http://127.0.0.1:${current.serverPort}`)
            if (
              resolvedLocation.hostname === '127.0.0.1' &&
              resolvedLocation.port === String(current.serverPort)
            ) {
              responseHeaders.set(
                'location',
                `paperclip-ui://app${resolvedLocation.pathname}${resolvedLocation.search}${resolvedLocation.hash}`
              )
            } else {
              responseHeaders.delete('location')
            }
          } catch {
            responseHeaders.delete('location')
          }
        }
        return new Response(upstream.body, {
          headers: responseHeaders,
          status: upstream.status,
          statusText: upstream.statusText
        })
      } finally {
        request.signal?.removeEventListener?.('abort', abort)
      }
    },
    openNativeUiWebSocket({ WebSocket, path: requestPath, protocols = [] } = {}) {
      if (
        current === null ||
        typeof WebSocket !== 'function' ||
        typeof requestPath !== 'string' ||
        requestPath.length === 0 ||
        requestPath.length > 4096 ||
        !requestPath.startsWith('/api/') ||
        requestPath.includes('#') ||
        !Array.isArray(protocols) ||
        protocols.length > 16 ||
        protocols.some(
          (protocol) =>
            typeof protocol !== 'string' ||
            protocol.length === 0 ||
            protocol.length > 128 ||
            !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u.test(protocol)
        )
      ) {
        fail('PACKAGED_MANAGER_REQUEST_INVALID', 'Managed Paperclip UI WebSocket is invalid')
      }
      const requested = new URL(requestPath, 'http://paperclip.local')
      if (requested.origin !== 'http://paperclip.local' || !requested.pathname.startsWith('/api/')) {
        fail('PACKAGED_MANAGER_REQUEST_INVALID', 'Managed Paperclip UI WebSocket escaped its API')
      }
      return new WebSocket(
        `ws://127.0.0.1:${current.serverPort}${requested.pathname}${requested.search}`,
        protocols,
        {
          headers: {
            origin: MANAGED_SIDECAR_ORIGIN,
            'x-githave-paperclip-session': current.requestSecret.toString('base64url')
          },
          maxPayload: 16 * 1024 * 1024
        }
      )
    }
  }
  return Object.freeze(driver)
}
