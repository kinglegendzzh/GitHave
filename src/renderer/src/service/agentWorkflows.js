function unavailable() {
  const error = new Error('Agent workflow service is unavailable')
  error.code = 'AGENT_WORKFLOW_SERVICE_UNAVAILABLE'
  throw error
}

export async function getAgentWorkflowSnapshot() {
  const api = window.githaveAgentWorkflows
  if (typeof api?.snapshot !== 'function') unavailable()
  return api.snapshot()
}

export async function previewProjectMemory(input) {
  const memory = window.githaveProjectMemory
  if (typeof memory?.preview !== 'function') return { status: 'unavailable' }
  return memory.preview(input)
}

export async function createGovernedAgentTask(input) {
  const api = window.githaveAgentWorkflows
  if (typeof api?.createTask !== 'function') unavailable()
  return api.createTask(input)
}
