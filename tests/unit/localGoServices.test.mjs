import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { setImmediate as nextTick } from 'node:timers/promises'
import {
  checkLocalPort,
  createLocalProbe,
  localServiceAddress,
  matchesSocketOwner
} from '../../src/main/lib/localGoProbe.js'
import { createLocalGoService } from '../../src/main/lib/localGoService.js'
import { initializeApp } from '../../src/renderer/src/utils/app-initializer.js'
import { restartFmHttp } from '../../src/renderer/src/composables/restartFmHttp.js'

const configPath = 'test/fm.yaml'
const hosts = ['127.0.0.1']
const service = 'fm_http'

function pending() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { resolve, promise }
}

function fixture(options = {}) {
  const children = []
  const launch = (config) => {
    assert.equal(config, configPath)
    const child = new EventEmitter()
    child.pid = children.length + 1
    child.unref = () => {}
    child.kill = (signal) => {
      assert.equal(signal, 'SIGTERM')
      child.killed = true
      queueMicrotask(() => child.emit('exit'))
      return true
    }
    children.push(child)
    return child
  }
  const local = createLocalGoService({
    service,
    configPath,
    canStart: () => true,
    addressFor: async () => ({ hosts, port: 5566 }),
    checkPort: async () => null,
    createProbe: () => ({ check: async () => null, close() {} }),
    startupTimeoutMs: 1000,
    pollMs: 1,
    ...options
  })
  return { ...local, children, launch, start: (path = configPath) => local.start(path, launch) }
}

test('双窗口共享一次启动，pid 存在时仍等待探测，健康字段直接适配引擎重启', async () => {
  const ready = pending()
  let checks = 0
  const local = fixture({
    createProbe: () => ({
      check: async () => (++checks === 1 ? 'SERVICE_UNAVAILABLE' : ready.promise),
      close() {}
    })
  })
  const first = local.start()
  const second = local.start()
  await nextTick()
  assert.equal(local.children.length, 1)
  assert.equal((await local.health()).healthy, false)
  assert.equal((await local.health()).state, '正在启动')
  ready.resolve(null)
  assert.deepEqual(await first, { ok: true, started: true, pid: 1 })
  assert.deepEqual(await second, await first)
  assert.deepEqual(await local.health(), { ok: true, healthy: true, state: '已启动', pid: 1 })
  await local.start()
  assert.equal(local.children.length, 1)

  const result = await restartFmHttp({
    startFn: local.start,
    stopFn: local.stop,
    healthFn: local.health,
    sleepFn: async () => {},
    now: Date.now,
    drainMs: 0
  })
  assert.equal(result.ok, true)
  assert.equal(result.attempts, 1)
  assert.equal(local.children.length, 2)
  assert.equal(local.children[0].killed, true)
})

test('中途停止和退出应用均阻止迟到的启动，拒绝其他配置路径', async () => {
  const gate = pending()
  let allowed = true
  const local = fixture({ checkPort: () => gate.promise, canStart: () => allowed })
  assert.equal((await local.start('/tmp/other.yaml')).code, 'INVALID_CONFIG')
  const cancelled = local.start()
  await nextTick()
  assert.equal((await local.stop()).stopped, true)
  const exiting = local.start()
  await nextTick()
  allowed = false
  gate.resolve(null)
  for (const result of [await cancelled, await exiting, await local.start()]) {
    assert.equal(result.started, false)
    assert.equal(result.code, 'START_CANCELLED')
  }
  assert.equal(local.children.length, 0)
})

test('启动中的探测结果不能在停止后复活旧进程，重试不受旧 close 干扰', async () => {
  const gate = pending()
  const local = fixture({
    createProbe: ({ pid }) => ({ check: async () => (pid === 1 ? gate.promise : null), close() {} })
  })
  const old = local.start()
  await nextTick()
  const stop = local.stop()
  assert.equal((await local.start()).started, false)
  assert.equal((await stop).stopped, true)
  const next = await local.start()
  assert.equal(next.pid, 2)
  local.children[0].emit('close')
  gate.resolve(null)
  assert.equal((await old).code, 'START_CANCELLED')
  assert.equal((await local.health()).pid, 2)
})

