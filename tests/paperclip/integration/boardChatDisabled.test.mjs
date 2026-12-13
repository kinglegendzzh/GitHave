import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const runtimeRoot = path.join(repositoryRoot, `.paperclip-dist/darwin-${process.arch}/runtime`)
const runtimeManifestPath = path.join(runtimeRoot, 'runtime-manifest.json')
const lifecycleDriverPath = path.join(repositoryRoot, 'scripts/paperclip/verify-runtime.mjs')
const cacheRoot = path.join(repositoryRoot, '.cache')
const expectedBundleExports = Object.freeze([
  'EMBEDDED_UI_RUNTIME_PLUGIN_ERROR',
  'createEmbeddedMountController',
  'mountPaperclipEmbed',
  'resolveEmbeddedLocation'
])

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

function createTaskRoot() {
  try {
    return fs.mkdtempSync(path.join(cacheRoot, 'p5-08-board-chat-disabled-'))
  } catch (error) {
    if (error?.code !== 'EPERM') throw error
    return fs.mkdtempSync(path.join(os.tmpdir(), 'p5-08-board-chat-disabled-'))
  }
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
        reject(new Error('P5_08_EXTERNAL_PREREQUISITE_LOOPBACK_LISTEN_DENIED', { cause: error }))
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

async function startSidecar(userDataRoot) {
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
  const child = spawn(
    path.join(runtimeRoot, 'bin/node'),
    [lifecycleDriverPath, '--internal-supervisor-without-authority'],
    {
      cwd: runtimeRoot,
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin' },
      detached: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'pipe']
    }
  )
  let output = ''
  child.stderr.on('data', (chunk) => {
    output = `${output}${chunk.toString('utf8')}`.slice(-256 * 1024)
  })
  child.stdio[3].end(Buffer.from(canonicalJson(launch)))
  child.stdio[5].end(guardSecret)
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
    throw new Error(
      `actual Sidecar failed to start: ${output
        .replaceAll(runtimeRoot, '<runtime>')
        .replaceAll(userDataRoot, '<user-data>')
        .slice(-4096)}`,
      { cause: error }
    )
  }
  return {
    child,
    control: child.stdio[4],
    guardSecret,
    baseUrl: `http://127.0.0.1:${serverPort}`,
    headers: Object.freeze({
      origin: 'githave://paperclip',
      'x-githave-paperclip-session': guardSecret.toString('base64url')
    }),
    getOutput: () => output
  }
}

