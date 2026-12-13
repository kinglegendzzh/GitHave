import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  PAPERCLIP_ASSET_SCHEME,
  PaperclipAssetProtocol,
  PaperclipAssetProtocolError
} from '../../../src/main/paperclip/PaperclipAssetProtocol.js'

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function writeAsset(root, relativePath, bytes) {
  const absolutePath = path.join(root, ...relativePath.split('/'))
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true })
  fs.writeFileSync(absolutePath, bytes)
  return absolutePath
}

function assetRecord(assetId, file, mimeType, bytes) {
  return {
    assetId,
    file,
    mimeType,
    sha256: sha256(bytes),
    size: bytes.length
  }
}

function makeFixture(t) {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-assets-'))
  t.after(() => fs.rmSync(runtimeRoot, { recursive: true, force: true }))

  const stylesheet = Buffer.from('.paperclip-root{color:#123456}\n')
  const font = Buffer.from('fixture-font-bytes')
  const image = Buffer.from('0123456789abcdef')
  writeAsset(runtimeRoot, 'ui/assets/paperclip.css', stylesheet)
  writeAsset(runtimeRoot, 'ui/assets/inter.woff2', font)
  writeAsset(runtimeRoot, 'ui/assets/logo.png', image)

  const manifest = {
    assets: [
      assetRecord('paperclip.embed.styles', 'assets/paperclip.css', 'text/css', stylesheet),
      assetRecord('paperclip.font.inter', 'assets/inter.woff2', 'font/woff2', font),
      assetRecord('paperclip.image.logo', 'assets/logo.png', 'image/png', image)
    ]
  }
  const protocol = new PaperclipAssetProtocol({
    manifest,
    maxRangeBytes: 8,
    runtimeRoot
  })
  t.after(() => protocol.dispose('test-complete'))
  return { font, image, manifest, protocol, runtimeRoot, stylesheet }
}

function request(assetId, range = null) {
  const headers = new Headers()
  if (range !== null) headers.set('range', range)
  return {
    headers,
    method: 'GET',
    url: `${PAPERCLIP_ASSET_SCHEME}://${assetId}/`
  }
}

async function responseBytes(response) {
  return Buffer.from(await response.arrayBuffer())
}

test('serves only manifest asset IDs with locked MIME and integrity headers', async (t) => {
  const { protocol, stylesheet } = makeFixture(t)
  assert.equal(PAPERCLIP_ASSET_SCHEME, 'githave-paperclip-asset')

  const response = await protocol.handle(request('paperclip.embed.styles'))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'text/css')
  assert.equal(response.headers.get('content-length'), String(stylesheet.length))
  assert.equal(response.headers.get('accept-ranges'), 'bytes')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.deepEqual(await responseBytes(response), stylesheet)

  assert.deepEqual(protocol.resolve('paperclip.embed.styles'), {
    assetId: 'paperclip.embed.styles',
    mimeType: 'text/css',
    size: stylesheet.length
  })
  assert.equal(Object.isFrozen(protocol.resolve('paperclip.embed.styles')), true)
  assert.equal(protocol.readStylesheet(), stylesheet.toString('utf8'))
})

test('exposes at most one verified stylesheet to Main without an asset selector', (t) => {
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-styles-'))
  t.after(() => fs.rmSync(runtimeRoot, { recursive: true, force: true }))

  const noStyles = new PaperclipAssetProtocol({ manifest: { assets: [] }, runtimeRoot })
  t.after(() => noStyles.dispose('test-complete'))
  assert.equal(noStyles.readStylesheet(), null)

  const first = Buffer.from('.githave-paperclip-root{color:#fff}\n')
  const second = Buffer.from('.githave-paperclip-root button{color:inherit}\n')
  writeAsset(runtimeRoot, 'ui/assets/first.css', first)
  writeAsset(runtimeRoot, 'ui/assets/second.css', second)
  const multipleStyles = new PaperclipAssetProtocol({
    manifest: {
      assets: [
        assetRecord('paperclip.embed.first', 'assets/first.css', 'text/css', first),
        assetRecord('paperclip.embed.second', 'assets/second.css', 'text/css', second)
      ]
    },
    runtimeRoot
  })
  t.after(() => multipleStyles.dispose('test-complete'))
  assert.throws(
    () => multipleStyles.readStylesheet(),
    (error) =>
      error instanceof PaperclipAssetProtocolError && error.code === 'ASSET_MANIFEST_INVALID'
  )
})

