import {
  STARTUP_CHANNELS,
  STARTUP_STAGE_ORDER,
  STARTUP_STAGES,
  isStartupStage
} from './startupProtocol.js'

export class StartupCoordinator {
  #currentIndex = 0
  #finished = false

  constructor({ startupWindow, mainWindow, platform, wait }) {
    this.startupWindow = startupWindow
    this.mainWindow = mainWindow
    this.platform = platform
    this.wait = wait
  }

  publish(stage) {
    if (this.#finished || !isStartupStage(stage) || stage === STARTUP_STAGES.FAILED) return false
    const nextIndex = STARTUP_STAGE_ORDER.indexOf(stage)
    if (nextIndex <= this.#currentIndex) return false
    this.#currentIndex = nextIndex
    this.#send({ stage, retryable: false })
    return true
  }

  fail({ retryable } = {}) {
    if (this.#finished) return false
    if (!this.startupWindow.isDestroyed()) this.startupWindow.show()
    this.#send({ stage: STARTUP_STAGES.FAILED, retryable: retryable === true })
    return true
  }

  async handoff() {
    if (this.#finished) return false
    this.#finished = true

    if (!this.mainWindow.isDestroyed()) {
      const canFade = this.platform === 'darwin' || this.platform === 'win32'
      if (canFade) this.mainWindow.setOpacity(0)
      this.mainWindow.show()

      if (canFade) {
        for (let step = 1; step <= 10; step += 1) {
          const ratio = step / 10
          this.mainWindow.setOpacity(ratio)
          if (!this.startupWindow.isDestroyed()) this.startupWindow.setOpacity(1 - ratio)
          await this.wait(22)
        }
      }

      this.mainWindow.focus()
    }

    if (!this.startupWindow.isDestroyed()) this.startupWindow.destroy()
    return true
  }

  dispose() {
    this.#finished = true
    if (!this.startupWindow.isDestroyed()) this.startupWindow.destroy()
  }

  #send(payload) {
    if (!this.startupWindow.isDestroyed()) {
      this.startupWindow.webContents.send(STARTUP_CHANNELS.STATE, Object.freeze({ ...payload }))
    }
  }
}
