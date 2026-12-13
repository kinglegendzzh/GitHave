import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
const runtimeManifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
const lockedNodePath = path.join(runtimeRoot, 'bin/node')
const cacheRoot = path.join(repositoryRoot, '.cache')

const runtimeFiles = Object.freeze({
  boardChatPolicy: 'server/dist/board-chat-policy.js',
  childEnvironment: 'server/node_modules/@paperclipai/adapter-utils/dist/child-env.js',
  embeddedPolicy: 'server/dist/embedded-policy.js',
  pluginWorker: 'server/dist/services/plugin-worker-manager.js',
  serverUtilities: 'server/node_modules/@paperclipai/adapter-utils/dist/server-utils.js',
  workspaceRuntime: 'server/dist/services/workspace-runtime.js'
})

const commonEnvironmentKeys = Object.freeze([
  'COLORTERM',
  'ComSpec',
  'HOME',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'NODE_ENV',
  'NODE_PATH',
  'PATH',
  'PATHEXT',
  'SHELL',
  'SystemRoot',
  'TEMP',
  'TERM',
  'TMP',
  'TMPDIR',
  'TZ',
  'USER',
  'USERNAME'
])

const agentEnvironmentKeys = new Set([
  ...commonEnvironmentKeys,
  'AGENT_HOME',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_BEDROCK_BASE_URL',
  'AWS_ACCESS_KEY_ID',
  'AWS_DEFAULT_REGION',
  'AWS_REGION',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'PAPERCLIP_AGENT_ID',
  'PAPERCLIP_API_BASE',
  'PAPERCLIP_API_BRIDGE_MODE',
  'PAPERCLIP_API_KEY',
  'PAPERCLIP_API_URL',
  'PAPERCLIP_APPROVAL_ID',
  'PAPERCLIP_APPROVAL_STATUS',
  'PAPERCLIP_BRIDGE_HOST',
  'PAPERCLIP_BRIDGE_MAX_BODY_BYTES',
  'PAPERCLIP_BRIDGE_MAX_QUEUE_DEPTH',
  'PAPERCLIP_BRIDGE_POLL_INTERVAL_MS',
  'PAPERCLIP_BRIDGE_PORT',
  'PAPERCLIP_BRIDGE_QUEUE_DIR',
  'PAPERCLIP_BRIDGE_RESPONSE_TIMEOUT_MS',
  'PAPERCLIP_BRIDGE_TOKEN',
  'PAPERCLIP_COMPANY_ID',
  'PAPERCLIP_HOME',
  'PAPERCLIP_INSTANCE_ID',
  'PAPERCLIP_ISSUE_WORK_MODE',
  'PAPERCLIP_LINKED_ISSUE_IDS',
  'PAPERCLIP_MULTI_PROJECT_WORKSPACE_SYNC',
  'PAPERCLIP_PROCESS_SESSION_COMMAND_B64',
  'PAPERCLIP_PROCESS_SESSION_DIR',
  'PAPERCLIP_RUN_ID',
  'PAPERCLIP_RUN_SCRATCH_DIR',
  'PAPERCLIP_SANDBOX_EXEC_CHANNEL',
  'PAPERCLIP_SCRATCH_DIR',
  'PAPERCLIP_TASK_ID',
  'PAPERCLIP_WAKE_COMMENT_ID',
  'PAPERCLIP_WAKE_PAYLOAD_JSON',
  'PAPERCLIP_WAKE_REASON',
  'PAPERCLIP_WORKSPACES_JSON',
  'PAPERCLIP_WORKSPACE_AUTHORITATIVE_ROOT',
  'PAPERCLIP_WORKSPACE_BRANCH',
  'PAPERCLIP_WORKSPACE_CWD',
  'PAPERCLIP_WORKSPACE_ID',
  'PAPERCLIP_WORKSPACE_REALIZATION_MODE',
  'PAPERCLIP_WORKSPACE_REPO_REF',
  'PAPERCLIP_WORKSPACE_REPO_URL',
  'PAPERCLIP_WORKSPACE_SOURCE',
  'PAPERCLIP_WORKSPACE_STRATEGY',
  'PAPERCLIP_WORKSPACE_WORKTREE_PATH'
])

const pluginEnvironmentKeys = new Set([...commonEnvironmentKeys, 'PAPERCLIP_PLUGIN_ID'])

