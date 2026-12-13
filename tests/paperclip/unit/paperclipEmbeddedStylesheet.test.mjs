import assert from 'node:assert/strict'
import test from 'node:test'

import { PaperclipEmbeddedStylesheet } from '../../../src/main/paperclip/PaperclipEmbeddedStylesheet.js'

const TEST_STYLESHEET = [
  '.githave-paperclip-root{--githave-paperclip-theme-bridge:v1;color:CanvasText}',
  '.githave-paperclip-root[data-paperclip-theme="light"]{color-scheme:light}',
  '.githave-paperclip-root[data-paperclip-theme="dark"]{color-scheme:dark}',
  '.githave-paperclip-root button:focus-visible{outline:2px solid currentColor}',
  '@media (prefers-reduced-motion: reduce){.githave-paperclip-root *{animation:none}}',
  '@media (max-width: 720px){.githave-paperclip-root{min-width:0}}',
  ''
].join('\n')

function fixture(stylesheet = TEST_STYLESHEET) {
  const calls = []
  let destroyed = false
  const assetProtocol = {
    readStylesheet() {
      calls.push(['readStylesheet'])
      return stylesheet
    }
  }
  const webContents = {
    insertCSS(css, options) {
      calls.push(['insertCSS', css, options])
      return Promise.resolve('style-key-1')
    },
    isDestroyed() {
      return destroyed
    },
    removeInsertedCSS(key) {
      calls.push(['removeInsertedCSS', key])
      return Promise.resolve()
    }
  }
  return {
    calls,
    close() {
      destroyed = true
    },
    owner: new PaperclipEmbeddedStylesheet({ assetProtocol, webContents })
  }
}

test('installs the verified scoped stylesheet once per document', async () => {
  const { calls, owner } = fixture()
  assert.deepEqual(await owner.ensureReady(), { installed: true })
  assert.deepEqual(await owner.ensureReady(), { installed: true })
  assert.deepEqual(calls, [
    ['readStylesheet'],
    ['insertCSS', TEST_STYLESHEET, { cssOrigin: 'author' }]
  ])
})

test('accepts minified unquoted theme attribute selectors emitted by the locked build', async () => {
  const minifiedStylesheet = TEST_STYLESHEET.replaceAll(
    /data-paperclip-theme="(light|dark)"/g,
    'data-paperclip-theme=$1'
  )
  const { calls, owner } = fixture(minifiedStylesheet)

  assert.deepEqual(await owner.ensureReady(), { installed: true })
  assert.deepEqual(calls, [
    ['readStylesheet'],
    ['insertCSS', minifiedStylesheet, { cssOrigin: 'author' }]
  ])
})

test('reinstalls after reload and removes only Main-owned stylesheet keys', async () => {
  const { calls, owner } = fixture()
  await owner.ensureReady()
  await owner.invalidate('reload')
  await owner.ensureReady()
  await owner.dispose('window-closed')
  assert.deepEqual(
    calls.filter(([name]) => name === 'removeInsertedCSS'),
    [
      ['removeInsertedCSS', 'style-key-1'],
      ['removeInsertedCSS', 'style-key-1']
    ]
  )
})

test('treats inline-only bundles as ready without injecting CSS', async () => {
  const { calls, owner } = fixture(null)
  assert.deepEqual(await owner.ensureReady(), { installed: false })
  assert.deepEqual(calls, [['readStylesheet']])
})

test('fails closed after disposal and skips removal after WebContents destruction', async () => {
  const { calls, close, owner } = fixture()
  await owner.ensureReady()
  close()
  await owner.dispose('web-contents-destroyed')
  assert.equal(
    calls.some(([name]) => name === 'removeInsertedCSS'),
    false
  )
  await assert.rejects(owner.ensureReady(), (error) => error?.code === 'EMBEDDED_STYLESHEET_CLOSED')
})
