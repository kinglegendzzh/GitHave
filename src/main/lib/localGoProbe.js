import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { Agent, get } from 'node:http'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { load, JSON_SCHEMA } from 'js-yaml'

const runFile = promisify(execFile)
const ROUTES = { app: '/health', bot: '/', fm_http: '/api/health' }
const MAX_BYTES = 4096
export const FM_PORT = 5566

export async function localServiceAddress(service, configPath) {
  if (service === 'fm_http') return { port: FM_PORT, hosts: ['127.0.0.1', '::1'] }
  const config = load(await readFile(configPath, 'utf8'), { schema: JSON_SCHEMA })
  const rawPort = service === 'app' ? config?.http_port : config?.listen_port
  const port = Number(rawPort)
  if (
    !['string', 'number'].includes(typeof rawPort) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (service === 'app' && port !== 19151)
  ) {
    throw new Error('INVALID_CONFIG')
  }
  return { port, hosts: config.listen_ip === '::1' && service === 'bot' ? ['::1'] : ['127.0.0.1'] }
}

function connect({ host, port, signal }) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port })
    const cancel = () => socket.destroy(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    const detach = () => signal.removeEventListener('abort', cancel)
    socket.once('connect', detach)
    socket.once('close', detach)
    socket.on('error', reject)
    socket.once('connect', () => resolve(socket))
  })
}

export async function checkLocalPort({ hosts, port }) {
  for (const host of hosts) {
    try {
      const socket = await connect({ host, port, signal: AbortSignal.timeout(750) })
      socket.destroy()
      return 'PORT_IN_USE'
    } catch (error) {
      if (error.code === 'ECONNREFUSED') continue
      if (host === '::1' && ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'ENETUNREACH'].includes(error.code)) {
        continue
      }
      return 'SERVICE_UNAVAILABLE'
    }
  }
  return null
}

export function matchesSocketOwner({ output, windows, pid, host, port, clientPort }) {
  const address = host === '::1' ? '[::1]' : '127.0.0.1'
  const server = address + ':' + port
  const client = address + ':' + clientPort
  const lines = output.split(/\r?\n/)
  if (windows) {
    return lines.some((line) => {
      const [protocol, local, remote, state, owner] = line.trim().split(/\s+/)
      return (
        protocol === 'TCP' &&
        local === server &&
        remote === client &&
        state === 'ESTABLISHED' &&
        owner === String(pid)
      )
    })
  }
  let owner = ''
  for (const line of lines) {
    if (line.startsWith('p')) owner = line
    if (owner === 'p' + pid && line === 'n' + server + '->' + client) return true
  }
  return false
}

async function ownsSocket({ socket, pid, signal }) {
  const host = socket.remoteAddress
  const port = socket.remotePort
  const clientPort = socket.localPort
  if (!port || !clientPort || !Number.isSafeInteger(pid) || pid <= 0) return false
  const windows = process.platform === 'win32'
  const file = windows
    ? join(process.env.SystemRoot, 'System32', 'netstat.exe')
    : process.platform === 'darwin'
      ? '/usr/sbin/lsof'
      : '/usr/bin/lsof'
  const args = windows
    ? ['-ano', '-p', host === '::1' ? 'tcpv6' : 'tcp']
    : ['-nP', '-a', '-p', String(pid), '-iTCP:' + port, '-sTCP:ESTABLISHED', '-Fn']
  const { stdout } = await runFile(file, args, { windowsHide: true, signal, timeout: 1200 })
  return matchesSocketOwner({ output: stdout, windows, pid, host, port, clientPort })
}

function matchesHealth(service, body) {
  if (service === 'bot') return body.trim() === 'Hello, BotGo is running!'
  const data = JSON.parse(body)
  if (service === 'app') return data?.status === 'OK'
  return service === 'fm_http' && data?.code === 0 && data?.message === 'OK'
}

export function createLocalProbe({ service, pid, hosts, port, getToken, timeoutMs = 1800 }) {
  const agent = new Agent({ keepAlive: true, maxSockets: 1, timeout: 15000 })
  let closed = false

  async function verifiedConnection(host) {
    const signal = AbortSignal.timeout(timeoutMs)
    const socket = await connect({ host, port, signal })
    // 仅在建连时核验对端，HTTP 保活复用同一连接。核验前不得发出请求头。
    try {
      if ((await ownsSocket({ socket, pid, signal })) && !closed && !socket.destroyed) {
        return socket
      }
    } catch (error) {
      if (signal.aborted) {
        socket.destroy()
        throw error
      }
    }
    socket.destroy()
    throw Object.assign(new Error('UNVERIFIED_OWNER'), { code: 'UNVERIFIED_OWNER' })
  }

  agent.createConnection = ({ host }, callback) => {
    verifiedConnection(host).then((socket) => callback(null, socket), callback)
  }

  async function check() {
    if (closed) return 'SERVICE_EXITED'
    const signal = AbortSignal.timeout(timeoutMs)
    for (const host of hosts) {
      try {
        const token = service === 'fm_http' ? getToken?.() : ''
        const response = await new Promise((resolve, reject) => {
          const request = get(
            {
              host,
              port,
              agent,
              path: ROUTES[service],
              signal,
              maxHeaderSize: MAX_BYTES,
              headers: token ? { Authorization: 'Bearer ' + token } : {}
            },
            resolve
          )
          request.once('error', reject)
        })
        if (response.statusCode !== 200) {
          response.destroy()
          return [401, 403].includes(response.statusCode) ? 'AUTH_REQUIRED' : 'SERVICE_UNAVAILABLE'
        }
        let bytes = 0
        const chunks = []
        for await (const chunk of response) {
          bytes += chunk.length
          if (bytes > MAX_BYTES) return 'SERVICE_UNAVAILABLE'
          chunks.push(chunk)
        }
        const body = Buffer.concat(chunks).toString('utf8')
        return matchesHealth(service, body) ? null : 'SERVICE_UNAVAILABLE'
      } catch (error) {
        if (closed) return 'SERVICE_EXITED'
        if (signal.aborted) return 'SERVICE_TIMEOUT'
        if (error.code === 'UNVERIFIED_OWNER') return 'UNVERIFIED_OWNER'
        if (!['ECONNREFUSED', 'EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error.code)) {
          return 'SERVICE_UNAVAILABLE'
        }
      }
    }
    return 'SERVICE_UNAVAILABLE'
  }

  return {
    check,
    close() {
      closed = true
      agent.destroy()
    }
  }
}