const terminalEnvironmentKeys = new Set([
  ...commonEnvironmentKeys,
  'CI',
  'GIT_ASKPASS',
  'GIT_CONFIG_NOSYSTEM',
  'GIT_TERMINAL_PROMPT',
  'SSH_AUTH_SOCK'
])

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function createTaskRoot() {
  try {
    return fs.mkdtempSync(path.join(cacheRoot, 'p6-17a-descendant-env-'))
  } catch (error) {
    if (error?.code !== 'EPERM') throw error
    return fs.mkdtempSync(path.join(os.tmpdir(), 'p6-17a-descendant-env-'))
  }
}

function assertRuntimeIdentity() {
  const manifest = JSON.parse(fs.readFileSync(runtimeManifestPath, 'utf8'))
  const filesByPath = new Map(manifest.files.map((entry) => [entry.path, entry]))
  assert.equal(
    manifest.sourceLockDigest,
    'aeec5b085744a14dae477a4cd48ced4f06ff24c3992c742b917a12a67a6288eb'
  )
  for (const relativePath of Object.values(runtimeFiles)) {
    const entry = filesByPath.get(relativePath)
    assert.ok(entry, `${relativePath} is absent from the runtime manifest`)
    assert.equal(entry.sha256, sha256(fs.readFileSync(path.join(runtimeRoot, relativePath))))
  }
  assert.equal(fs.statSync(lockedNodePath).isFile(), true)
}

function writeEnvironmentProbe(taskRoot) {
  const probePath = path.join(taskRoot, 'environment-probe.mjs')
  fs.writeFileSync(
    probePath,
    String.raw`import childProcess from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const [reportRoot, role, depth] = process.argv.slice(2)
const environment = Object.fromEntries(Object.entries(process.env).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
fs.writeFileSync(new URL(role + '-' + depth + '.json', 'file://' + reportRoot.replaceAll('\\', '/') + '/'), JSON.stringify({ depth, environment, role }))
if (depth === 'child') {
  const result = childProcess.spawnSync(process.execPath, [fileURLToPath(import.meta.url), reportRoot, role, 'grandchild'], {
    encoding: 'utf8',
    env: process.env,
    shell: false
  })
  if (result.error) throw result.error
  if (result.signal || result.status !== 0) throw new Error('grandchild environment probe failed')
}
`
  )
  return probePath
}

function writePluginWorker(taskRoot, probePath) {
  const workerPath = path.join(taskRoot, 'plugin-worker.mjs')
  const source =
    `import childProcess from 'node:child_process'\n` +
    `import fs from 'node:fs'\n` +
    `import readline from 'node:readline'\n` +
    `const taskRoot = ${JSON.stringify(taskRoot)}\n` +
    `const probePath = ${JSON.stringify(probePath)}\n` +
    `const environment = Object.fromEntries(Object.entries(process.env).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))\n` +
    `fs.writeFileSync(${JSON.stringify(path.join(taskRoot, 'core-server-plugin-child.json'))}, JSON.stringify({ depth: 'child', environment, role: 'core-server-plugin' }))\n` +
    `const descendant = childProcess.spawnSync(process.execPath, [probePath, taskRoot, 'core-server-plugin', 'grandchild'], { encoding: 'utf8', env: process.env, shell: false })\n` +
    `if (descendant.error || descendant.signal || descendant.status !== 0) process.exit(71)\n` +
    `const lines = readline.createInterface({ input: process.stdin })\n` +
    `lines.on('line', (line) => {\n` +
    `  const request = JSON.parse(line)\n` +
    `  const result = request.method === 'initialize' ? { ok: true, supportedMethods: [] } : { ok: true }\n` +
    `  process.stdout.write(JSON.stringify({ id: request.id, jsonrpc: '2.0', result }) + '\\n')\n` +
    `  if (request.method === 'shutdown') setImmediate(() => process.exit(0))\n` +
    `})\n`
  fs.writeFileSync(workerPath, source)
  return workerPath
}

function readReport(taskRoot, role, depth) {
  const reportPath = path.join(taskRoot, `${role}-${depth}.json`)
  assert.equal(fs.existsSync(reportPath), true, `${role} ${depth} was not observed`)
  return JSON.parse(fs.readFileSync(reportPath, 'utf8'))
}

