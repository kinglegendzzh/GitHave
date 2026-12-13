import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  installDevelopmentDevTools,
  shouldOpenDevelopmentDevTools
} from '../../src/main/devToolsPolicy.js'

test('opens DevTools by default in development and supports an explicit opt-out', () => {
  assert.equal(shouldOpenDevelopmentDevTools({ environment: {}, isDevelopment: true }), true)
  assert.equal(
    shouldOpenDevelopmentDevTools({
      environment: { GITHAVE_OPEN_DEVTOOLS: '1' },
      isDevelopment: true
    }),
    true
  )
  assert.equal(
    shouldOpenDevelopmentDevTools({
      environment: { GITHAVE_OPEN_DEVTOOLS: '0' },
      isDevelopment: true
    }),
    false
  )
  assert.equal(shouldOpenDevelopmentDevTools({ environment: {}, isDevelopment: false }), false)
})

test('opens detached DevTools only after the loaded main window becomes visible', () => {
  const win = new EventEmitter()
  const webContents = new EventEmitter()
  const opened = []
  let visible = false
  let focused = 0
  webContents.isDevToolsOpened = () => opened.length > 0
  webContents.openDevTools = (options) => opened.push(options)
  webContents.devToolsWebContents = {
    focus: () => {
      focused += 1
    }
  }
  win.webContents = webContents
  win.isDestroyed = () => false
  win.isVisible = () => visible
  const scheduled = []

  const dispose = installDevelopmentDevTools({
    environment: {},
    isDevelopment: true,
    schedule(callback) {
      scheduled.push(callback)
      return callback
    },
    cancel() {},
    win
  })

  webContents.emit('did-finish-load')
  assert.equal(scheduled.length, 0)
  visible = true
  win.emit('show')
  assert.equal(scheduled.length, 1)
  scheduled.shift()()
  assert.deepEqual(opened, [{ mode: 'detach', activate: true }])

  win.emit('show')
  scheduled.shift()()
  assert.equal(focused, 1)
  dispose()
  assert.equal(webContents.listenerCount('did-finish-load'), 0)
  assert.equal(win.listenerCount('show'), 0)
})

test('disposes after BrowserWindow destruction without reading its destroyed webContents getter', () => {
  const win = new EventEmitter()
  const webContents = new EventEmitter()
  let destroyed = false
  Object.defineProperty(win, 'webContents', {
    get() {
      if (destroyed) throw new TypeError('Object has been destroyed')
      return webContents
    }
  })
  webContents.isDestroyed = () => destroyed
  webContents.isDevToolsOpened = () => false
  webContents.openDevTools = () => {}
  win.isDestroyed = () => destroyed
  win.isVisible = () => true

  const dispose = installDevelopmentDevTools({
    environment: {},
    isDevelopment: true,
    win
  })

  destroyed = true
  assert.doesNotThrow(dispose)
  assert.equal(webContents.listenerCount('did-finish-load'), 0)
  assert.equal(win.listenerCount('show'), 0)
})

test('wires the reusable development DevTools lifecycle to the main window', () => {
  const source = fs.readFileSync(
    path.resolve(import.meta.dirname, '../../src/main/index.js'),
    'utf8'
  )

  assert.match(source, /installDevelopmentDevTools\(\{/)
  assert.match(source, /disposeDevelopmentDevTools\(\)/)
  assert.doesNotMatch(source, /process\.env\.GITHAVE_OPEN_DEVTOOLS === '1'/)
})
