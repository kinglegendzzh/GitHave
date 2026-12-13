import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { issueVerifiedManagedExecutableAuthority } from '../../../src/main/paperclip/ManagedAgentEnvironment.js'
import { createVerifiedManagedExecutableAuthorityChannel } from '../../../src/main/paperclip/VerifiedManagedExecutableAuthorityChannel.js'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
const runtimeManifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
const lifecycleDriverPath = path.join(repositoryRoot, 'scripts/paperclip/verify-runtime.mjs')
const compatibilityRunnerPath = path.join(
  repositoryRoot,
  'src/main/paperclip/agentCliCompatibilityLock.js'
)
const compatibilityLockPath = path.join(repositoryRoot, 'config/paperclip-agent-cli.lock.json')
const callGraphReceiptPath = path.join(
  repositoryRoot,
  'specs/010-paperclip-agent-workspace/evidence/p5-e20-managed-engine-static-call-graph.json'
)
const cacheRoot = path.join(repositoryRoot, '.cache')
const compatibilityLock = JSON.parse(fs.readFileSync(compatibilityLockPath, 'utf8'))
const codexLock = compatibilityLock.clis.codex
const bundledCodexLayout =
  process.arch === 'arm64'
    ? ['@openai', 'codex-darwin-arm64', 'vendor', 'aarch64-apple-darwin', 'bin', 'codex']
    : ['@openai', 'codex-darwin-x64', 'vendor', 'x86_64-apple-darwin', 'bin', 'codex']
const codexExecutableCandidate =
  process.env.GITHAVE_CODEX_CLI_PATH ??
  path.join(runtimeRoot, 'server/node_modules', ...bundledCodexLayout)
const codexExecutable = fs.existsSync(codexExecutableCandidate)
  ? fs.realpathSync(codexExecutableCandidate)
  : codexExecutableCandidate
const userCodexAuthPath = path.join(os.homedir(), '.codex/auth.json')
const terminalRunStatuses = new Set(['succeeded', 'failed', 'cancelled', 'timed_out'])
const skillSlug = 'p5-managed-proof'
const managedBranchNamespace = crypto.randomBytes(6).toString('hex')
const gitEnvironment = Object.freeze({
  HOME: os.tmpdir(),
  LANG: 'C',
  LC_ALL: 'C',
  PATH: '/usr/bin:/bin'
})

function createTaskRoot() {
  try {
    return {
      root: fs.mkdtempSync(path.join(cacheRoot, 'p5-07-codex-managed-')),
      storage: 'external-cache'
    }
  } catch (error) {
    if (error?.code !== 'EPERM') throw error
    return {
      root: fs.mkdtempSync(path.join(os.tmpdir(), 'p5-07-codex-managed-')),
      storage: 'sandbox-tmp-fallback'
    }
  }
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function stableIdentity(destination) {
  const stats = fs.statSync(destination)
  return { device: String(stats.dev), inode: String(stats.ino) }
}

function waitForChildExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ exitCode: child.exitCode, signal: child.signalCode })
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child exit timeout')), timeoutMs)
    child.once('exit', (exitCode, signal) => {
      clearTimeout(timer)
      resolve({ exitCode, signal })
    })
  })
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

async function allocatePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', (error) => {
      if (error?.code === 'EPERM') {
        reject(new Error('P5_07_EXTERNAL_PREREQUISITE_LOOPBACK_LISTEN_DENIED', { cause: error }))
        return
      }
      reject(error)
    })
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close((error) => {
        if (error) reject(error)
        else resolve(port)
      })
    })
  })
}

