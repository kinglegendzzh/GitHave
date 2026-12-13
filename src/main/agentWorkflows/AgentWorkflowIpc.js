export const AGENT_WORKFLOW_IPC_CHANNELS = Object.freeze({
  snapshot: 'githave-agent-workflows:snapshot',
  createTask: 'githave-agent-workflows:create-task'
})

export function registerAgentWorkflowIpc({ ipcMain, service, authorizeSender } = {}) {
  if (
    typeof ipcMain?.handle !== 'function' ||
    typeof ipcMain?.removeHandler !== 'function' ||
    typeof service?.snapshot !== 'function' ||
    typeof service?.createTask !== 'function' ||
    typeof authorizeSender !== 'function'
  ) {
    throw new TypeError('Invalid Agent workflow IPC dependencies')
  }
  const guard = (event) => {
    if (authorizeSender(event) !== true) {
      const error = new Error('Agent workflow sender is invalid')
      error.code = 'AGENT_WORKFLOW_SENDER_INVALID'
      throw error
    }
  }
  ipcMain.handle(AGENT_WORKFLOW_IPC_CHANNELS.snapshot, async (event) => {
    guard(event)
    return service.snapshot()
  })
  ipcMain.handle(AGENT_WORKFLOW_IPC_CHANNELS.createTask, async (event, input) => {
    guard(event)
    return service.createTask(input)
  })
  let disposed = false
  return Object.freeze(() => {
    if (disposed) return
    disposed = true
    ipcMain.removeHandler(AGENT_WORKFLOW_IPC_CHANNELS.snapshot)
    ipcMain.removeHandler(AGENT_WORKFLOW_IPC_CHANNELS.createTask)
  })
}