test('停止超时不丢失句柄，不误报退出，也不拉起第二个进程', async () => {
  const local = fixture({ stopTimeoutMs: 5 })
  await local.start()
  local.children[0].kill = () => true
  assert.deepEqual(
    await Promise.all([local.stop(), local.stop()]).then((rows) => rows.map((r) => r.stopped)),
    [false, false]
  )
  assert.equal((await local.health()).healthy, false)
  assert.equal((await local.start()).code, 'STOP_FAILED')
  assert.equal(local.children.length, 1)
  local.children[0].emit('exit')
  assert.equal((await local.health()).state, '已关闭')
})

test('启动失败、运行中异常退出均能重试，错误详情不回传', async () => {
  const local = fixture()
  const failure = createLocalGoService({
    service,
    configPath,
    canStart: () => true,
    addressFor: async () => ({}),
    checkPort: async () => null,
    createProbe: () => ({ check: async () => null, close() {} })
  })
  const result = await failure.start(configPath, () => {
    const child = new EventEmitter()
    queueMicrotask(() => child.emit('error', new Error('private-detail')))
    return child
  })
  assert.equal(result.code, 'SPAWN_FAILED')
  assert.doesNotMatch(JSON.stringify(result), /private-detail/)
  assert.equal((await failure.start(configPath, local.launch)).started, true)
  local.children[0].emit('exit', 1)
  assert.equal((await failure.health()).code, 'SERVICE_EXITED')
  assert.equal((await failure.start(configPath, local.launch)).pid, 2)
})

test('未就绪时启动有界超时，后续服务恢复无需重启', async () => {
  let failure = 'SERVICE_UNAVAILABLE'
  const local = fixture({
    startupTimeoutMs: 5,
    createProbe: () => ({ check: async () => failure, close() {} })
  })
  assert.equal((await local.start()).code, 'SERVICE_TIMEOUT')
  assert.equal((await local.health()).healthy, false)
  failure = null
  assert.equal((await local.health()).healthy, true)
  assert.equal(local.children.length, 1)
})

async function listen(t, handler) {
  const server = createServer(handler)
  server.listen(0, hosts[0])
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return server.address().port
}

test('冲突端口保留原监听者，不接管同名服务', async (t) => {
  const port = await listen(t, (_, res) => res.end('{"status":"OK"}'))
  const local = fixture({ addressFor: async () => ({ hosts, port }), checkPort: checkLocalPort })
  assert.equal((await local.start()).code, 'PORT_IN_USE')
  assert.equal((await local.health()).healthy, false)
  assert.equal((await local.stop()).stopped, true)
  assert.equal(await checkLocalPort({ hosts, port }), 'PORT_IN_USE')
  assert.equal(local.children.length, 0)
})

