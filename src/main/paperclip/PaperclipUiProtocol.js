import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

export const PAPERCLIP_UI_SCHEME = 'paperclip-ui'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const UI_PREFIX = 'ui/web/'
const INDEX_PATH = 'ui/web/index.html'
const ALLOWED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'])
const MAX_TARGET_LENGTH = 4096
const WEB_SOCKET_CONNECTING = 0
const WEB_SOCKET_OPEN = 1
const MIME_TYPES = new Map([
  ['.avif', 'image/avif'],
  ['.css', 'text/css; charset=utf-8'],
  ['.gif', 'image/gif'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.wasm', 'application/wasm'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2']
])

export class PaperclipUiProtocolError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PaperclipUiProtocolError'
    this.code = code
  }
}

function fail(code, message) {
  throw new PaperclipUiProtocolError(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function emptyResponse(status) {
  return new Response(null, {
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    },
    status
  })
}

function safeRequestUrl(rawUrl) {
  if (
    typeof rawUrl !== 'string' ||
    rawUrl.length === 0 ||
    rawUrl.length > 8192 ||
    /%(?:00|2e|2f|5c)/iu.test(rawUrl)
  ) {
    return null
  }
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (
    url.protocol !== `${PAPERCLIP_UI_SCHEME}:` ||
    url.hostname !== 'app' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    url.hash !== ''
  ) {
    return null
  }
  return url
}

function normalizeUiPath(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (
    decoded.includes('\0') ||
    decoded.includes('\\') ||
    decoded.split('/').includes('..') ||
    path.posix.normalize(decoded) !== decoded
  ) {
    return null
  }
  const relative = decoded.replace(/^\/+/, '')
  return relative === '' ? INDEX_PATH : `${UI_PREFIX}${relative}`
}

function closedBrokerUrl(rawUrl) {
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    fail('PAPERCLIP_UI_BROKER_INVALID', 'Paperclip UI broker URL is invalid')
  }
  if (
    url.protocol !== 'ws:' ||
    url.hostname !== '127.0.0.1' ||
    !/^\d+$/u.test(url.port) ||
    url.pathname !== '/bridge' ||
    url.searchParams.size !== 1 ||
    !/^[A-Za-z0-9_-]{16,128}$/u.test(url.searchParams.get('token') ?? '')
  ) {
    fail('PAPERCLIP_UI_BROKER_INVALID', 'Paperclip UI broker URL is not closed')
  }
  return url.toString()
}

function bootstrapScript(brokerUrl) {
  const brokerLiteral = JSON.stringify(brokerUrl).replaceAll('<', '\\u003c')
  return `(() => {
  const NativeWebSocket = globalThis.WebSocket;
  const broker = new URL(${brokerLiteral});
  globalThis.WebSocket = class PaperclipWebSocket extends NativeWebSocket {
    constructor(input, protocols) {
      const requested = new URL(String(input), location.href);
      if ((requested.protocol !== 'ws:' && requested.protocol !== 'wss:') || requested.hostname !== location.hostname || !requested.pathname.startsWith('/api/')) {
        throw new DOMException('Paperclip WebSocket target is outside the managed API', 'SecurityError');
      }
      const target = requested.pathname + requested.search;
      const managed = new URL(broker);
      managed.searchParams.set('target', target);
      if (protocols === undefined) super(managed.toString());
      else super(managed.toString(), protocols);
    }
  };
})();`
}

function injectBootstrap(htmlBytes, brokerUrl, nonce) {
  const html = htmlBytes.toString('utf8')
  const insertion = `<script nonce="${nonce}">${bootstrapScript(brokerUrl)}</script>`
  const head = /<head(?:\s[^>]*)?>/iu.exec(html)
  const index = head === null ? -1 : head.index + head[0].length
  return Buffer.from(
    index < 0 ? `${insertion}${html}` : `${html.slice(0, index)}${insertion}${html.slice(index)}`
  )
}

function contentSecurityPolicy(brokerUrl, nonce) {
  const broker = new URL(brokerUrl)
  const brokerOrigin = `${broker.protocol}//${broker.host}`
  return [
    "default-src 'self'",
    "base-uri 'none'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    `connect-src 'self' ${brokerOrigin}`,
    "object-src 'none'",
    "frame-src 'none'",
    "frame-ancestors app: http://localhost:* http://127.0.0.1:*"
  ].join('; ')
}

export class PaperclipUiProtocol {
  #brokerUrl
  #closed = false
  #files
  #managerDriver
  #runtimeRoot
  #uiRoot