async function waitForGroupEmpty(processGroupId, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      process.kill(-processGroupId, 0)
    } catch (error) {
      if (error?.code === 'ESRCH') return true
      throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

function writeRuntimeConfig(userDataRoot, serverPort, postgresPort) {
  const configDirectory = path.join(userDataRoot, 'config')
  const dataDir = path.join(userDataRoot, 'database')
  const configPath = path.join(configDirectory, 'config.json')
  fs.mkdirSync(configDirectory, { recursive: true })
  fs.mkdirSync(path.join(userDataRoot, 'logs'), { recursive: true })
  fs.mkdirSync(path.join(userDataRoot, 'storage'), { recursive: true })
  fs.writeFileSync(
    configPath,
    `${canonicalJson({
      $meta: { version: 1, updatedAt: '2026-08-17T00:00:00.000Z', source: 'configure' },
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
        serveUi: false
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

function seedCodexAuthentication(userDataRoot) {
  let authBytes
  try {
    authBytes = fs.readFileSync(userCodexAuthPath)
  } catch {
    assert.fail('P5_07_EXTERNAL_PREREQUISITE_CODEX_AUTH_MISSING')
  }
  const sharedHome = path.join(userDataRoot, '.codex')
  fs.mkdirSync(sharedHome, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(sharedHome, 'auth.json'), authBytes, { mode: 0o600 })
  authBytes.fill(0)
}

async function startSidecar(userDataRoot, compatibility) {
  const manifestBytes = fs.readFileSync(runtimeManifestPath)
  const manifest = JSON.parse(manifestBytes)
  assert.equal(manifest.platform, 'darwin')
  assert.equal(manifest.arch, process.arch)
  assert.equal(manifest.serverEntry, 'server/dist/index.js')

  const serverPort = await allocatePort()
  const postgresPort = await allocatePort()
  const { configPath, dataDir } = writeRuntimeConfig(userDataRoot, serverPort, postgresPort)
  const guardSecret = crypto.randomBytes(32)
  const launch = {
    schemaVersion: 1,
    runtimeRoot: path.resolve(runtimeRoot),
    runtimeRootIdentity: stableIdentity(runtimeRoot),
    runtimeManifestDigest: sha256(manifestBytes),
    serverEntry: manifest.serverEntry,
    userDataRoot,
    userDataIdentity: stableIdentity(userDataRoot),
    configPath,
    dataDir,
    serverPort,
    postgresPort
  }
  const privateNode = path.join(runtimeRoot, 'bin/node')
  const authorityChannel = createVerifiedManagedExecutableAuthorityChannel({
    runtimeManifestDigest: launch.runtimeManifestDigest,
    sourceLockDigest: manifest.sourceLockDigest,
    generation: 9,
    timeoutMs: 15_000,
    now: Date.now
  })
  const launched = await authorityChannel.launch({
    command: privateNode,
    args: [lifecycleDriverPath, '--internal-supervisor'],
    cwd: runtimeRoot,
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
    detached: true,
    launchFrame: Buffer.from(canonicalJson(launch)),
    guardSecret
  })
  const child = launched.child
  let output = ''
  const appendOutput = (chunk) => {
    output = `${output}${chunk.toString('utf8')}`.slice(-256 * 1024)
  }
  launched.stderr.on('data', appendOutput)

  try {
    const ready = await waitForLine(child.stdout, child, 80_000)
    assert.equal(ready.status, 'ready')
    assert.equal(ready.pgid, child.pid)
  } catch (error) {
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        // The process group already exited.
      }
    }
    await waitForChildExit(child, 5_000).catch(() => undefined)
    const sanitized = output
      .replaceAll(runtimeRoot, '<runtime>')
      .replaceAll(userDataRoot, '<user-data>')
      .replaceAll(os.homedir(), '<home>')
      .slice(-4096)
    throw new Error(`actual Sidecar failed to start: ${sanitized}`, { cause: error })
  }

  const headers = Object.freeze({
    origin: 'githave://paperclip',
    'x-githave-paperclip-session': guardSecret.toString('base64url')
  })
  const getOutput = () => {
    let fileOutput = ''
    try {
      const logDirectory = path.join(userDataRoot, 'logs')
      for (const entry of fs.readdirSync(logDirectory, { withFileTypes: true })) {
        if (!entry.isFile()) continue
        fileOutput = `${fileOutput}\n${fs
          .readFileSync(path.join(logDirectory, entry.name), 'utf8')
          .slice(-64 * 1024)}`
      }
    } catch {
      // The bounded stderr buffer remains the only diagnostic if file logging is unavailable.
    }
    return `${output}${fileOutput}`.slice(-256 * 1024)
  }
  return {
    child,
    control: launched.control,
    authorityChannel,
    async authorize() {
      const receipt = issueVerifiedManagedExecutableAuthority(
        {
          cliId: 'codex',
          compatibilityLock,
          compatibilityResult: compatibility
        },
        {
          runtimeManifestDigest: launch.runtimeManifestDigest,
          sourceLockDigest: manifest.sourceLockDigest,
          generation: 9,
          expiresAt: Date.now() + 60_000
        }
      )
      return authorityChannel.install(receipt)
    },
    guardSecret,
    baseUrl: `http://127.0.0.1:${serverPort}`,
    headers,
    launch,
    sourceLockDigest: manifest.sourceLockDigest,
    getOutput
  }
}

async function stopSidecar(sidecar) {
  if (!sidecar) return
  sidecar.control.end(Buffer.from('stop\n'))
  await sidecar.authorityChannel.close()
  await waitForChildExit(sidecar.child, 35_000).catch(() => undefined)
  let empty = await waitForGroupEmpty(sidecar.child.pid, 5_000).catch(() => false)
  if (!empty) {
    try {
      process.kill(-sidecar.child.pid, 'SIGTERM')
    } catch {
      // The process group already exited.
    }
    empty = await waitForGroupEmpty(sidecar.child.pid, 5_000).catch(() => false)
  }
  if (!empty) {
    try {
      process.kill(-sidecar.child.pid, 'SIGKILL')
    } catch {
      // The process group already exited.
    }
    empty = await waitForGroupEmpty(sidecar.child.pid, 5_000).catch(() => false)
  }
  sidecar.guardSecret.fill(0)
  assert.equal(empty, true, 'actual Sidecar process group must be empty after teardown')
}

function createApiClient(sidecar) {
  return async function api(method, requestPath, body, expectedStatuses = [200]) {
    const response = await fetch(`${sidecar.baseUrl}${requestPath}`, {
      method,
      headers: {
        ...sidecar.headers,
        ...(body === undefined ? {} : { 'content-type': 'application/json' })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(60_000)
    })
    const text = await response.text()
    let parsed = null
    try {
      parsed = text.length > 0 ? JSON.parse(text) : null
    } catch {
      parsed = { nonJsonSha256: sha256(text) }
    }
    assert.equal(
      expectedStatuses.includes(response.status),
      true,
      `${method} ${requestPath} returned ${response.status}: ${JSON.stringify(parsed)}; sidecar=${sidecar
        .getOutput()
        .replaceAll(runtimeRoot, '<runtime>')
        .replaceAll(sidecar.launch.userDataRoot, '<user-data>')
        .replaceAll(os.homedir(), '<home>')
        .slice(-4096)}`
    )
    return parsed
  }
}

function runGit(cwd, args) {
  return execFileSync('/usr/bin/git', args, {
    cwd,
    encoding: 'utf8',
    env: gitEnvironment,
    maxBuffer: 1024 * 1024,
    shell: false
  }).trim()
}

function resolveSourceRepository(taskRoot) {
  const requestedSourceRepository = process.env.GITHAVE_PAPERCLIP_ACTUAL_SOURCE_REPOSITORY
  if (requestedSourceRepository) {
    const sourceRepository = fs.realpathSync(requestedSourceRepository)
    assert.equal(runGit(sourceRepository, ['rev-parse', '--is-inside-work-tree']), 'true')
    const sourceHead = runGit(sourceRepository, ['rev-parse', 'HEAD'])
    return {
      sourceRepository,
      proofCommandEvidence: 'git rev-parse HEAD',
      proofInstruction:
        'Use the read-only command /usr/bin/git rev-parse HEAD in the current workspace.',
      proofMarker: sourceHead,
      sourceMode: 'current-repository'
    }
  }

  const sourceRepository = path.join(taskRoot, 'source-repository')
  const proofMarker = `P5-07-${crypto.randomBytes(12).toString('hex')}`
  fs.mkdirSync(sourceRepository, { recursive: true })
  runGit(sourceRepository, ['init', '-b', 'main'])
  runGit(sourceRepository, ['config', 'user.email', 'p5-07@githave.invalid'])
  runGit(sourceRepository, ['config', 'user.name', 'GitHave P5-07'])
  fs.writeFileSync(path.join(sourceRepository, 'P5_MANAGED_PROOF.txt'), `${proofMarker}\n`)
  fs.writeFileSync(path.join(sourceRepository, 'README.md'), '# P5-07 managed Codex fixture\n')
  runGit(sourceRepository, ['add', 'P5_MANAGED_PROOF.txt', 'README.md'])
  runGit(sourceRepository, ['commit', '-m', 'fixture: managed Codex proof'])
  return {
    sourceRepository,
    proofCommandEvidence: 'P5_MANAGED_PROOF.txt',
    proofInstruction:
      'Use a read-only shell command to read P5_MANAGED_PROOF.txt in the current workspace.',
    proofMarker,
    sourceMode: 'generated-fixture'
  }
}

function resolveActualWorktreeParentDir() {
  const requestedParentDir = process.env.GITHAVE_PAPERCLIP_ACTUAL_WORKTREE_PARENT
  if (!requestedParentDir) return undefined

  assert.equal(
    path.isAbsolute(requestedParentDir),
    true,
    'GITHAVE_PAPERCLIP_ACTUAL_WORKTREE_PARENT must be an absolute path'
  )
  fs.mkdirSync(requestedParentDir, { recursive: true })
  return fs.realpathSync(requestedParentDir)
}

function probeCompatibility() {
  const prewarm = spawnSync(codexExecutable, codexLock.probes.version.argv, {
    encoding: 'utf8',
    env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
    maxBuffer: codexLock.probes.version.maxOutputBytes,
    shell: false,
    timeout: 60_000
  })
  assert.equal(
    prewarm.status,
    0,
    `P5_07_EXTERNAL_PREREQUISITE_CODEX_PREWARM: ${canonicalJson({
      status: prewarm.status,
      signal: prewarm.signal,
      stdout: prewarm.stdout,
      stderr: prewarm.stderr
    })}`
  )
  assert.match(prewarm.stdout, new RegExp(codexLock.probes.version.outputRegex))

  const result = spawnSync(
    process.execPath,
    [compatibilityRunnerPath, '--report', '--require=codex'],
    {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: {
        GITHAVE_CODEX_CLI_PATH: codexExecutable,
        LANG: 'C',
        LC_ALL: 'C',
        PATH: '/usr/bin:/bin'
      },
      maxBuffer: 2 * 1024 * 1024,
      shell: false,
      timeout: 60_000
    }
  )
  assert.equal(
    result.status,
    0,
    `P5_07_EXTERNAL_PREREQUISITE_CODEX_COMPATIBILITY: ${canonicalJson({
      status: result.status,
      signal: result.signal,
      stdoutSha256: sha256(result.stdout),
      stderrSha256: sha256(result.stderr)
    })}`
  )
  const report = JSON.parse(result.stdout)
  assert.equal(report.results.codex.status, 'verified')
  assert.match(
    report.results.codex.exactVersion,
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u
  )
  assert.equal(
    report.results.codex.distribution.artifactDigest,
    sha256(fs.readFileSync(codexExecutable))
  )
  assert.equal(
    report.results.codex.distribution.provenance,
    `${codexLock.distributionPolicy.provenancePrefix}@${report.results.codex.exactVersion}`
  )
  return report.results.codex
}

function probeAuthentication() {
  const result = spawnSync(codexExecutable, ['login', 'status'], {
    encoding: 'utf8',
    env: {
      HOME: os.homedir(),
      LANG: 'C',
      LC_ALL: 'C',
      PATH: '/usr/bin:/bin'
    },
    maxBuffer: 64 * 1024,
    shell: false,
    timeout: 30_000
  })
  assert.equal(
    result.status === 0 && /logged in using chatgpt/i.test(`${result.stdout}\n${result.stderr}`),
    true,
    'P5_07_EXTERNAL_PREREQUISITE_CODEX_AUTH_MISSING'
  )
  return {
    method: 'chatgpt',
    stdoutSha256: sha256(result.stdout),
    stderrSha256: sha256(result.stderr)
  }
}

async function waitForRun(api, runId, predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let latest = null
  while (Date.now() < deadline) {
    latest = await api('GET', `/api/heartbeat-runs/${runId}`)
    if (predicate(latest)) return latest
    if (terminalRunStatuses.has(latest.status)) {
      const trace = await readRunTrace(api, runId)
      assert.fail(
        `${label} reached terminal state: ${terminalRunFailureSummary(latest)} ` +
          `trace=${terminalRunTraceFailureSummary(trace)}`
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.fail(`${label} timed out: ${terminalRunFailureSummary(latest)}`)
}

async function wakeIssue(api, agentId, issueId, suffix) {
  return await api(
    'POST',
    `/api/agents/${agentId}/wakeup`,
    {
      source: 'on_demand',
      triggerDetail: 'manual',
      reason: `p5-07-${suffix}`,
      payload: { issueId },
      idempotencyKey: `p5-07-${suffix}-${crypto.randomUUID()}`,
      forceFreshSession: false
    },
    [202]
  )
}

async function waitForTerminalRun(api, runId, timeoutMs, label) {
  return await waitForRun(
    api,
    runId,
    (run) => terminalRunStatuses.has(run.status),
    timeoutMs,
    label
  )
}

async function waitForAgentSettled(api, agentId, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let latest = null
  while (Date.now() < deadline) {
    latest = await api('GET', `/api/agents/${agentId}`)
    if (latest.status === 'idle' || latest.status === 'error') return latest
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.fail(
    `${label} did not settle after its terminal run record: ${canonicalJson({
      agentId,
      status: latest?.status ?? null,
      lastHeartbeatAt: latest?.lastHeartbeatAt ?? null
    })}`
  )
}

async function waitForIssueStatus(api, issueId, expectedStatus, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let latest = null
  while (Date.now() < deadline) {
    latest = await api('GET', `/api/issues/${issueId}`)
    if (latest.status === expectedStatus) return latest
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.fail(
    `${label} did not reach ${expectedStatus}: ${canonicalJson({
      issueId,
      status: latest?.status ?? null
    })}`
  )
}

async function readRunTrace(api, runId) {
  const events = await api('GET', `/api/heartbeat-runs/${runId}/events?afterSeq=0&limit=1000`)
  const log = await api('GET', `/api/heartbeat-runs/${runId}/log?offset=0&limitBytes=1048576`)
  const workspaceOperations = await api('GET', `/api/heartbeat-runs/${runId}/workspace-operations`)
  return { events, log, workspaceOperations }
}

function adapterInvokeEvent(trace) {
  const event = trace.events.find((candidate) => candidate.eventType === 'adapter.invoke')
  assert.ok(event, 'actual run must contain adapter.invoke trace')
  return event
}

function terminalRunFailureSummary(run) {
  const result = run?.resultJson && typeof run.resultJson === 'object' ? run.resultJson : null
  return canonicalJson({
    status: run?.status ?? null,
    errorCode: run?.errorCode ?? null,
    errorMessage: run?.errorMessage ?? null,
    result:
      result === null
        ? null
        : {
            errorMessage: result.errorMessage ?? result.error_message ?? null,
            isError: result.isError ?? result.is_error ?? null,
            stopReason: result.stopReason ?? result.stop_reason ?? null,
            summaryTail: typeof result.summary === 'string' ? result.summary.slice(-1000) : null,
            terminalReason: result.terminalReason ?? result.terminal_reason ?? null
          }
  })
}

function terminalRunTraceFailureSummary(trace) {
  const sanitize = (value, maxBytes) =>
    String(value)
      .replaceAll(repositoryRoot, '<repository>')
      .replaceAll(os.homedir(), '<home>')
      .replace(/[A-Za-z0-9_-]{43}/g, '<redacted>')
      .slice(-maxBytes)
  const sanitizedLogTail = String(trace?.log?.content ?? '')
  const eventTail = sanitize(canonicalJson((trace?.events ?? []).slice(-10)), 12_000)
  const workspaceOperationTail = sanitize(
    canonicalJson((trace?.workspaceOperations ?? []).slice(-10)),
    8_000
  )
  return canonicalJson({
    eventTail,
    logTail: sanitize(sanitizedLogTail, 8000),
    workspaceOperationTail
  })
}

function codexProtocolItems(runLog) {
  const stdoutChunks = []
  for (const line of String(runLog?.content ?? '').split('\n')) {
    if (line.length === 0) continue
    try {
      const record = JSON.parse(line)
      if (record?.stream === 'stdout' && typeof record.chunk === 'string') {
        stdoutChunks.push(record.chunk)
      }
    } catch {
      // Exact structural assertions below report the decoded item set.
    }
  }
  const items = []
  for (const line of stdoutChunks.join('').split('\n')) {
    if (line.length === 0) continue
    try {
      const event = JSON.parse(line)
      if (
        (event?.type === 'item.started' || event?.type === 'item.completed') &&
        event.item &&
        typeof event.item === 'object'
      ) {
        items.push(event.item)
      }
    } catch {
      // Paperclip progress lines are not Codex JSONL protocol events.
    }
  }
  return items
}

function findManagedSkillEvidence(root, expectedSlug, expectedEvidence) {
  const pending = [{ directory: root, depth: 0 }]
  const visited = new Set()
  while (pending.length > 0) {
    const current = pending.shift()
    if (current.depth > 10) continue
    let resolvedDirectory
    try {
      resolvedDirectory = fs.realpathSync(current.directory)
    } catch {
      continue
    }
    if (visited.has(resolvedDirectory)) continue
    visited.add(resolvedDirectory)
    let entries
    try {
      entries = fs.readdirSync(current.directory, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const candidate = path.join(current.directory, entry.name)
      if (entry.name === 'SKILL.md') {
        try {
          const bytes = fs.readFileSync(candidate)
          const text = bytes.toString('utf8')
          if (text.includes(`name: ${expectedSlug}`) && text.includes(expectedEvidence)) {
            return {
              sha256: sha256(bytes),
              sourceIsRegularFile: fs.statSync(candidate).isFile()
            }
          }
        } catch {
          // Continue the bounded search for the exact managed skill bytes.
        }
        continue
      }
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        pending.push({ directory: candidate, depth: current.depth + 1 })
      }
    }
  }
  return null
}

function assertCliActualTrace(trace, expectedWorktree) {
  const invoke = adapterInvokeEvent(trace)
  assert.equal(fs.realpathSync(invoke.payload.command), fs.realpathSync(codexExecutable))
  assert.deepEqual(invoke.payload.commandArgs.slice(0, 2), ['exec', '--json'])
  assert.equal(
    invoke.payload.commandArgs.includes('--dangerously-bypass-approvals-and-sandbox'),
    false
  )
  const sandboxIndex = invoke.payload.commandArgs.indexOf('--sandbox')
  assert.notEqual(sandboxIndex, -1)
  assert.equal(invoke.payload.commandArgs[sandboxIndex + 1], 'read-only')
  assert.equal(invoke.payload.cwd, expectedWorktree)
  const traceText = canonicalJson(trace)
  assert.doesNotMatch(traceText, /(?:acpx\.|codex-acp|@agentclientprotocol)/i)
  return invoke
}

function createAgentPayload({ name, instructions, timeoutSec, desiredSkills = [] }) {
  return {
    name,
    adapterType: 'codex_local',
    adapterConfig: {
      command: codexExecutable,
      dangerouslyBypassApprovalsAndSandbox: false,
      engine: 'cli',
      extraArgs: ['--sandbox', 'read-only'],
      graceSec: 2,
      timeoutSec
    },
    instructionsBundle: {
      entryFile: 'AGENTS.md',
      files: { 'AGENTS.md': `${instructions}\n` }
    },
    desiredSkills,
    budgetMonthlyCents: 0
  }
}

async function createIssue(api, companyId, projectId, workspaceId, agentId, title) {
  return await api(
    'POST',
    `/api/companies/${companyId}/issues`,
    {
      projectId,
      projectWorkspaceId: workspaceId,
      title,
      description: 'P5-07 actual managed Codex integration fixture.',
      status: 'backlog',
      priority: 'medium',
      assigneeAgentId: agentId,
      executionWorkspacePreference: 'isolated_workspace'
    },
    [201]
  )
}

test(
  'actual embedded Codex CLI covers managed worktree, auth, Skill, continuity, cancel, timeout, cost, and ACPX reachability',
  { timeout: 600_000 },
  async (t) => {
    await allocatePort()
    const taskFixture = createTaskRoot()
    const taskRoot = taskFixture.root
    const userDataRoot = path.join(taskRoot, 'user-data')
    fs.mkdirSync(userDataRoot, { recursive: true })
    let sidecar = null

    try {
      const compatibility = probeCompatibility()
      const authentication = probeAuthentication()
      seedCodexAuthentication(userDataRoot)
      const sourceDescriptor = resolveSourceRepository(taskRoot)
      const { proofCommandEvidence, proofInstruction, proofMarker, sourceMode, sourceRepository } =
        sourceDescriptor
      const sourceHead = runGit(sourceRepository, ['rev-parse', 'HEAD'])
      const actualWorktreeParentDir = resolveActualWorktreeParentDir()
      sidecar = await startSidecar(userDataRoot, compatibility)
      const api = createApiClient(sidecar)

      const experimental = await api('PATCH', '/api/instance/settings/experimental', {
        enableIsolatedWorkspaces: true
      })
      assert.equal(experimental.enableIsolatedWorkspaces, true)

      const company = await api(
        'POST',
        '/api/companies',
        { name: 'P5-07 Managed Codex', budgetMonthlyCents: 0 },
        [201]
      )
      const project = await api(
        'POST',
        `/api/companies/${company.id}/projects`,
        {
          name: 'P5-07 Project',
          status: 'backlog',
          executionWorkspacePolicy: {
            enabled: true,
            defaultMode: 'isolated_workspace',
            allowIssueOverride: false,
            workspaceStrategy: {
              type: 'git_worktree',
              baseRef: sourceHead,
              branchTemplate: `p5-${managedBranchNamespace}-{{issue.identifier}}`,
              ...(actualWorktreeParentDir ? { worktreeParentDir: actualWorktreeParentDir } : {})
            }
          },
          workspace: {
            name: 'P5-07 Primary',
            sourceType: 'local_path',
            cwd: sourceRepository,
            isPrimary: true
          }
        },
        [201]
      )
      const workspace = project.workspaces.find((candidate) => candidate.isPrimary)
      assert.ok(workspace)

      const skill = await api(
        'POST',
        `/api/companies/${company.id}/skills`,
        {
          name: 'P5 Managed Proof',
          slug: skillSlug,
          description: 'Read-only P5 managed-run verification skill.',
          markdown: [
            '---',
            `name: ${skillSlug}`,
            'description: Read the P5 managed proof file and report its exact marker.',
            '---',
            '',
            proofInstruction,
            'Return the exact marker from that file without modifying any file.',
            ''
          ].join('\n'),
          sharingScope: 'company'
        },
        [201]
      )

      const successPrompt = [
        'This is an automated read-only verification.',
        `Apply the Paperclip-managed skill named ${skillSlug}.`,
        'Follow that skill using only its read-only command.',
        'End with the exact marker from the file.',
        'Do not edit files or update the Paperclip issue.'
      ].join(' ')
      const successAgent = await api(
        'POST',
        `/api/companies/${company.id}/agents`,
        createAgentPayload({
          name: 'P5 Codex Success',
          instructions: successPrompt,
          timeoutSec: 120,
          desiredSkills: [skill.key]
        }),
        [201]
      )
      assert.equal(successAgent.adapterConfig.engine, 'cli')
      assert.equal(successAgent.adapterConfig.dangerouslyBypassApprovalsAndSandbox, false)

      await sidecar.authorize()
      const environmentProbe = await api(
        'POST',
        `/api/companies/${company.id}/adapters/codex_local/test-environment`,
        {
          adapterConfig: {
            command: codexExecutable,
            dangerouslyBypassApprovalsAndSandbox: false,
            engine: 'cli',
            extraArgs: ['--sandbox', 'read-only'],
            cwd: sourceRepository
          }
        }
      )
      assert.equal(['pass', 'warn'].includes(environmentProbe.status), true)
      assert.equal(
        environmentProbe.checks.some((check) => check.code === 'codex_hello_probe_passed'),
        true,
        'actual environment probe must complete an authenticated Codex inference'
      )

      const successIssue = await createIssue(
        api,
        company.id,
        project.id,
        workspace.id,
        successAgent.id,
        'P5-07 success and continuity'
      )
      await sidecar.authorize()
      const firstWake = await wakeIssue(api, successAgent.id, successIssue.id, 'success-1')
      await waitForIssueStatus(
        api,
        successIssue.id,
        'in_progress',
        30_000,
        'first managed issue checkout'
      )
      const monitoredSuccessIssue = await api('PATCH', `/api/issues/${successIssue.id}`, {
        executionPolicy: {
          mode: 'normal',
          commentRequired: true,
          stages: [],
          monitor: {
            nextCheckAt: '2099-01-01T00:00:00.000Z',
            scheduledBy: 'assignee',
            notes: 'P5-07 continuity fixture keeps one explicit follow-up path.'
          }
        }
      })
      assert.equal(monitoredSuccessIssue.monitorNextCheckAt, '2099-01-01T00:00:00.000Z')
      const firstRun = await waitForTerminalRun(api, firstWake.id, 180_000, 'first managed run')
      const firstTrace = await readRunTrace(api, firstRun.id)
      assert.equal(
        firstRun.status,
        'succeeded',
        `first managed run failed: ${terminalRunFailureSummary(firstRun)} ${terminalRunTraceFailureSummary(firstTrace)}`
      )
      assert.equal(
        canonicalJson(firstRun.resultJson).includes(proofMarker),
        true,
        `first managed result omitted proof marker: ${terminalRunFailureSummary(firstRun)}`
      )
      assert.equal(firstRun.usageJson.usageSource, 'per_run')
      assert.equal(firstRun.usageJson.outputTokens > 0, true)
      assert.match(firstRun.sessionIdAfter, /^[0-9a-f-]{36}$/i)

      const firstWorktree = firstRun.contextSnapshot.paperclipWorkspace.worktreePath
      assert.equal(typeof firstWorktree, 'string')
      assert.notEqual(firstWorktree, sourceRepository)
      assert.equal(fs.statSync(firstWorktree).isDirectory(), true)
      assert.equal(runGit(firstWorktree, ['rev-parse', 'HEAD']), sourceHead)
      assert.equal(runGit(firstWorktree, ['rev-parse', '--is-inside-work-tree']), 'true')
      assert.equal(runGit(firstWorktree, ['branch', '--show-current']).startsWith('p5-'), true)
      const firstInvoke = assertCliActualTrace(firstTrace, firstWorktree)

      const firstLogText = canonicalJson(firstTrace.log)
      assert.equal(firstLogText.includes(proofMarker), true, 'run log omitted proof marker')
      const managedSkillEvidence = findManagedSkillEvidence(
        userDataRoot,
        skillSlug,
        proofCommandEvidence
      )
      assert.equal(
        managedSkillEvidence?.sourceIsRegularFile,
        true,
        'managed Codex SKILL.md bytes were not materialized'
      )
      const protocolItems = codexProtocolItems(firstTrace.log)
      const commandItems = protocolItems.filter((item) => item.type === 'command_execution')
      assert.equal(commandItems.length > 0, true, 'Codex command_execution event missing')
      assert.equal(
        commandItems.some((item) => String(item.command ?? '').includes(proofCommandEvidence)),
        true,
        `proof-file tool evidence missing: ${canonicalJson(commandItems.map((item) => item.command))}`
      )
      assert.equal(
        firstTrace.workspaceOperations.some(
          (operation) =>
            operation.phase === 'worktree_prepare' &&
            operation.status === 'succeeded' &&
            operation.heartbeatRunId === firstRun.id &&
            operation.metadata?.worktreePath === firstWorktree
        ),
        true
      )

      await waitForAgentSettled(api, successAgent.id, 60_000, 'first managed agent')

      await sidecar.authorize()
      const secondWake = await wakeIssue(api, successAgent.id, successIssue.id, 'success-2')
      const secondRun = await waitForTerminalRun(api, secondWake.id, 180_000, 'resumed managed run')
      assert.equal(
        secondRun.status,
        'succeeded',
        `resumed managed run failed: ${terminalRunFailureSummary(secondRun)}`
      )
      assert.equal(
        secondRun.sessionIdAfter,
        firstRun.sessionIdAfter,
        `managed Codex session changed: ${canonicalJson({
          firstSessionId: firstRun.sessionIdAfter,
          secondSessionId: secondRun.sessionIdAfter,
          usage: secondRun.usageJson
        })}`
      )
      assert.equal(
        secondRun.usageJson.sessionReused,
        true,
        `managed Codex session was not reused: ${canonicalJson(secondRun.usageJson)}`
      )
      const secondTrace = await readRunTrace(api, secondRun.id)
      const secondInvoke = assertCliActualTrace(secondTrace, firstWorktree)
      const resumeIndex = secondInvoke.payload.commandArgs.indexOf('resume')
      assert.notEqual(
        resumeIndex,
        -1,
        `managed Codex argv omitted resume: ${canonicalJson({
          commandArgs: secondInvoke.payload.commandArgs,
          usage: secondRun.usageJson
        })}`
      )
      assert.equal(secondInvoke.payload.commandArgs[resumeIndex + 1], firstRun.sessionIdAfter)

      await waitForAgentSettled(api, successAgent.id, 60_000, 'resumed managed agent')

      const cancelAgent = await api(
        'POST',
        `/api/companies/${company.id}/agents`,
        createAgentPayload({
          name: 'P5 Codex Cancel',
          instructions:
            'Use a read-only shell command to run /bin/sleep 60 and wait for an operator cancellation. Do not finish early.',
          timeoutSec: 120
        }),
        [201]
      )
      const cancelIssue = await createIssue(
        api,
        company.id,
        project.id,
        workspace.id,
        cancelAgent.id,
        'P5-07 cancellation'
      )
      await sidecar.authorize()
      const cancelWake = await wakeIssue(api, cancelAgent.id, cancelIssue.id, 'cancel')
      const spawnedCancelRun = await waitForRun(
        api,
        cancelWake.id,
        (run) => run.status === 'running' && Number.isSafeInteger(run.processPid),
        90_000,
        'cancel run process spawn'
      )
      const cancelled = await api('POST', `/api/heartbeat-runs/${spawnedCancelRun.id}/cancel`, {})
      assert.equal(cancelled.status, 'cancelled')
      const finalCancelledRun = await waitForTerminalRun(
        api,
        spawnedCancelRun.id,
        60_000,
        'cancelled managed run'
      )
      assert.equal(finalCancelledRun.status, 'cancelled')
      assert.equal(finalCancelledRun.errorCode, 'cancelled')

      await waitForAgentSettled(api, cancelAgent.id, 60_000, 'cancelled managed agent')

      const timeoutAgent = await api(
        'POST',
        `/api/companies/${company.id}/agents`,
        createAgentPayload({
          name: 'P5 Codex Timeout',
          instructions:
            'Use a read-only shell command to run /bin/sleep 60 and wait for the managed timeout. Do not finish early.',
          timeoutSec: 5
        }),
        [201]
      )
      const timeoutIssue = await createIssue(
        api,
        company.id,
        project.id,
        workspace.id,
        timeoutAgent.id,
        'P5-07 timeout failure'
      )
      await sidecar.authorize()
      const timeoutWake = await wakeIssue(api, timeoutAgent.id, timeoutIssue.id, 'timeout')
      const timedOutRun = await waitForTerminalRun(
        api,
        timeoutWake.id,
        90_000,
        'timed out managed run'
      )
      const timedOutTrace = await readRunTrace(api, timedOutRun.id)
      assert.equal(['timed_out', 'failed'].includes(timedOutRun.status), true)
      assert.equal(
        timedOutRun.errorCode,
        'timeout',
        `${terminalRunFailureSummary(timedOutRun)} ${terminalRunTraceFailureSummary(timedOutTrace)}`
      )

      const callGraphReceiptBytes = fs.readFileSync(callGraphReceiptPath)
      const callGraphReceipt = JSON.parse(callGraphReceiptBytes)
      assert.equal(callGraphReceipt.status, 'verified_static_only')
      const actualTraceBasis = {
        persistedEngine: successAgent.adapterConfig.engine,
        adapterEventType: 'adapter.invoke',
        commandDigest: sha256(fs.readFileSync(codexExecutable)),
        commandArgvPrefix: firstInvoke.payload.commandArgs.slice(0, 2),
        acpxEventCount: firstTrace.events.filter((event) => /acpx/i.test(event.eventType)).length,
        acpxLogReferenceCount: (firstLogText.match(/acpx|codex-acp|@agentclientprotocol/gi) ?? [])
          .length
      }
      assert.equal(actualTraceBasis.persistedEngine, 'cli')
      assert.equal(actualTraceBasis.acpxEventCount, 0)
      assert.equal(actualTraceBasis.acpxLogReferenceCount, 0)

      const acpxReachabilityReceipt = {
        schemaVersion: 1,
        receiptType: 'githave.paperclip.managed-engine-reachability.v1',
        adapterType: 'codex_local',
        sourceLockDigest: sidecar.sourceLockDigest,
        runtimeManifestDigest: sidecar.launch.runtimeManifestDigest,
        lockedCallGraphReceiptDigest: sha256(callGraphReceiptBytes),
        actualTraceDigest: sha256(Buffer.from(canonicalJson(actualTraceBasis))),
        engine: 'cli',
        acpxReachable: false,
        basis: {
          lockedPolicyGate: true,
          lockedExecuteGate: true,
          actualCliInvocation: true,
          actualAcpxEventObserved: false,
          actualAcpxLogReferenceObserved: false
        }
      }
      assert.equal(acpxReachabilityReceipt.acpxReachable, false)

      const diagnostic = {
        schemaVersion: 1,
        status: 'verified',
        cli: {
          exactVersion: compatibility.exactVersion,
          distributionArtifactDigest: compatibility.distribution.artifactDigest,
          versionStdoutSha256: sha256(compatibility.version.stdout),
          healthStdoutSha256: sha256(compatibility.health.stdout)
        },
        auth: authentication,
        managedRun: {
          fixtureStorage: taskFixture.storage,
          sourceMode,
          environment: environmentProbe.status,
          worktree: 'git_worktree',
          skillMaterializedDigest: managedSkillEvidence.sha256,
          commandToolObserved: true,
          verificationMarkerObserved: true,
          sessionContinuity: true,
          cancellation: finalCancelledRun.status,
          timeout: timedOutRun.errorCode,
          costStatus: firstRun.usageJson.costStatus
        },
        acpxReachabilityReceipt
      }
      t.diagnostic(canonicalJson(diagnostic))
    } finally {
      await stopSidecar(sidecar)
      fs.rmSync(taskRoot, { recursive: true, force: true })
    }
  }
)