async function stopSidecar(sidecar) {
  if (!sidecar) return
  sidecar.control.end(Buffer.from('stop\n'))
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

async function request(sidecar, method, requestPath, body) {
  const response = await fetch(`${sidecar.baseUrl}${requestPath}`, {
    method,
    headers: {
      ...sidecar.headers,
      ...(body === undefined ? {} : { 'content-type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30_000)
  })
  const text = await response.text()
  return {
    status: response.status,
    bodyDigest: sha256(text),
    contentType: response.headers.get('content-type')
  }
}

function assertActualEmbeddedBundleClosed(manifest) {
  const bundleEntry = manifest.files.find((entry) => entry.path === manifest.uiIife)
  assert.ok(bundleEntry)
  const bundleBytes = fs.readFileSync(path.join(runtimeRoot, manifest.uiIife))
  assert.equal(sha256(bundleBytes), bundleEntry.sha256)
  assert.equal(bundleBytes.length, bundleEntry.size)
  const transportCalls = []
  const context = {
    console,
    setTimeout,
    clearTimeout,
    setImmediate,
    clearImmediate,
    queueMicrotask,
    structuredClone,
    addEventListener() {},
    removeEventListener() {},
    AbortController,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    ReadableStream,
    TransformStream,
    Request,
    Response,
    Headers,
    performance: { now: () => 0 },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {}
    }),
    navigator: {
      language: 'en-US',
      platform: 'GitHaveTest',
      userAgent: 'GitHaveTest'
    },
    document: {
      documentElement: { style: {} },
      createElement(tagName) {
        return {
          tagName: String(tagName).toUpperCase(),
          style: {},
          setAttribute() {},
          appendChild() {},
          removeChild() {}
        }
      }
    },
    paperclipHost: {
      lifecycle: {
        onHostEvent(handler) {
          context.lifecycleHandler = handler
        }
      },
      transport: new Proxy(
        {},
        {
          get(_target, key) {
            return (...args) => {
              transportCalls.push({ key, args })
              throw new Error('embedded initialization must not call transport')
            }
          }
        }
      )
    }
  }
  context.globalThis = context
  context.window = context
  context.self = context
  vm.runInNewContext(bundleBytes.toString('utf8'), context, { timeout: 5_000 })
  assert.deepEqual(
    Object.keys(context.GitHavePaperclipCore).sort(),
    [...expectedBundleExports].sort()
  )
  assert.equal(typeof context.lifecycleHandler, 'function')
  assert.deepEqual(transportCalls, [])
  assert.throws(
    () =>
      context.GitHavePaperclipCore.resolveEmbeddedLocation({
        entityIds: {},
        revision: 1,
        view: 'board-chat'
      }),
    (error) => error?.code === 'INVALID_LIFECYCLE'
  )
  return {
    bundleDigest: bundleEntry.sha256,
    exportedKeys: Object.keys(context.GitHavePaperclipCore).sort()
  }
}

test(
  'embedded Sidecar keeps Board Chat UI, action, API, and direct Claude spawn unreachable',
  { timeout: 180_000 },
  async (t) => {
    await allocatePort()
    const manifestBytes = fs.readFileSync(runtimeManifestPath)
    const manifest = JSON.parse(manifestBytes)
    const bundleEvidence = assertActualEmbeddedBundleClosed(manifest)
    const embeddedPolicyModule = await import(
      `${pathToFileURL(path.join(runtimeRoot, 'server/dist/embedded-policy.js')).href}?p5-08`
    )
    const boardChatPolicyModule = await import(
      `${pathToFileURL(path.join(runtimeRoot, 'server/dist/board-chat-policy.js')).href}?p5-08`
    )
    const policy = boardChatPolicyModule.resolveBoardChatPolicy(
      embeddedPolicyModule.GITHAVE_EMBEDDED_POLICY
    )
    assert.deepEqual(policy, {
      apiEnabled: false,
      directClaudeSpawn: false,
      permissionPolicy: 'disabled',
      profile: 'embedded',
      uiEnabled: false
    })
    assert.throws(
      () => boardChatPolicyModule.assertBoardChatDirectSpawnAllowed(policy),
      (error) => error?.code === 'BOARD_CHAT_DISABLED'
    )

    const taskRoot = createTaskRoot()
    const userDataRoot = path.join(taskRoot, 'user-data')
    fs.mkdirSync(userDataRoot, { recursive: true })
    let sidecar = null
    try {
      sidecar = await startSidecar(userDataRoot)
      const beforeFlag = await request(sidecar, 'POST', '/api/board/chat/stream', {
        companyId: 'company-board-chat-disabled',
        prompt: 'must not spawn Claude'
      })
      assert.equal(beforeFlag.status, 404)

      const enableFlag = await request(sidecar, 'PATCH', '/api/instance/settings/experimental', {
        enableConferenceRoomChat: true
      })
      assert.equal(enableFlag.status, 200)
      const afterFlag = await request(sidecar, 'POST', '/api/board/chat/stream', {
        companyId: 'company-board-chat-disabled',
        prompt: 'must still not spawn Claude'
      })
      assert.equal(afterFlag.status, 404)
      assert.doesNotMatch(sidecar.getOutput(), /board\/chat\/stream spawn|board chat.*spawn/i)

      t.diagnostic(
        canonicalJson({
          schemaVersion: 1,
          status: 'verified',
          runtimeManifestDigest: sha256(manifestBytes),
          bundle: bundleEvidence,
          embeddedPolicy: policy,
          apiBeforeExperimentalFlag: beforeFlag,
          apiAfterExperimentalFlag: afterFlag,
          directClaudeSpawn: 'BOARD_CHAT_DISABLED'
        })
      )
    } finally {
      await stopSidecar(sidecar)
      fs.rmSync(taskRoot, { recursive: true, force: true })
    }
  }
)
