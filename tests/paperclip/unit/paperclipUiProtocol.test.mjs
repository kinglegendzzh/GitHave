import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  PAPERCLIP_UI_SCHEME,
  PaperclipUiProtocol,
  PaperclipUiWebSocketBroker,
  authorizePaperclipUiBrokerUpgrade
} from '../../../src/main/paperclip/PaperclipUiProtocol.js'
import {
  PAPERCLIP_MOTION_FALLBACK_CSS,
  PAPERCLIP_MOTION_STYLE_MARKER
} from '../../../src/main/paperclip/PaperclipUiMotionFallback.js'

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function fixture(t) {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-ui-protocol-'))
  t.after(() => fs.rmSync(runtimeRoot, { force: true, recursive: true }))
  const files = new Map([
    [
      'ui/web/index.html',
      Buffer.from(
        '<!doctype html><html><head><script>globalThis.__nativeThemeStarted = localStorage.getItem("paperclip.theme")</script><link rel="stylesheet" href="/assets/app.css"></head><body><div id="root"></div><script type="module" src="/assets/app.js"></script></body></html>'
      )
    ],
    [
      'ui/web/assets/app.css',
      Buffer.from(
        ':root{--background:#fff}.dark{--background:#111}.bg-background{background:var(--background)}'
      )
    ],
    ['ui/web/assets/app.js', Buffer.from('globalThis.__paperclipFullApp = true')]
  ])
  for (const [relativePath, bytes] of files) {
    const target = path.join(runtimeRoot, ...relativePath.split('/'))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, bytes)
  }
  const manifest = {
    files: [...files].map(([relativePath, bytes]) => ({
      executable: false,
      kind: relativePath.endsWith('index.html') ? 'ui-web-index' : 'ui-web',
      path: relativePath,
      sha256: sha256(bytes),
      size: bytes.length
    }))
  }
  const requests = []
  const managerDriver = {
    async requestNativeUi(request) {
      requests.push(request)
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'content-type': 'application/json' },
        status: 200
      })
    }
  }
  const protocol = new PaperclipUiProtocol({
    brokerUrl: 'ws://127.0.0.1:45991/bridge?token=opaque_token_12345',
    managerDriver,
    manifest,
    runtimeRoot
  })
  return { managerDriver, protocol, requests, runtimeRoot }
}

