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
import { discoverClaudeCaskCandidate } from '../../../src/main/paperclip/agentCliCompatibilityLock.js'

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
const compatibilityLock = JSON.parse(fs.readFileSync(compatibilityLockPath, 'utf8'))
const claudeLock = compatibilityLock.clis.claude
const claudeExecutable =
  process.env.GITHAVE_CLAUDE_CLI_PATH ??
  discoverClaudeCaskCandidate('/opt/homebrew/Caskroom') ??
  '/opt/homebrew/Caskroom/claude-code/unavailable/claude'
const claudeConfigDir = path.join(os.homedir(), '.claude')
const terminalRunStatuses = new Set(['succeeded', 'failed', 'cancelled', 'timed_out'])
const proofMarker = `P5-06-${crypto.randomBytes(12).toString('hex')}`
const skillSlug = 'p5-managed-proof'
const gitEnvironment = Object.freeze({
  HOME: os.tmpdir(),
  LANG: 'C',
  LC_ALL: 'C',
  PATH: '/usr/bin:/bin'
})

function createTaskRoot() {
  return {
    root: fs.mkdtempSync(path.join(os.tmpdir(), 'p5-06-claude-managed-')),
    storage: 'system-tmp-ephemeral'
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
        reject(new Error('P5_06_EXTERNAL_PREREQUISITE_LOOPBACK_LISTEN_DENIED', { cause: error }))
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
      .replaceAll(claudeConfigDir, '<claude-config>')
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
          cliId: 'claude',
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
      signal: AbortSignal.timeout(180_000)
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

function createSourceRepository(taskRoot) {
  const sourceRepository = path.join(taskRoot, 'source-repository')
  fs.mkdirSync(sourceRepository, { recursive: true })
  runGit(sourceRepository, ['init', '-b', 'main'])
  runGit(sourceRepository, ['config', 'user.email', 'p5-06@githave.invalid'])
  runGit(sourceRepository, ['config', 'user.name', 'GitHave P5-06'])
  fs.writeFileSync(path.join(sourceRepository, 'P5_MANAGED_PROOF.txt'), `${proofMarker}\n`)
  fs.writeFileSync(path.join(sourceRepository, 'README.md'), '# P5-06 managed Claude fixture\n')
  runGit(sourceRepository, ['add', 'P5_MANAGED_PROOF.txt', 'README.md'])
  runGit(sourceRepository, ['commit', '-m', 'fixture: managed Claude proof'])
  return sourceRepository
}

function probeCompatibility() {
  const result = spawnSync(
    process.execPath,
    [compatibilityRunnerPath, '--report', '--require=claude'],
    {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: {
        GITHAVE_CLAUDE_CLI_PATH: claudeExecutable,
        LANG: 'C',
        LC_ALL: 'C',
        PATH: '/usr/bin:/bin'
      },
      maxBuffer: 1024 * 1024,
      shell: false,
      timeout: 60_000
    }
  )
  assert.equal(result.status, 0, 'P5_06_EXTERNAL_PREREQUISITE_CLAUDE_COMPATIBILITY')
  const report = JSON.parse(result.stdout)
  assert.equal(report.results.claude.status, 'verified')
  assert.match(report.results.claude.exactVersion, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u)
  assert.equal(
    report.results.claude.distribution.artifactDigest,
    sha256(fs.readFileSync(claudeExecutable))
  )
  assert.equal(
    report.results.claude.distribution.provenance,
    `${claudeLock.distributionPolicy.provenancePrefix}@${report.results.claude.exactVersion}`
  )
  return report.results.claude
}

function probeAuthentication(tempHome) {
  const result = spawnSync(claudeExecutable, ['auth', 'status', '--json'], {
    encoding: 'utf8',
    env: {
      CLAUDE_CONFIG_DIR: claudeConfigDir,
      HOME: tempHome,
      LANG: 'C',
      LC_ALL: 'C',
      PATH: '/usr/bin:/bin',
      TMPDIR: tempHome
    },
    maxBuffer: 64 * 1024,
    shell: false,
    timeout: 30_000
  })
  let auth = null
  try {
    auth = JSON.parse(result.stdout)
  } catch {
    // The non-pass assertion below reports only the prerequisite code.
  }
  assert.equal(
    result.status === 0 && auth?.loggedIn === true,
    true,
    'P5_06_EXTERNAL_PREREQUISITE_CLAUDE_AUTH_MISSING'
  )
  return {
    loggedIn: true,
    authMethod: auth.authMethod,
    apiProvider: auth.apiProvider,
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
    if (terminalRunStatuses.has(latest?.status)) {
      assert.fail(`${label} reached an unexpected terminal state: ${terminalRunFailureSummary(latest)}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.fail(`${label} timed out with status ${String(latest?.status)}`)
}

async function wakeIssue(api, agentId, issueId, suffix) {
  return await api(
    'POST',
    `/api/agents/${agentId}/wakeup`,
    {
      source: 'on_demand',
      triggerDetail: 'manual',
      reason: `p5-06-${suffix}`,
      payload: { issueId },
      idempotencyKey: `p5-06-${suffix}-${crypto.randomUUID()}`,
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
            apiErrorStatus: result.api_error_status ?? null,
            isError: result.is_error ?? null,
            permissionDenialTools: Array.isArray(result.permission_denials)
              ? result.permission_denials.map((entry) => entry?.tool_name ?? null)
              : [],
            stopReason: result.stop_reason ?? result.stopReason ?? null,
            subtype: result.subtype ?? null,
            summaryTail: typeof result.summary === 'string' ? result.summary.slice(-1000) : null,
            terminalReason: result.terminal_reason ?? null
          }
  })
}

function repeatReadUntilStoppedInstructions() {
  return [
    'Begin immediately by using the Read tool on P5_MANAGED_PROOF.txt.',
    'After every result, use the Read tool on that same file again.',
    'Continue this exact read-only loop until the process is externally stopped.',
    'Do not finish, summarize, edit files, run shell commands, or use any other tool.'
  ].join(' ')
}

function collectClaudeToolNames(value, names) {
  if (Array.isArray(value)) {
    for (const item of value) collectClaudeToolNames(item, names)
    return
  }
  if (value === null || typeof value !== 'object') return
  if (value.type === 'tool_use' && typeof value.name === 'string') names.add(value.name)
  for (const child of Object.values(value)) collectClaudeToolNames(child, names)
}

function claudeToolNamesFromRunLog(runLog) {
  const stdoutChunks = []
  for (const line of String(runLog?.content ?? '').split('\n')) {
    if (line.length === 0) continue
    try {
      const record = JSON.parse(line)
      if (record?.stream === 'stdout' && typeof record.chunk === 'string') {
        stdoutChunks.push(record.chunk)
      }
    } catch {
      // The exact assertion below reports the closed set that could be decoded.
    }
  }
  const names = new Set()
  for (const line of stdoutChunks.join('').split('\n')) {
    if (line.length === 0) continue
    try {
      collectClaudeToolNames(JSON.parse(line), names)
    } catch {
      // Non-JSON Paperclip progress lines are not Claude tool events.
    }
  }
  return [...names].sort()
}

function assertCliActualTrace(trace, expectedWorktree) {
  const invoke = adapterInvokeEvent(trace)
  assert.equal(fs.realpathSync(invoke.payload.command), fs.realpathSync(claudeExecutable))
  assert.deepEqual(invoke.payload.commandArgs.slice(0, 5), [
    '--print',
    '-',
    '--output-format',
    'stream-json',
    '--verbose'
  ])
  assert.equal(invoke.payload.commandArgs.includes('--dangerously-skip-permissions'), false)
  const allowedToolsIndex = invoke.payload.commandArgs.indexOf('--allowedTools')
  assert.notEqual(allowedToolsIndex, -1)
  assert.equal(invoke.payload.commandArgs[allowedToolsIndex + 1], 'Skill Read')
  const toolsIndex = invoke.payload.commandArgs.indexOf('--tools')
  assert.notEqual(toolsIndex, -1)
  assert.equal(invoke.payload.commandArgs[toolsIndex + 1], 'Skill Read')
  const disallowedToolsIndex = invoke.payload.commandArgs.indexOf('--disallowedTools')
  assert.notEqual(disallowedToolsIndex, -1)
  assert.equal(invoke.payload.commandArgs[disallowedToolsIndex + 1], 'mcp__*')
  assert.equal(invoke.payload.cwd, expectedWorktree)
  const traceText = canonicalJson(trace)
  assert.doesNotMatch(traceText, /(?:acpx\.|claude-agent-acp|@agentclientprotocol)/i)
  return invoke
}

function createAgentPayload({ name, instructions, timeoutSec, desiredSkills = [] }) {
  return {
    name,
    adapterType: 'claude_local',
    adapterConfig: {
      command: claudeExecutable,
      dangerouslySkipPermissions: false,
      env: { CLAUDE_CONFIG_DIR: claudeConfigDir },
      extraArgs: ['--allowedTools', 'Skill Read'],
      graceSec: 2,
      maxTurnsPerRun: 8,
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
      description: 'P5-06 actual managed Claude integration fixture.',
      status: 'backlog',
      priority: 'medium',
      assigneeAgentId: agentId,
      executionWorkspacePreference: 'isolated_workspace'
    },
    [201]
  )
}

test(
  'actual embedded Claude CLI covers managed worktree, auth, Skill, continuity, cancel, timeout, cost, and ACPX reachability',
  { timeout: 600_000 },
  async (t) => {
    // Fail before compatibility, auth, fixture, or runtime work when the execution
    // environment forbids the loopback listener required by the actual Sidecar E2E.
    await allocatePort()
    const taskFixture = createTaskRoot()
    const taskRoot = taskFixture.root
    const userDataRoot = path.join(taskRoot, 'user-data')
    const authHome = path.join(taskRoot, 'auth-home')
    fs.mkdirSync(userDataRoot, { recursive: true })
    fs.mkdirSync(authHome, { recursive: true })
    let sidecar = null

    try {
      const compatibility = probeCompatibility()
      const authentication = probeAuthentication(authHome)
      const sourceRepository = createSourceRepository(taskRoot)
      const sourceHead = runGit(sourceRepository, ['rev-parse', 'HEAD'])
      sidecar = await startSidecar(userDataRoot, compatibility)
      const api = createApiClient(sidecar)

      const experimental = await api('PATCH', '/api/instance/settings/experimental', {
        enableIsolatedWorkspaces: true
      })
      assert.equal(experimental.enableIsolatedWorkspaces, true)

      const company = await api(
        'POST',
        '/api/companies',
        { name: 'P5-06 Managed Claude', budgetMonthlyCents: 0 },
        [201]
      )
      const project = await api(
        'POST',
        `/api/companies/${company.id}/projects`,
        {
          name: 'P5-06 Project',
          status: 'backlog',
          executionWorkspacePolicy: {
            enabled: true,
            defaultMode: 'isolated_workspace',
            allowIssueOverride: false,
            workspaceStrategy: {
              type: 'git_worktree',
              baseRef: 'HEAD',
              branchTemplate: 'p5-{{issue.identifier}}'
            }
          },
          workspace: {
            name: 'P5-06 Primary',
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
            'Use the Read tool on P5_MANAGED_PROOF.txt in the current workspace.',
            'Return the exact marker from that file without modifying any file.',
            ''
          ].join('\n'),
          sharingScope: 'company'
        },
        [201]
      )

      const successPrompt = [
        'This is an automated read-only verification.',
        `First use the Skill tool to invoke the Paperclip-managed skill named ${skillSlug}.`,
        'Then use the Read tool exactly as that skill directs.',
        'End with the exact marker you read from the proof file.',
        'Do not edit files, run shell commands, or update the Paperclip issue.'
      ].join(' ')
      const successAgent = await api(
        'POST',
        `/api/companies/${company.id}/agents`,
        createAgentPayload({
          name: 'P5 Claude Success',
          instructions: successPrompt,
          timeoutSec: 120,
          desiredSkills: [skill.key]
        }),
        [201]
      )
      assert.equal(successAgent.adapterConfig.engine, 'cli')

      await sidecar.authorize()
      const environmentProbe = await api(
        'POST',
        `/api/companies/${company.id}/adapters/claude_local/test-environment`,
        {
          adapterConfig: {
            command: claudeExecutable,
            dangerouslySkipPermissions: false,
            engine: 'cli',
            env: { CLAUDE_CONFIG_DIR: claudeConfigDir },
            cwd: sourceRepository,
            helloProbeTimeoutSec: 120
          }
        }
      )
      assert.equal(['pass', 'warn'].includes(environmentProbe.status), true)
      assert.equal(
        environmentProbe.checks.some((check) => check.code === 'claude_hello_probe_passed'),
        true,
        'actual environment probe must complete an authenticated Claude inference'
      )

      const successIssue = await createIssue(
        api,
        company.id,
        project.id,
        workspace.id,
        successAgent.id,
        'P5-06 success and continuity'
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
            notes: 'P5-06 continuity fixture keeps one explicit follow-up path.'
          }
        }
      })
      assert.equal(monitoredSuccessIssue.monitorNextCheckAt, '2099-01-01T00:00:00.000Z')
      const firstRun = await waitForTerminalRun(api, firstWake.id, 180_000, 'first managed run')
      assert.equal(
        firstRun.status,
        'succeeded',
        `first managed run failed: ${terminalRunFailureSummary(firstRun)}`
      )
      assert.equal(
        canonicalJson(firstRun.resultJson).includes(proofMarker),
        true,
        `first managed result omitted the proof marker: ${terminalRunFailureSummary(firstRun)}`
      )
      assert.equal(firstRun.usageJson.usageSource, 'per_run')
      assert.equal(firstRun.usageJson.outputTokens > 0, true)
      assert.equal(typeof firstRun.usageJson.costUsd, 'number')
      assert.equal(firstRun.usageJson.costUsd >= 0, true)
      assert.match(firstRun.sessionIdAfter, /^[0-9a-f-]{36}$/i)

      const firstTrace = await readRunTrace(api, firstRun.id)
      const firstWorktree = firstRun.contextSnapshot.paperclipWorkspace.worktreePath
      assert.equal(typeof firstWorktree, 'string')
      assert.notEqual(firstWorktree, sourceRepository)
      assert.equal(fs.statSync(firstWorktree).isDirectory(), true)
      assert.equal(runGit(firstWorktree, ['rev-parse', 'HEAD']), sourceHead)
      assert.equal(runGit(firstWorktree, ['rev-parse', '--is-inside-work-tree']), 'true')
      assert.equal(runGit(firstWorktree, ['branch', '--show-current']).startsWith('p5-'), true)
      const firstInvoke = assertCliActualTrace(firstTrace, firstWorktree)

      const firstLogText = canonicalJson(firstTrace.log)
      assert.equal(firstLogText.includes(proofMarker), true, 'run log omitted the proof marker')
      const toolNames = claudeToolNamesFromRunLog(firstTrace.log)
      assert.deepEqual(
        toolNames,
        ['Read', 'Skill'],
        `actual embedded tool surface escaped the locked read-only set: ${toolNames}`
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
      const secondTrace = await readRunTrace(api, secondRun.id)
      const secondInvoke = assertCliActualTrace(secondTrace, firstWorktree)
      const resumeIndex = secondInvoke.payload.commandArgs.indexOf('--resume')
      assert.equal(
        secondRun.sessionIdAfter,
        firstRun.sessionIdAfter,
        `managed Claude session changed: ${canonicalJson({
          commandArgs: secondInvoke.payload.commandArgs,
          firstSessionId: firstRun.sessionIdAfter,
          secondSessionId: secondRun.sessionIdAfter,
          usage: secondRun.usageJson
        })}`
      )
      assert.equal(secondRun.usageJson.sessionReused, true)
      assert.equal(typeof secondRun.usageJson.taskSessionReused, 'boolean')
      assert.notEqual(resumeIndex, -1)
      assert.equal(secondInvoke.payload.commandArgs[resumeIndex + 1], firstRun.sessionIdAfter)

      await waitForAgentSettled(api, successAgent.id, 60_000, 'resumed managed agent')

      const timeoutAgent = await api(
        'POST',
        `/api/companies/${company.id}/agents`,
        createAgentPayload({
          name: 'P5 Claude Timeout',
          instructions: repeatReadUntilStoppedInstructions(),
          timeoutSec: 1
        }),
        [201]
      )
      const timeoutIssue = await createIssue(
        api,
        company.id,
        project.id,
        workspace.id,
        timeoutAgent.id,
        'P5-06 timeout failure'
      )
      await sidecar.authorize()
      const timeoutWake = await wakeIssue(api, timeoutAgent.id, timeoutIssue.id, 'timeout')
      const timedOutRun = await waitForTerminalRun(
        api,
        timeoutWake.id,
        90_000,
        'timed out managed run'
      )
      assert.equal(['timed_out', 'failed'].includes(timedOutRun.status), true)
      assert.equal(timedOutRun.errorCode, 'timeout')

      await waitForAgentSettled(api, timeoutAgent.id, 60_000, 'timed out managed agent')

      const cancelAgent = await api(
        'POST',
        `/api/companies/${company.id}/agents`,
        createAgentPayload({
          name: 'P5 Claude Cancel',
          instructions: repeatReadUntilStoppedInstructions(),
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
        'P5-06 cancellation'
      )
      await sidecar.authorize()
      const cancelWake = await wakeIssue(api, cancelAgent.id, cancelIssue.id, 'cancel')
      const spawnedCancelRun = await waitForRun(
        api,
        cancelWake.id,
        (run) => run.status === 'running',
        90_000,
        'cancel run service-owned execution'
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

      const callGraphReceiptBytes = fs.readFileSync(callGraphReceiptPath)
      const callGraphReceipt = JSON.parse(callGraphReceiptBytes)
      assert.equal(callGraphReceipt.status, 'verified_static_only')
      const actualTraceBasis = {
        persistedEngine: successAgent.adapterConfig.engine,
        adapterEventType: 'adapter.invoke',
        commandDigest: sha256(fs.readFileSync(claudeExecutable)),
        commandArgvPrefix: firstInvoke.payload.commandArgs.slice(0, 5),
        acpxEventCount: firstTrace.events.filter((event) => /acpx/i.test(event.eventType)).length,
        acpxLogReferenceCount: (
          firstLogText.match(/acpx|claude-agent-acp|@agentclientprotocol/gi) ?? []
        ).length
      }
      assert.equal(actualTraceBasis.persistedEngine, 'cli')
      assert.equal(actualTraceBasis.acpxEventCount, 0)
      assert.equal(actualTraceBasis.acpxLogReferenceCount, 0)

      const acpxReachabilityReceipt = {
        schemaVersion: 1,
        receiptType: 'githave.paperclip.managed-engine-reachability.v1',
        adapterType: 'claude_local',
        sourceLockDigest: callGraphReceipt.authority.sourceLockCanonicalDigest,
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
          environment: environmentProbe.status,
          worktree: 'git_worktree',
          skillToolObserved: true,
          readToolObserved: true,
          verificationMarkerObserved: true,
          sessionContinuity: true,
          taskSessionReused: secondRun.usageJson.taskSessionReused,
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