test('accepts one bounded byte range and rejects multi-range or oversized reads', async (t) => {
  const { image, protocol } = makeFixture(t)

  const ranged = await protocol.handle(request('paperclip.image.logo', 'bytes=2-7'))
  assert.equal(ranged.status, 206)
  assert.equal(ranged.headers.get('content-range'), `bytes 2-7/${image.length}`)
  assert.equal(ranged.headers.get('content-length'), '6')
  assert.deepEqual(await responseBytes(ranged), image.subarray(2, 8))

  for (const range of ['bytes=0-8', 'bytes=0-1,4-5', 'items=0-1', 'bytes=99-100']) {
    const rejected = await protocol.handle(request('paperclip.image.logo', range))
    assert.equal(rejected.status, 416)
    assert.equal(rejected.headers.get('content-range'), `bytes */${image.length}`)
    assert.deepEqual(await responseBytes(rejected), Buffer.alloc(0))
  }
})

test('returns 404 for unknown IDs, path syntax, queries, and encoded traversal', async (t) => {
  const { protocol } = makeFixture(t)
  const urls = [
    `${PAPERCLIP_ASSET_SCHEME}://paperclip.unknown/`,
    `${PAPERCLIP_ASSET_SCHEME}://paperclip.image.logo/assets/logo.png`,
    `${PAPERCLIP_ASSET_SCHEME}://paperclip.image.logo/?asset=paperclip.image.logo`,
    `${PAPERCLIP_ASSET_SCHEME}://%2e%2e%2fsecret/`,
    `${PAPERCLIP_ASSET_SCHEME}://%252e%252e%252fsecret/`
  ]

  for (const url of urls) {
    const response = await protocol.handle({ headers: new Headers(), method: 'GET', url })
    assert.equal(response.status, 404)
    assert.deepEqual(await responseBytes(response), Buffer.alloc(0))
  }
  assert.equal(
    (await protocol.handle({ ...request('paperclip.image.logo'), method: 'POST' })).status,
    405
  )
  assert.throws(
    () => protocol.resolve('../assets/logo.png'),
    (error) => error instanceof PaperclipAssetProtocolError && error.code === 'ASSET_NOT_FOUND'
  )
})

test('denies executable MIME, symlink escape, hash drift, and requests after teardown', async (t) => {
  const { image, manifest, protocol, runtimeRoot } = makeFixture(t)

  for (const mimeType of [
    'text/javascript',
    'application/javascript',
    'application/wasm',
    'text/html'
  ]) {
    assert.throws(
      () =>
        new PaperclipAssetProtocol({
          manifest: {
            assets: [assetRecord('paperclip.bad.executable', 'assets/logo.png', mimeType, image)]
          },
          runtimeRoot
        }),
      (error) =>
        error instanceof PaperclipAssetProtocolError && error.code === 'ASSET_MANIFEST_INVALID'
    )
  }

  const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'githave-paperclip-outside-'))
  t.after(() => fs.rmSync(outsideRoot, { recursive: true, force: true }))
  const outside = writeAsset(outsideRoot, 'outside.png', image)
  const link = path.join(runtimeRoot, 'ui/assets/link.png')
  fs.symlinkSync(outside, link)
  const symlinkProtocol = new PaperclipAssetProtocol({
    manifest: {
      assets: [assetRecord('paperclip.image.link', 'assets/link.png', 'image/png', image)]
    },
    runtimeRoot
  })
  t.after(() => symlinkProtocol.dispose('test-complete'))
  assert.equal((await symlinkProtocol.handle(request('paperclip.image.link'))).status, 404)

  writeAsset(runtimeRoot, 'ui/assets/logo.png', Buffer.from('tampered-image'))
  const drifted = await protocol.handle(request(manifest.assets[2].assetId))
  assert.equal(drifted.status, 500)
  assert.deepEqual(await responseBytes(drifted), Buffer.alloc(0))

  protocol.dispose('owner-destroyed')
  protocol.dispose('duplicate-dispose')
  assert.equal((await protocol.handle(request('paperclip.embed.styles'))).status, 410)
  assert.throws(
    () => protocol.resolve('paperclip.embed.styles'),
    (error) =>
      error instanceof PaperclipAssetProtocolError && error.code === 'ASSET_PROTOCOL_CLOSED'
  )
})