function assertClosedEnvironment(report, allowedKeys, canaries) {
  assert.equal(report.depth === 'child' || report.depth === 'grandchild', true)
  const keys = Object.keys(report.environment)
  const platformInjectedKeys = new Set(
    process.platform === 'darwin' ? ['__CF_USER_TEXT_ENCODING'] : []
  )
  const shellDerivedKeys = new Set(
    report.role === 'managed-terminal' ? ['LOGNAME', 'OLDPWD', 'PWD', 'SHLVL', '_'] : []
  )
  const hostControlledKeys = keys.filter(
    (key) => !platformInjectedKeys.has(key) && !shellDerivedKeys.has(key)
  )
  assert.equal(keys.length > 0, true, `${report.role} environment was empty`)
  assert.equal(
    hostControlledKeys.every((key) => allowedKeys.has(key)),
    true,
    `${report.role} received unallowlisted Host keys: ${hostControlledKeys
      .filter((key) => !allowedKeys.has(key))
      .join(', ')}`
  )
  if (process.platform === 'darwin') {
    assert.match(
      report.environment.__CF_USER_TEXT_ENCODING,
      /^0x[0-9a-f]+:0x[0-9a-f]+:0x[0-9a-f]+$/iu,
      'macOS platform environment injection changed shape'
    )
  }
  if (report.role === 'managed-terminal') {
    assert.equal(path.isAbsolute(report.environment.PWD), true)
    assert.equal(path.isAbsolute(report.environment.OLDPWD), true)
    assert.match(report.environment.SHLVL, /^(?:0|[1-9][0-9]*)$/u)
    assert.equal(report.environment.LOGNAME.length > 0, true)
    assert.equal(path.isAbsolute(report.environment._), true)
  }
  assert.equal(typeof report.environment.PATH, 'string')
  assert.equal(typeof report.environment.HOME, 'string')
  const serialized = JSON.stringify(report)
  for (const canary of canaries) {
    assert.doesNotMatch(serialized, new RegExp(canary.key, 'u'))
    assert.doesNotMatch(serialized, new RegExp(canary.value, 'u'))
  }
}

