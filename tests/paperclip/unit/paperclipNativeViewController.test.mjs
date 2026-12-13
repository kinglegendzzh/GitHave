import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import { createPaperclipNativeViewController } from '../../../src/main/paperclip/PaperclipNativeViewController.js'

class FixtureWebContents extends EventEmitter {
  constructor() {
    super()
    this.closed = 0
    this.loadedUrls = []
    this.windowOpenHandler = null
    this.zoomFactors = []
  }

  close() {
    this.closed += 1
  }

  isDestroyed() {
    return this.closed > 0
  }

  async loadURL(url) {
    this.loadedUrls.push(url)
  }

  setWindowOpenHandler(handler) {
    this.windowOpenHandler = handler
  }

  setZoomFactor(factor) {
    this.zoomFactors.push(factor)
  }
}

class FixtureView {
  constructor(webPreferences) {
    this.bounds = []
    this.visible = []
    this.webContents = new FixtureWebContents()
    this.webPreferences = webPreferences
  }

  setBounds(bounds) {
    this.bounds.push(bounds)
  }

  setVisible(visible) {
    this.visible.push(visible)
  }
}

function createFixture() {
  const added = []
  const removed = []
  const sessions = []
  const views = []
  const bindings = []
  let parentZoomFactor = 0.8
  const parentWindow = {
    contentView: {
      addChildView(view) {
        added.push(view)
      },
      removeChildView(view) {
        removed.push(view)
      }
    },
    isDestroyed() {
      return false
    },
    webContents: {
      getZoomFactor() {
        return parentZoomFactor
      }
    }
  }
  const managerDriver = {
    bindNativeUiSession(managedSession) {
      const receipt = {
        disposed: 0,
        startUrl: 'http://127.0.0.1:48123/',
        dispose() {
          receipt.disposed += 1
        }
      }
      bindings.push({ managedSession, receipt })
      return receipt
    }
  }
  const controller = createPaperclipNativeViewController({
    createSession() {
      const managedSession = { id: `session-${sessions.length + 1}` }
      sessions.push(managedSession)
      return managedSession
    },
    createView({ webPreferences }) {
      const view = new FixtureView(webPreferences)
      views.push(view)
      return view
    },
    managerDriver,
    parentWindow
  })
  return {
    added,
    bindings,
    controller,
    removed,
    sessions,
    setParentZoomFactor(value) {
      parentZoomFactor = value
    },
    views
  }
}

test('creates one isolated native view and reuses it across professional mode toggles', async () => {
  const fixture = createFixture()
  const firstBounds = { height: 640, width: 960, x: 24, y: 56 }
  const secondBounds = { height: 700, width: 1100, x: 18, y: 60 }

  assert.deepEqual(await fixture.controller.setPresentation({ active: true, bounds: firstBounds }), {
    active: true,
    bounds: firstBounds
  })
  assert.deepEqual(await fixture.controller.setPresentation({ active: false, bounds: firstBounds }), {
    active: false,
    bounds: firstBounds
  })
  fixture.setParentZoomFactor(0.92)
  assert.deepEqual(await fixture.controller.setPresentation({ active: true, bounds: secondBounds }), {
    active: true,
    bounds: secondBounds
  })

  assert.equal(fixture.sessions.length, 1)
  assert.equal(fixture.views.length, 1)
  assert.equal(fixture.bindings.length, 1)
  assert.equal(fixture.added.length, 1)
  assert.deepEqual(fixture.views[0].webContents.loadedUrls, ['http://127.0.0.1:48123/'])
  assert.deepEqual(fixture.views[0].bounds, [
    { height: 511, width: 767, x: 20, y: 45 },
    { height: 511, width: 767, x: 20, y: 45 },
    { height: 643, width: 1011, x: 17, y: 56 }
  ])
  assert.deepEqual(fixture.views[0].visible, [false, true, false, true])
  assert.deepEqual(fixture.views[0].webContents.zoomFactors, [0.8, 0.8, 0.92])
  assert.deepEqual(fixture.views[0].webPreferences, {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    session: fixture.sessions[0]
  })
  assert.doesNotMatch(JSON.stringify(await fixture.controller.setPresentation({ active: false, bounds: secondBounds })), /url|port|secret|token|origin/i)
})

test('fails closed before constructing a view when the parent zoom authority is invalid', async () => {
  const fixture = createFixture()
  fixture.setParentZoomFactor(Number.NaN)

  await assert.rejects(
    fixture.controller.setPresentation({
      active: true,
      bounds: { height: 640, width: 960, x: 0, y: 52 }
    }),
    (error) => error?.code === 'PAPERCLIP_NATIVE_VIEW_ZOOM_INVALID'
  )
  assert.equal(fixture.views.length, 0)
})

test('denies external navigation, popups, malformed presentations, and renderer-supplied authority fields', async () => {
  const fixture = createFixture()
  await fixture.controller.setPresentation({
    active: true,
    bounds: { height: 640, width: 960, x: 0, y: 52 }
  })
  const webContents = fixture.views[0].webContents
  assert.deepEqual(webContents.windowOpenHandler({ url: 'https://example.test/' }), {
    action: 'deny'
  })

  let externalPrevented = 0
  webContents.emit(
    'will-navigate',
    { preventDefault: () => (externalPrevented += 1) },
    'https://example.test/escape'
  )
  assert.equal(externalPrevented, 1)

  let sameOriginPrevented = 0
  webContents.emit(
    'will-navigate',
    { preventDefault: () => (sameOriginPrevented += 1) },
    'http://127.0.0.1:48123/issues'
  )
  assert.equal(sameOriginPrevented, 0)

  await assert.rejects(
    fixture.controller.setPresentation({
      active: true,
      bounds: { height: 640, width: 960, x: 0, y: 52 },
      url: 'http://127.0.0.1:48123/'
    }),
    (error) => error?.code === 'PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID'
  )
  await assert.rejects(
    fixture.controller.setPresentation({
      active: true,
      bounds: { height: 640, width: 960, x: 0, y: 52 },
      zoomFactor: 0.5
    }),
    (error) => error?.code === 'PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID'
  )
  await assert.rejects(
    fixture.controller.setPresentation({
      active: true,
      bounds: { height: 0, width: 960, x: 0, y: 52 }
    }),
    (error) => error?.code === 'PAPERCLIP_NATIVE_VIEW_PRESENTATION_INVALID'
  )
})

test('disposes the Main-owned binding and view exactly once', async () => {
  const fixture = createFixture()
  await fixture.controller.setPresentation({
    active: true,
    bounds: { height: 640, width: 960, x: 0, y: 52 }
  })

  await fixture.controller.dispose()
  await fixture.controller.dispose()

  assert.equal(fixture.bindings[0].receipt.disposed, 1)
  assert.equal(fixture.views[0].webContents.closed, 1)
  assert.deepEqual(fixture.removed, [fixture.views[0]])
  await assert.rejects(
    fixture.controller.setPresentation({
      active: true,
      bounds: { height: 640, width: 960, x: 0, y: 52 }
    }),
    (error) => error?.code === 'PAPERCLIP_NATIVE_VIEW_DISPOSED'
  )
})
