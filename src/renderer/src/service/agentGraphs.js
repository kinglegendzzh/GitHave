function unavailable() {
  const error = new Error('Agent graph service is unavailable')
  error.code = 'AGENT_GRAPH_SERVICE_UNAVAILABLE'
  throw error
}

async function unwrap(request) {
  const response = await request
  if (Object.hasOwn(response ?? {}, 'graphError')) {
    const error = new Error('Agent graph operation failed')
    error.code =
      typeof response.graphError === 'string' &&
      /^AGENT_GRAPH_[A-Z_]{1,50}$/u.test(response.graphError)
        ? response.graphError
        : 'AGENT_GRAPH_SERVICE_UNAVAILABLE'
    throw error
  }
  return response
}

function api() {
  const value = window.githaveAgentGraphs
  if (
    typeof value?.get !== 'function' ||
    typeof value?.save !== 'function' ||
    typeof value?.run !== 'function' ||
    typeof value?.importPlanPackage !== 'function' ||
    typeof value?.exportPlanPackage !== 'function' ||
    typeof value?.importWayfinderTickets !== 'function'
  ) {
    unavailable()
  }
  return value
}

export async function getAgentGraph(repoId) {
  return unwrap(api().get({ repoId }))
}

export async function saveAgentGraph(graph) {
  return unwrap(api().save(graph))
}

export async function runAgentGraph(graphId, revision) {
  return unwrap(api().run({ graphId, revision }))
}

export async function importPlanPackage(input) {
  return unwrap(api().importPlanPackage(input))
}

export async function exportPlanPackage(graph) {
  return unwrap(api().exportPlanPackage(graph))
}

export async function importWayfinderTickets(input) {
  return unwrap(api().importWayfinderTickets(input))
}