test('真实子进程 HTTP 连接先验证 PID，重新认证时仅在受管连接发送新凭据', async (t) => {
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import {createServer} from 'node:http'
    let requests = 0
    const server = createServer((req,res) => {
      ++requests
      if (req.url !== '/api/health' || requests > 2) return res.writeHead(500).end()
      if (req.headers.authorization !== 'Bearer sample') return res.writeHead(401).end()
      res.end('{"code":0,"message":"OK"}')
    })
    server.listen(0,'127.0.0.1',()=>console.log(server.address().port))
  `
    ],
    { env: {}, stdio: ['ignore', 'pipe', 'ignore'] }
  )
  t.after(() => child.kill())
  const [out] = await once(child.stdout, 'data')
  const port = Number(out.toString())
  let token = 'expired'
  const options = { service, port, hosts, getToken: () => token, timeoutMs: 5000 }
  const wrong = createLocalProbe({ ...options, pid: process.pid })
  const trusted = createLocalProbe({ ...options, pid: child.pid })
  t.after(() => {
    wrong.close()
    trusted.close()
  })
  assert.equal(await wrong.check(), 'UNVERIFIED_OWNER')
  assert.equal(await trusted.check(), 'AUTH_REQUIRED')
  token = 'sample'
  assert.equal(await trusted.check(), null)
})

test('真实回环响应区分核心、消息和索引服务，拒绝重定向、异常正文和超限响应', async (t) => {
  let reply = (res) => res.end('{"status":"OK"}')
  const paths = []
  const port = await listen(t, (req, res) => {
    paths.push(req.url)
    assert.equal(req.headers.authorization, undefined)
    reply(res)
  })
  const probeFor = (service) => {
    const probe = createLocalProbe({ service, port, hosts, pid: process.pid, timeoutMs: 5000 })
    t.after(() => probe.close())
    return probe
  }
  const app = probeFor('app')
  const bot = probeFor('bot')
  const index = probeFor('fm_http')
  assert.equal(await app.check(), null)
  assert.equal(await index.check(), 'SERVICE_UNAVAILABLE')
  reply = (res) => res.end('Hello, BotGo is running!\n')
  assert.equal(await bot.check(), null)
  assert.deepEqual(paths, ['/health', '/api/health', '/'])
  for (const body of ['<html>error</html>', '{"code":1,"message":"OK"}', 'x'.repeat(5000)]) {
    reply = (res) => res.end(body)
    assert.equal(await index.check(), 'SERVICE_UNAVAILABLE')
  }
  reply = (res) => res.writeHead(302, { location: '/other' }).end()
  assert.equal(await index.check(), 'SERVICE_UNAVAILABLE')
  assert.equal(paths.includes('/other'), false)
})

test('读取响应中途挂起也会超时', async (t) => {
  const port = await listen(t, (_, res) => res.write('{"code":'))
  const probe = createLocalProbe({ service, port, hosts, pid: process.pid, timeoutMs: 2000 })
  t.after(() => probe.close())
  assert.equal(await probe.check(), 'SERVICE_TIMEOUT')
})

test('Windows 与 Unix 连接记录匹配完整地址、双端口和 PID', () => {
  const keys = { pid: 42, host: '::1', port: 5566, clientPort: 50023 }
  const output = ' TCP   [::1]:5566   [::1]:50023   ESTABLISHED    42\r\n'
  assert.equal(matchesSocketOwner({ ...keys, output, windows: true }), true)
  assert.equal(matchesSocketOwner({ ...keys, output, windows: true, pid: 2 }), false)
  assert.equal(matchesSocketOwner({ ...keys, output, windows: true, port: 566 }), false)
  const unix = 'p42\nf22\nn[::1]:5566->[::1]:50023\n'
  assert.equal(matchesSocketOwner({ ...keys, output: unix }), true)
  assert.equal(matchesSocketOwner({ ...keys, output: unix.replace('f22', 'p43') }), false)
  assert.equal(
    matchesSocketOwner({
      ...keys,
      windows: true,
      output: output.replace('ESTABLISHED', 'TIME_WAIT')
    }),
    false
  )
  assert.equal(matchesSocketOwner({ ...keys, output: unix, clientPort: 50024 }), false)
})

test('固定本机配置与明确的 IPC 入口，启动不再按端口清理其他进程', async () => {
  const example = new URL('../../bin/config.example.yaml', import.meta.url)
  assert.deepEqual(await localServiceAddress('app', example), { hosts, port: 19151 })
  assert.deepEqual(await localServiceAddress('bot', example), { hosts, port: 19150 })
  const main = await readFile(new URL('../../src/main/index.js', import.meta.url), 'utf8')
  assert.doesNotMatch(main, /killPort\(|clearOccupiedPorts\(|require\('kill-port'\)/)
  for (const action of ['startLocalService', 'stopLocalService', 'checkLocalService']) {
    const start = main.indexOf('function ' + action + '(')
    assert.notEqual(start, -1)
    assert.match(main.slice(start, start + 180), /getTrustedWorkspaceWindow\(event\)/)
  }
})

test('先恢复登录，索引就绪后再读取引擎配置，核心服务仍能独立初始化', async () => {
  const events = []
  const login = pending()
  const core = pending()
  const index = pending()
  const electron = {
    checkAppHealth: async () => ({ healthy: false }),
    checkFmHttpHealth: async () => ({ healthy: false }),
    sysConfig: async () => ({ configPath: 'app' }),
    fmConfig: async () => ({ configPath: 'fm' }),
    startApp: (path) => {
      events.push(path)
      return core.promise
    },
    startFmHttp: (path) => {
      events.push(path)
      return index.promise
    }
  }
  const run = () =>
    initializeApp({
      electron,
      restoreToken: () => login.promise,
      loadEngineConfig: () => events.push('load')
    })
  const boot = run()
  await nextTick()
  assert.deepEqual(events, [])
  login.resolve(true)
  await nextTick()
  assert.deepEqual(events, ['app', 'fm'])
  index.resolve({ started: true, ok: true })
  await nextTick()
  assert.deepEqual(events, ['app', 'fm', 'load'])
  core.resolve({ started: true, ok: true })
  await boot
  events.length = 0
  electron.startFmHttp = async () => ({ started: false, ok: false, code: 'SERVICE_EXITED' })
  await run()
  assert.deepEqual(events, ['app'])
})
