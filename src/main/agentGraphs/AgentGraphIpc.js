export const AGENT_GRAPH_IPC_CHANNELS = Object.freeze({
  get: 'githave-agent-graphs:get',
  save: 'githave-agent-graphs:save',
  run: 'githave-agent-graphs:run',
  importPlanPackage: 'githave-agent-graphs:import-plan-package',
  exportPlanPackage: 'githave-agent-graphs:export-plan-package',
  importWayfinderTickets: 'githave-agent-graphs:import-wayfinder-tickets'
})

const publicErrors = new Set([
  'AGENT_GRAPH_INPUT_INVALID',
  'AGENT_GRAPH_REVISION_CONFLICT',
  'AGENT_GRAPH_DISPATCH_BUSY',
  'AGENT_GRAPH_RESPONSE_INVALID',
  'AGENT_GRAPH_REPOSITORY_MISMATCH',
  'AGENT_GRAPH_NODE_LIMIT',
  'AGENT_GRAPH_EDGE_LIMIT',
  'AGENT_GRAPH_CYCLE',
  'AGENT_GRAPH_RUNTIME_NOT_READY',
  'AGENT_GRAPH_INDEX_NOT_READY',
  'AGENT_GRAPH_PAPERCLIP_UNAVAILABLE',
  'AGENT_GRAPH_BINDING_UNAVAILABLE',
  'AGENT_GRAPH_AGENT_UNAVAILABLE',
  'AGENT_GRAPH_EXECUTOR_UNSUPPORTED',
  'AGENT_GRAPH_PLAN_PACKAGE_INVALID',
  'AGENT_GRAPH_PROMPT_MISSING',
  'AGENT_GRAPH_IMPORT_INVALID',
  'AGENT_GRAPH_IMPORT_PATH_INVALID',
  'AGENT_GRAPH_IMPORT_LIMIT',
  'AGENT_GRAPH_EXPORT_INVALID'
])

// Electron drops custom Error properties. Return only a stable code, never raw exception text.
async function graphResult(operation, fallback) {
  try {
    return await operation()
  } catch (error) {
    return { graphError: publicErrors.has(error?.code) ? error.code : fallback }
  }
}

export function registerAgentGraphIpc({ ipcMain, service, authorizeSender } = {}) {
  if (
    typeof ipcMain?.handle !== 'function' ||
    typeof ipcMain?.removeHandler !== 'function' ||
    typeof service?.getForRepository !== 'function' ||
    typeof service?.save !== 'function' ||
    typeof service?.run !== 'function' ||
    typeof service?.importPlanPackage !== 'function' ||
    typeof service?.exportPlanPackage !== 'function' ||
    typeof service?.importWayfinderTickets !== 'function' ||
    typeof authorizeSender !== 'function'
  ) {
    throw new TypeError('Invalid Agent graph IPC dependencies')
  }
  const guard = (event) => {
    if (authorizeSender(event) !== true) {
      const error = new Error('Agent graph sender is invalid')
      error.code = 'AGENT_GRAPH_SENDER_INVALID'
      throw error
    }
  }
  ipcMain.handle(AGENT_GRAPH_IPC_CHANNELS.get, async (event, input) => {
    guard(event)
    return graphResult(() => service.getForRepository(input), 'AGENT_GRAPH_SERVICE_UNAVAILABLE')
  })
  ipcMain.handle(AGENT_GRAPH_IPC_CHANNELS.save, async (event, graph) => {
    guard(event)
    return graphResult(() => service.save(graph), 'AGENT_GRAPH_SAVE_FAILED')
  })
  ipcMain.handle(AGENT_GRAPH_IPC_CHANNELS.run, async (event, input) => {
    guard(event)
    return graphResult(() => service.run(input), 'AGENT_GRAPH_RUN_FAILED')
  })
  ipcMain.handle(AGENT_GRAPH_IPC_CHANNELS.importPlanPackage, async (event, input) => {
    guard(event)
    return graphResult(() => service.importPlanPackage(input), 'AGENT_GRAPH_IMPORT_INVALID')
  })
  ipcMain.handle(AGENT_GRAPH_IPC_CHANNELS.exportPlanPackage, async (event, input) => {
    guard(event)
    return graphResult(() => service.exportPlanPackage(input), 'AGENT_GRAPH_EXPORT_INVALID')
  })
  ipcMain.handle(AGENT_GRAPH_IPC_CHANNELS.importWayfinderTickets, async (event, input) => {
    guard(event)
    return graphResult(() => service.importWayfinderTickets(input), 'AGENT_GRAPH_IMPORT_INVALID')
  })
  let disposed = false
  return Object.freeze(() => {
    if (disposed) return
    disposed = true
    for (const channel of Object.values(AGENT_GRAPH_IPC_CHANNELS)) ipcMain.removeHandler(channel)
  })
}