  constructor(options) {
    if (
      !isPlainObject(options) ||
      typeof options.runtimeRoot !== 'string' ||
      !path.isAbsolute(options.runtimeRoot) ||
      !isPlainObject(options.manifest) ||
      !Array.isArray(options.manifest.files) ||
      !isPlainObject(options.managerDriver) ||
      typeof options.managerDriver.requestNativeUi !== 'function'
    ) {
      fail('PAPERCLIP_UI_MANIFEST_INVALID', 'Paperclip UI protocol options are invalid')
    }
    this.#brokerUrl = closedBrokerUrl(options.brokerUrl)
    this.#runtimeRoot = path.resolve(options.runtimeRoot)
    this.#uiRoot = path.resolve(this.#runtimeRoot, 'ui', 'web')
    this.#managerDriver = options.managerDriver
    this.#files = new Map()
    for (const file of options.manifest.files) {
      if (typeof file?.path !== 'string' || !file.path.startsWith(UI_PREFIX)) continue
      if (
        !['ui-web', 'ui-web-index'].includes(file.kind) ||
        !SHA256_PATTERN.test(file.sha256) ||
        !Number.isSafeInteger(file.size) ||
        file.size < 0 ||
        file.executable !== false ||
        path.posix.normalize(file.path) !== file.path ||
        file.path.split('/').includes('..') ||
        this.#files.has(file.path)
      ) {
        fail('PAPERCLIP_UI_MANIFEST_INVALID', 'Paperclip Web UI manifest is invalid')
      }
      this.#files.set(file.path, Object.freeze({ ...file }))
    }
    const indexRecord = this.#files.get(INDEX_PATH)
    if (indexRecord?.kind !== 'ui-web-index') {
      fail('PAPERCLIP_UI_MANIFEST_INVALID', 'Paperclip Web UI index is unavailable')
    }
  }

  #readVerified(record) {
    const relative = record.path.slice(UI_PREFIX.length)
    const candidate = path.resolve(this.#uiRoot, ...relative.split('/'))
    if (!candidate.startsWith(`${this.#uiRoot}${path.sep}`)) {
      fail('PAPERCLIP_UI_NOT_FOUND', 'Paperclip Web UI file escaped its root')
    }
    try {
      let cursor = this.#uiRoot
      for (const segment of relative.split('/')) {
        cursor = path.join(cursor, segment)
        if (fs.lstatSync(cursor).isSymbolicLink()) {
          fail('PAPERCLIP_UI_NOT_FOUND', 'Paperclip Web UI symlink is forbidden')
        }
      }
      const stat = fs.lstatSync(candidate)
      const bytes = fs.readFileSync(candidate)
      const digest = crypto.createHash('sha256').update(bytes).digest('hex')
      if (!stat.isFile() || stat.size !== record.size || bytes.length !== record.size || digest !== record.sha256) {
        fail('PAPERCLIP_UI_INTEGRITY_MISMATCH', 'Paperclip Web UI integrity check failed')
      }
      return bytes
    } catch (error) {
      if (error instanceof PaperclipUiProtocolError) throw error
      fail('PAPERCLIP_UI_NOT_FOUND', 'Paperclip Web UI file is unavailable')
    }
  }

  async handle(request) {
    if (this.#closed) return emptyResponse(410)
    const method = typeof request?.method === 'string' ? request.method.toUpperCase() : ''
    if (!ALLOWED_METHODS.has(method)) return emptyResponse(405)
    const url = safeRequestUrl(request?.url)
    if (url === null) return emptyResponse(404)
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await this.#managerDriver.requestNativeUi(request)
      } catch {
        return emptyResponse(503)
      }
    }
    if (method !== 'GET' && method !== 'HEAD') return emptyResponse(405)

    let relativePath = normalizeUiPath(url.pathname)
    if (relativePath === null) return emptyResponse(404)
    let record = this.#files.get(relativePath)
    const accept = request.headers?.get?.('accept') ?? ''
    if (!record && accept.includes('text/html') && !path.posix.extname(url.pathname)) {
      relativePath = INDEX_PATH
      record = this.#files.get(relativePath)
    }
    if (!record) return emptyResponse(404)
    let bytes
    try {
      bytes = this.#readVerified(record)
    } catch (error) {
      return emptyResponse(error?.code === 'PAPERCLIP_UI_NOT_FOUND' ? 404 : 500)
    }