function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`
}

test(
  'actual embedded launch paths keep host and Guard canaries out of every child and grandchild',
  { timeout: 30_000 },
  async (t) => {
    assertRuntimeIdentity()
    const taskRoot = createTaskRoot()
    t.after(() => fs.rmSync(taskRoot, { force: true, recursive: true }))
    const probePath = writeEnvironmentProbe(taskRoot)
    const pluginWorkerPath = writePluginWorker(taskRoot, probePath)

    const randomSuffix = crypto.randomBytes(16).toString('hex')
    const unlistedCanary = {
      key: `GITHAVE_P6_17A_UNLISTED_${randomSuffix.toUpperCase()}`,
      value: crypto.randomBytes(32).toString('hex')
    }
    const guardCanary = {
      key: 'GITHAVE_PAPERCLIP_GUARD_SECRET',
      value: crypto.randomBytes(32).toString('hex')
    }
    const canaries = [unlistedCanary, guardCanary]
    const previousCanaryValues = new Map(canaries.map(({ key }) => [key, process.env[key]]))
    for (const { key, value } of canaries) process.env[key] = value
    t.after(() => {
      for (const [key, value] of previousCanaryValues) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })

    const serverUtilities = await import(
      pathToFileURL(path.join(runtimeRoot, runtimeFiles.serverUtilities)).href
    )
    for (const role of ['claude-agent', 'codex-agent']) {
      const result = await serverUtilities.runChildProcess(
        `p6-17a-${role}`,
        lockedNodePath,
        [probePath, taskRoot, role, 'child'],
        {
          cwd: taskRoot,
          env: {
            HOME: taskRoot,
            LANG: 'C',
            PAPERCLIP_AGENT_ID: `${role}-id`,
            PAPERCLIP_RUN_ID: `${role}-run`,
            PATH: path.dirname(lockedNodePath),
            TMPDIR: taskRoot,
            [guardCanary.key]: guardCanary.value,
            [unlistedCanary.key]: unlistedCanary.value
          },
          graceSec: 1,
          onLog: async () => {},
          timeoutSec: 10
        }
      )
      assert.equal(result.exitCode, 0, result.stderr)
      assert.equal(result.signal, null)
      assert.equal(result.timedOut, false)
      assertClosedEnvironment(readReport(taskRoot, role, 'child'), agentEnvironmentKeys, canaries)
      assertClosedEnvironment(
        readReport(taskRoot, role, 'grandchild'),
        agentEnvironmentKeys,
        canaries
      )
    }

    const pluginWorkerModule = await import(
      pathToFileURL(path.join(runtimeRoot, runtimeFiles.pluginWorker)).href
    )
    const pluginHandle = pluginWorkerModule.createPluginWorkerHandle('p6-17a-plugin', {
      apiVersion: 1,
      autoRestart: false,
      config: {},
      entrypointPath: pluginWorkerPath,
      env: {
        HOME: taskRoot,
        LANG: 'C',
        PATH: path.dirname(lockedNodePath),
        TMPDIR: taskRoot,
        [guardCanary.key]: guardCanary.value,
        [unlistedCanary.key]: unlistedCanary.value
      },
      hostHandlers: {},
      instanceInfo: { instanceId: 'p6-17a' },
      manifest: { id: 'p6-17a-plugin' },
      rpcTimeoutMs: 5_000
    })
    await pluginHandle.start()
    assert.equal(pluginHandle.status, 'running')
    await pluginHandle.stop()
    assert.equal(pluginHandle.status, 'stopped')
    assertClosedEnvironment(
      readReport(taskRoot, 'core-server-plugin', 'child'),
      pluginEnvironmentKeys,
      canaries
    )
    assertClosedEnvironment(
      readReport(taskRoot, 'core-server-plugin', 'grandchild'),
      pluginEnvironmentKeys,
      canaries
    )

    const workspaceRuntime = await import(
      pathToFileURL(path.join(runtimeRoot, runtimeFiles.workspaceRuntime)).href
    )
    await workspaceRuntime.runWorkspaceJobForControl({
      actor: { id: 'p6-17a-actor' },
      adapterEnv: {
        GIT_TERMINAL_PROMPT: '0',
        [guardCanary.key]: guardCanary.value,
        [unlistedCanary.key]: unlistedCanary.value
      },
      command: {
        command: [
          shellQuote(lockedNodePath),
          shellQuote(probePath),
          shellQuote(taskRoot),
          'managed-terminal',
          'child'
        ].join(' '),
        cwd: '.',
        name: 'P6-17A managed terminal environment probe'
      },
      issue: { id: 'p6-17a-issue' },
      recorder: null,
      workspace: { cwd: taskRoot, projectId: 'p6-17a-project' }
    })
    assertClosedEnvironment(
      readReport(taskRoot, 'managed-terminal', 'child'),
      terminalEnvironmentKeys,
      canaries
    )
    assertClosedEnvironment(
      readReport(taskRoot, 'managed-terminal', 'grandchild'),
      terminalEnvironmentKeys,
      canaries
    )

    const boardChatSentinel = path.join(taskRoot, 'board-chat-child-created')
    const claudeSentinel = path.join(taskRoot, 'claude')
    fs.writeFileSync(
      claudeSentinel,
      `#!/bin/sh\nprintf spawned > ${shellQuote(boardChatSentinel)}\n`,
      { mode: 0o755 }
    )
    const embeddedPolicyModule = await import(
      pathToFileURL(path.join(runtimeRoot, runtimeFiles.embeddedPolicy)).href
    )
    const boardChatPolicyModule = await import(
      pathToFileURL(path.join(runtimeRoot, runtimeFiles.boardChatPolicy)).href
    )
    const embeddedPolicy = embeddedPolicyModule.resolveEmbeddedPolicy({
      GITHAVE_PAPERCLIP_EMBEDDED_PROFILE: 'githave-embedded-v1'
    })
    const boardChatPolicy = boardChatPolicyModule.resolveBoardChatPolicy(embeddedPolicy)
    assert.deepEqual(boardChatPolicy, {
      apiEnabled: false,
      directClaudeSpawn: false,
      permissionPolicy: 'disabled',
      profile: 'embedded',
      uiEnabled: false
    })
    assert.throws(
      () => boardChatPolicyModule.assertBoardChatDirectSpawnAllowed(boardChatPolicy),
      (error) => error?.code === 'BOARD_CHAT_DISABLED'
    )
    assert.equal(
      fs.existsSync(boardChatSentinel),
      false,
      'Board Chat disabled path created a child process'
    )
  }
)