test('serves pristine Paperclip Web UI bytes with only the transitional network bootstrap', async (t) => {
  const { protocol } = fixture(t)
  assert.equal(PAPERCLIP_UI_SCHEME, 'paperclip-ui')

  const response = await protocol.handle({
    headers: new Headers({ accept: 'text/html' }),
    method: 'GET',
    url: 'paperclip-ui://app/GIT/issues?githave-theme=dark&githave-locale=zh-CN'
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8')
  const html = await response.text()
  assert.match(html, /paperclip\.theme/)
  assert.match(html, /NativeWebSocket/)
  assert.match(html, /ws:\/\/127\.0\.0\.1:45991\/bridge\?token=opaque_token_12345/)
  assert.doesNotMatch(html, /githave-theme/)
  assert.doesNotMatch(html, /githave-locale/)
  assert.doesNotMatch(html, /__GITHAVE_PAPERCLIP_LOCALE__/)
  assert.doesNotMatch(html, /__GITHAVE_PAPERCLIP_PRESENTATION__/)
  assert.doesNotMatch(html, new RegExp(PAPERCLIP_MOTION_STYLE_MARKER, 'u'))
  assert.ok(
    html.indexOf('NativeWebSocket') < html.indexOf('__nativeThemeStarted'),
    'the transitional network-only bootstrap must not replace native theme initialization'
  )
  assert.match(
    response.headers.get('content-security-policy'),
    /connect-src 'self' ws:\/\/127\.0\.0\.1:45991/
  )

  const asset = await protocol.handle({
    headers: new Headers(),
    method: 'GET',
    url: 'paperclip-ui://app/assets/app.js'
  })
  assert.equal(asset.status, 200)
  assert.equal(await asset.text(), 'globalThis.__paperclipFullApp = true')

  const stylesheet = await protocol.handle({
    headers: new Headers(),
    method: 'GET',
    url: 'paperclip-ui://app/assets/app.css'
  })
  assert.equal(stylesheet.status, 200)
  assert.equal(stylesheet.headers.get('content-type'), 'text/css; charset=utf-8')
  assert.match(await stylesheet.text(), /--background/)

  const head = await protocol.handle({
    headers: new Headers(),
    method: 'HEAD',
    url: 'paperclip-ui://app/assets/app.js'
  })
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-length'), String(Buffer.byteLength('globalThis.__paperclipFullApp = true')))
  assert.equal(await head.text(), '')
})

test('restores the inert native motion utility contract inside the isolated Paperclip document', () => {
  const requiredTokens = [
    'animate-in',
    'animate-out',
    'data-[state=open]:animate-in',
    'data-[state=closed]:animate-out',
    'data-[state=open]:fade-in-0',
    'data-[state=closed]:fade-out-0',
    'data-[state=open]:zoom-in-95',
    'data-[state=closed]:zoom-out-95',
    'data-[state=open]:zoom-in-[0.97]',
    'data-[state=closed]:zoom-out-[0.97]',
    'data-[state=open]:slide-in-from-top-[1%]',
    'data-[state=closed]:slide-out-to-top-[1%]',
    'data-[side=bottom]:slide-in-from-top-2',
    'data-[side=top]:slide-in-from-bottom-2',
    'data-[side=left]:slide-in-from-right-2',
    'data-[side=right]:slide-in-from-left-2',
    'motion-safe:animate-in',
    'motion-safe:fade-in',
    'motion-safe:slide-in-from-bottom-2'
  ]

  for (const token of requiredTokens) {
    assert.ok(PAPERCLIP_MOTION_FALLBACK_CSS.includes(`class~="${token}"`), token)
  }
  assert.match(PAPERCLIP_MOTION_FALLBACK_CSS, /@keyframes githave-paperclip-enter/u)
  assert.match(PAPERCLIP_MOTION_FALLBACK_CSS, /@keyframes githave-paperclip-exit/u)
  assert.match(PAPERCLIP_MOTION_FALLBACK_CSS, /prefers-reduced-motion: reduce/u)
  assert.match(PAPERCLIP_MOTION_FALLBACK_CSS, /data-slot="collapsible-content"/u)
  assert.doesNotMatch(PAPERCLIP_MOTION_FALLBACK_CSS, /transition:\s*all/u)
})

test('authorizes WebSocket upgrades only for the opaque loopback broker capability', () => {
  const token = 'opaque_token_12345'
  const accepted = authorizePaperclipUiBrokerUpgrade({
    origin: 'paperclip-ui://app',
    remoteAddress: '127.0.0.1',
    requestUrl: `/bridge?token=${token}&target=%2Fapi%2Fws%3FcompanyId%3DGIT`,
    token
  })
  assert.equal(accepted, '/api/ws?companyId=GIT')

  for (const request of [
    { origin: 'http://127.0.0.1:45173', remoteAddress: '127.0.0.1', requestUrl: `/bridge?token=${token}&target=%2Fapi%2Fws`, token },
    { origin: 'paperclip-ui://app', remoteAddress: '10.0.0.2', requestUrl: `/bridge?token=${token}&target=%2Fapi%2Fws`, token },
    { origin: 'paperclip-ui://app', remoteAddress: '127.0.0.1', requestUrl: `/bridge?token=wrong_token_12345&target=%2Fapi%2Fws`, token },
    { origin: 'paperclip-ui://app', remoteAddress: '127.0.0.1', requestUrl: `/bridge?token=${token}&target=%2Fprivate%2Fws`, token },
    { closed: true, origin: 'paperclip-ui://app', remoteAddress: '127.0.0.1', requestUrl: `/bridge?token=${token}&target=%2Fapi%2Fws`, token }
  ]) {
    assert.equal(authorizePaperclipUiBrokerUpgrade(request), null)
  }
})

test('owns and closes the ephemeral loopback WebSocket listener exactly once', async () => {
  let serverCloseCount = 0
  class FixtureWebSocket {}
  class FixtureWebSocketServer {
    close() {
      serverCloseCount += 1
    }

    handleUpgrade() {}
  }
  const broker = new PaperclipUiWebSocketBroker({
    WebSocket: FixtureWebSocket,
    WebSocketServer: FixtureWebSocketServer,
    openUpstream() {
      throw new Error('unused')
    }
  })

  const brokerUrl = new URL(await broker.start())
  assert.equal(brokerUrl.protocol, 'ws:')
  assert.equal(brokerUrl.hostname, '127.0.0.1')
  assert.equal(brokerUrl.pathname, '/bridge')
  assert.match(brokerUrl.searchParams.get('token'), /^[A-Za-z0-9_-]{32}$/u)
  assert.equal(await broker.dispose(), true)
  assert.equal(await broker.dispose(), false)
  assert.equal(serverCloseCount, 1)
})

test('fails closed for traversal, undeclared files, tampered bytes, hosts and methods', async (t) => {
  const { protocol, runtimeRoot } = fixture(t)
  for (const url of [
    'paperclip-ui://other/assets/app.js',
    'paperclip-ui://app/%2e%2e/server/dist/index.js',
    'paperclip-ui://app/assets/missing.js'
  ]) {
    const response = await protocol.handle({ headers: new Headers(), method: 'GET', url })
    assert.equal(response.status, 404)
  }
  assert.equal((await protocol.handle({ headers: new Headers(), method: 'TRACE', url: 'paperclip-ui://app/' })).status, 405)

  fs.writeFileSync(path.join(runtimeRoot, 'ui/web/assets/app.js'), 'tampered')
  const tampered = await protocol.handle({ headers: new Headers(), method: 'GET', url: 'paperclip-ui://app/assets/app.js' })
  assert.equal(tampered.status, 500)
})

test('delegates only same-origin api paths to the Main manager proxy', async (t) => {
  const { protocol, requests } = fixture(t)
  const request = new Request('paperclip-ui://app/api/issues?limit=20', {
    headers: { accept: 'application/json' },
    method: 'POST',
    body: JSON.stringify({ title: 'ship' })
  })
  const response = await protocol.handle(request)
  assert.equal(response.status, 200)
  assert.equal(requests.length, 1)
  assert.equal(requests[0], request)

  const closed = await protocol.handle(new Request('paperclip-ui://app/private/issues'))
  assert.equal(closed.status, 404)
  assert.equal(protocol.dispose(), true)
  assert.equal(protocol.dispose(), false)
  assert.equal((await protocol.handle(new Request('paperclip-ui://app/'))).status, 410)
})
