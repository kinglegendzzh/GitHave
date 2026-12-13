import { contextBridge, ipcRenderer } from 'electron'

const STATE_CHANNEL = 'githave-startup:state'
const RETRY_CHANNEL = 'githave-startup:retry'
const STAGES = new Set(['boot', 'resources', 'environment', 'workspace', 'failed'])

function normalizeState(value) {
  if (!value || typeof value !== 'object' || !STAGES.has(value.stage)) return null
  return Object.freeze({
    stage: value.stage,
    retryable: value.stage === 'failed' && value.retryable === true
  })
}

contextBridge.exposeInMainWorld(
  'githaveStartup',
  Object.freeze({
    onStageChange(callback) {
      if (typeof callback !== 'function') throw new TypeError('callback must be a function')
      const listener = (_event, value) => {
        const state = normalizeState(value)
        if (state) callback(state)
      }
      ipcRenderer.on(STATE_CHANNEL, listener)
      return () => ipcRenderer.removeListener(STATE_CHANNEL, listener)
    },
    retry() {
      return ipcRenderer.invoke(RETRY_CHANNEL)
    }
  })
)
