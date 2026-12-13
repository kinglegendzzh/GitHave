import { setTimeout as delay } from 'node:timers/promises'
import { checkLocalPort, createLocalProbe, localServiceAddress } from './localGoProbe.js'

const ERRORS = {
  ACCESS_DENIED: '当前窗口不能操作本地服务。',
  INVALID_CONFIG: '无法读取服务配置，请检查本地配置文件和端口。',
  PORT_IN_USE: '本地服务端口已被占用，请关闭冲突程序后重试。',
  SPAWN_FAILED: '无法启动本地服务，请检查安装文件及其执行权限。',
  SERVICE_EXITED: '服务意外退出，请查看服务日志后重试。',
  SERVICE_TIMEOUT: '等待服务响应超时，请查看服务日志或重试。',
  SERVICE_UNAVAILABLE: '服务暂时没有正常响应，请稍后重试。',
  UNVERIFIED_OWNER: '无法核实本地服务归属，请检查系统进程查询工具和权限。',
  AUTH_REQUIRED: '服务未通过身份验证，请检查登录状态。',
  START_CANCELLED: '本地服务已取消启动。',
  STOP_FAILED: '服务尚未退出，请稍后重试。'
}

export function serviceFailure(code) {
  return { ok: false, code, error: ERRORS[code] }
}

export function createLocalGoService({
  service,
  configPath,
  canStart,
  getToken,
  addressFor = localServiceAddress,
  checkPort = checkLocalPort,
  createProbe = createLocalProbe,
  startupTimeoutMs = 30000,
  stopTimeoutMs = 32000,
  pollMs = 250
}) {
  let active = null
  let starting = null
  let stopping = null
  let lastFailure = null

  function track(child, address) {
    child.tag = service
    const current = { child, probe: null, pending: null, stopping: false }
    active = current
    const dispose = (code) => {
      if (active !== current) return
      active = null
      lastFailure = current.stopping ? null : code
      current.probe?.close()
    }
    child.on('error', () => {
      // kill 失败同样会触发 error，有 PID 时仍要等待真实退出。
      if (!child.pid) dispose('SPAWN_FAILED')
    })
    child.once('exit', () => dispose('SERVICE_EXITED'))
    child.once('close', () => dispose(child.pid ? 'SERVICE_EXITED' : 'SPAWN_FAILED'))
    if (!child.pid) {
      dispose('SPAWN_FAILED')
      return null
    }
    current.probe = createProbe({ service, pid: child.pid, ...address, getToken })
    child.unref()
    return current
  }

  async function inspect(current) {
    if (current.stopping || current.child.killed) return 'STOP_FAILED'
    if (!current.pending) {
      current.pending = current.probe.check().finally(() => {
        current.pending = null
      })
    }
    const code = await current.pending
    if (current !== active || current.child.exitCode != null || current.child.signalCode != null) {
      return 'SERVICE_EXITED'
    }
    return current.stopping || current.child.killed ? 'STOP_FAILED' : code
  }

  async function begin(signal, launch) {
    if (active) return inspect(active)
    let address
    try {
      address = await addressFor(service, configPath)
    } catch {
      return 'INVALID_CONFIG'
    }
    if (signal.aborted) return 'START_CANCELLED'
    const conflict = await checkPort(address)
    if (conflict) return conflict
    if (signal.aborted || !canStart()) return 'START_CANCELLED'
    const current = track(launch(configPath), address)
    if (!current) return 'SPAWN_FAILED'
    const deadline = performance.now() + startupTimeoutMs
    do {
      const code = await inspect(current)
      if (code !== 'SERVICE_UNAVAILABLE' && code !== 'SERVICE_TIMEOUT') return code
      const remaining = deadline - performance.now()
      if (remaining <= 0) break
      await delay(Math.min(pollMs, remaining), undefined, { signal })
      if (active !== current) return 'SERVICE_EXITED'
    } while (performance.now() < deadline)
    return 'SERVICE_TIMEOUT'
  }

  function start(requestedPath, launch) {
    if (requestedPath !== configPath) return { ...serviceFailure('INVALID_CONFIG'), started: false }
    if (stopping || !canStart()) return { ...serviceFailure('START_CANCELLED'), started: false }
    if (starting) return starting.promise
    const controller = new AbortController()
    const promise = (async () => {
      let code
      try {
        code = await begin(controller.signal, launch)
      } catch {
        code = 'SPAWN_FAILED'
      }
      if (controller.signal.aborted) return { ...serviceFailure('START_CANCELLED'), started: false }
      starting = null
      lastFailure = code || (active ? null : 'SERVICE_EXITED')
      if (lastFailure) return { ...serviceFailure(lastFailure), started: false }
      return { ok: true, started: true, pid: active.child.pid }
    })()
    starting = { controller, promise }
    return promise
  }

  function stop() {
    if (stopping) return stopping
    starting?.controller.abort()
    starting = null
    lastFailure = null
    if (!active) return { ok: true, stopped: true }
    const current = active
    current.stopping = true
    current.probe.close()
    const child = current.child
    stopping = new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer)
        child.removeListener('exit', finish)
        child.removeListener('close', finish)
        resolve(
          active !== current
            ? { ok: true, stopped: true }
            : { ...serviceFailure('STOP_FAILED'), stopped: false }
        )
      }
      const timer = setTimeout(finish, stopTimeoutMs)
      child.once('exit', finish)
      child.once('close', finish)
      try {
        if (!child.killed && !child.kill('SIGTERM')) finish()
      } catch {
        finish()
      }
    }).finally(() => {
      stopping = null
    })
    return stopping
  }

  async function health() {
    const unavailable = { healthy: false, ok: false }
    if (stopping) return { ...unavailable, state: '正在停止' }
    if (starting) return { ...unavailable, state: '正在启动' }
    if (!active) {
      if (!lastFailure) return { ...unavailable, state: '已关闭' }
      const state = lastFailure === 'SERVICE_EXITED' ? '服务异常' : '启动失败'
      return { ...unavailable, state, ...serviceFailure(lastFailure) }
    }
    const current = active
    const code = await inspect(current)
    if (current !== active) return health()
    if (code)
      return { ...unavailable, state: '服务异常', pid: current.child.pid, ...serviceFailure(code) }
    return { ok: true, healthy: true, state: '已启动', pid: current.child.pid }
  }

  return { start, stop, health }
}
