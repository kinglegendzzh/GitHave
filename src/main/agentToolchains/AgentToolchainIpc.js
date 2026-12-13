const CHANNELS = Object.freeze({
  list: 'githave-agent-toolchains:list',
  mutate: 'githave-agent-toolchains:mutate',
  readCcSwitch: 'githave-agent-toolchains:cc-switch-read',
  mutateCcSwitch: 'githave-agent-toolchains:cc-switch-mutate',
  progress: 'githave-agent-toolchains:progress'
})

export class AgentToolchainIpcError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AgentToolchainIpcError'
    this.code = code
  }
}

function fail(code, message) {
  throw new AgentToolchainIpcError(code, message)
}

export function registerAgentToolchainIpc({ ipcMain, controller, authorizeSender } = {}) {
  if (
    typeof ipcMain?.handle !== 'function' ||
    typeof ipcMain?.removeHandler !== 'function' ||
    typeof controller?.list !== 'function' ||
    typeof controller?.mutate !== 'function' ||
    typeof controller?.readCcSwitch !== 'function' ||
    typeof controller?.mutateCcSwitch !== 'function' ||
    typeof authorizeSender !== 'function'
  ) {
    fail('AGENT_TOOLCHAIN_IPC_INVALID', 'Agent toolchain IPC dependencies are incomplete')
  }
  const guard = (event) => {
    if (authorizeSender(event) !== true) {
      fail('AGENT_TOOLCHAIN_IPC_SENDER_INVALID', 'Agent toolchain sender is invalid')
    }
  }
  ipcMain.handle(CHANNELS.list, async (event) => {
    guard(event)
    return controller.list()
  })
  ipcMain.handle(CHANNELS.mutate, async (event, input) => {
    guard(event)
    return controller.mutate(input)
  })
  ipcMain.handle(CHANNELS.readCcSwitch, async (event, input) => {
    guard(event)
    return controller.readCcSwitch(input)
  })
  ipcMain.handle(CHANNELS.mutateCcSwitch, async (event, input) => {
    guard(event)
    return controller.mutateCcSwitch(input)
  })
  let disposed = false
  return Object.freeze(() => {
    if (disposed) return
    disposed = true
    ipcMain.removeHandler(CHANNELS.list)
    ipcMain.removeHandler(CHANNELS.mutate)
    ipcMain.removeHandler(CHANNELS.readCcSwitch)
    ipcMain.removeHandler(CHANNELS.mutateCcSwitch)
  })
}

export const AGENT_TOOLCHAIN_IPC_CHANNELS = CHANNELS