    const nonce = crypto.randomBytes(18).toString('base64url')
    const isIndex = record.path === INDEX_PATH
    if (isIndex) bytes = injectBootstrap(bytes, this.#brokerUrl, nonce)
    const headers = {
      'cache-control': isIndex ? 'no-store' : 'public, max-age=31536000, immutable',
      'content-length': String(bytes.length),
      'content-security-policy': contentSecurityPolicy(this.#brokerUrl, nonce),
      'content-type': MIME_TYPES.get(path.extname(record.path).toLowerCase()) ?? 'application/octet-stream',
      'cross-origin-resource-policy': 'same-origin',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff'
    }
    return new Response(method === 'HEAD' ? null : bytes, { headers, status: 200 })
  }

  dispose() {
    if (this.#closed) return false
    this.#closed = true
    this.#files.clear()
    return true
  }
}

function isLoopbackRemote(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

export function authorizePaperclipUiBrokerUpgrade({
  closed = false,
  origin,
  remoteAddress,
  requestUrl,
  token
}) {
  if (closed || !isLoopbackRemote(remoteAddress) || origin !== 'paperclip-ui://app') return null
  let parsed
  try {
    parsed = new URL(requestUrl ?? '', 'http://127.0.0.1')
  } catch {
    return null
  }
  const target = parsed.searchParams.get('target') ?? ''
  if (
    parsed.pathname !== '/bridge' ||
    parsed.searchParams.get('token') !== token ||
    parsed.searchParams.size !== 2 ||
    target.length === 0 ||
    target.length > MAX_TARGET_LENGTH ||
    !target.startsWith('/api/') ||
    target.includes('#') ||
    /[\r\n\\]/u.test(target)
  ) {
    return null
  }
  return target
}

export class PaperclipUiWebSocketBroker {
  #clients = new Set()
  #closed = false
  #httpServer
  #openUpstream
  #token
  #WebSocket
  #webSocketServer

  constructor({ WebSocket, WebSocketServer, openUpstream }) {
    if (typeof WebSocket !== 'function' || typeof WebSocketServer !== 'function' || typeof openUpstream !== 'function') {
      fail('PAPERCLIP_UI_BROKER_INVALID', 'Paperclip UI broker dependencies are invalid')
    }
    this.#WebSocket = WebSocket
    this.#openUpstream = openUpstream
    this.#token = crypto.randomBytes(24).toString('base64url')
    this.#httpServer = http.createServer((_, response) => {
      response.writeHead(404, { 'cache-control': 'no-store' })
      response.end()
    })
    this.#webSocketServer = new WebSocketServer({ maxPayload: 16 * 1024 * 1024, noServer: true })
    this.#httpServer.on('upgrade', (request, socket, head) => this.#handleUpgrade(request, socket, head))
  }

  #handleUpgrade(request, socket, head) {
    const target = authorizePaperclipUiBrokerUpgrade({
      closed: this.#closed,
      origin: request.headers.origin,
      remoteAddress: request.socket.remoteAddress,
      requestUrl: request.url,
      token: this.#token
    })
    if (target === null) {
      socket.destroy()
      return
    }
    this.#webSocketServer.handleUpgrade(request, socket, head, (client) => {
      this.#clients.add(client)
      const protocols = typeof request.headers['sec-websocket-protocol'] === 'string'
        ? request.headers['sec-websocket-protocol'].split(',').map((value) => value.trim()).filter(Boolean)
        : []
      let upstream
      try {
        upstream = this.#openUpstream({ WebSocket: this.#WebSocket, path: target, protocols })
      } catch {
        this.#clients.delete(client)
        client.close(1011, 'upstream unavailable')
        return
      }
      this.#clients.add(upstream)
      const queued = []
      let queuedBytes = 0
      client.on('message', (data, isBinary) => {
        const size = Buffer.byteLength(data)
        if (upstream.readyState === WEB_SOCKET_OPEN) {
          upstream.send(data, { binary: isBinary })
        } else if (queuedBytes + size <= 1024 * 1024) {
          queued.push([data, isBinary])
          queuedBytes += size
        } else {
          client.close(1009, 'message queue exceeded')
        }
      })
      upstream.on('open', () => {
        for (const [data, isBinary] of queued.splice(0)) upstream.send(data, { binary: isBinary })
      })
      upstream.on('message', (data, isBinary) => {
        if (client.readyState === WEB_SOCKET_OPEN) client.send(data, { binary: isBinary })
      })
      const closePair = (source, targetSocket) => {
        this.#clients.delete(source)
        if (
          targetSocket.readyState === WEB_SOCKET_OPEN ||
          targetSocket.readyState === WEB_SOCKET_CONNECTING
        ) {
          targetSocket.close()
        }
      }
      client.on('close', () => closePair(client, upstream))
      upstream.on('close', () => closePair(upstream, client))
      client.on('error', () => upstream.close())
      upstream.on('error', () => client.close(1011, 'upstream error'))
    })
  }

  async start() {
    if (this.#closed) fail('PAPERCLIP_UI_BROKER_CLOSED', 'Paperclip UI broker is closed')
    await new Promise((resolve, reject) => {
      this.#httpServer.once('error', reject)
      this.#httpServer.listen(0, '127.0.0.1', resolve)
    })
    const address = this.#httpServer.address()
    if (!address || typeof address === 'string') fail('PAPERCLIP_UI_BROKER_INVALID', 'Paperclip UI broker port is unavailable')
    return `ws://127.0.0.1:${address.port}/bridge?token=${this.#token}`
  }

  async dispose() {
    if (this.#closed) return false
    this.#closed = true
    for (const socket of this.#clients) socket.terminate?.()
    this.#clients.clear()
    this.#webSocketServer.close()
    if (this.#httpServer.listening) {
      await new Promise((resolve) => this.#httpServer.close(() => resolve()))
    }
    return true
  }
}
