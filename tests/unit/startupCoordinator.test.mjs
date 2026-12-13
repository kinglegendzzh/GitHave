import test from 'node:test'
import assert from 'node:assert/strict'
import { StartupCoordinator } from '../../src/main/startup/StartupCoordinator.js'
import { STARTUP_STAGES } from '../../src/main/startup/startupProtocol.js'

function fakeWindow() {
  const sent = []
  return {
    sent,
    destroyed: false,
    visible: false,
    focused: false,
    opacity: 1,
    webContents: { send: (channel, payload) => sent.push({ channel, payload }) },
    isDestroyed() {
      return this.destroyed
    },
    show() {
      this.visible = true
    },
    focus() {
      this.focused = true
    },
    setOpacity(value) {
      this.opacity = value
    },
    destroy() {
      this.destroyed = true
    }
  }
}

test('publishes only validated forward-moving startup stages', () => {
  const startupWindow = fakeWindow()
  const coordinator = new StartupCoordinator({
    startupWindow,
    mainWindow: fakeWindow(),
    platform: 'darwin',
    wait: async () => {}
  })

  assert.equal(coordinator.publish(STARTUP_STAGES.RESOURCES), true)
  assert.equal(coordinator.publish(STARTUP_STAGES.BOOT), false)
  assert.equal(coordinator.publish('unknown'), false)
  assert.deepEqual(
    startupWindow.sent.map(({ payload }) => payload.stage),
    ['resources']
  )
})

test('handoff shows the main window and destroys the startup window once', async () => {
  const startupWindow = fakeWindow()
  const mainWindow = fakeWindow()
  const coordinator = new StartupCoordinator({
    startupWindow,
    mainWindow,
    platform: 'darwin',
    wait: async () => {}
  })

  await coordinator.handoff()
  await coordinator.handoff()

  assert.equal(mainWindow.visible, true)
  assert.equal(mainWindow.focused, true)
  assert.equal(mainWindow.opacity, 1)
  assert.equal(startupWindow.destroyed, true)
})

test('failure keeps the startup window visible and the main window hidden', () => {
  const startupWindow = fakeWindow()
  const mainWindow = fakeWindow()
  const coordinator = new StartupCoordinator({
    startupWindow,
    mainWindow,
    platform: 'linux',
    wait: async () => {}
  })

  coordinator.fail({ retryable: true })

  assert.equal(startupWindow.visible, true)
  assert.equal(mainWindow.visible, false)
  assert.deepEqual(startupWindow.sent.at(-1)?.payload, {
    stage: 'failed',
    retryable: true
  })
})

test('dispose is idempotent and blocks later publication', () => {
  const startupWindow = fakeWindow()
  const coordinator = new StartupCoordinator({
    startupWindow,
    mainWindow: fakeWindow(),
    platform: 'linux',
    wait: async () => {}
  })

  coordinator.dispose()
  coordinator.dispose()

  assert.equal(startupWindow.destroyed, true)
  assert.equal(coordinator.publish(STARTUP_STAGES.RESOURCES), false)
  assert.deepEqual(startupWindow.sent, [])
})
