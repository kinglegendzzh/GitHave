'use strict'

const CHANNELS = Object.freeze({
  get: 'githave-agent-graphs:get',
  save: 'githave-agent-graphs:save',
  run: 'githave-agent-graphs:run',
  importPlanPackage: 'githave-agent-graphs:import-plan-package',
  exportPlanPackage: 'githave-agent-graphs:export-plan-package',
  importWayfinderTickets: 'githave-agent-graphs:import-wayfinder-tickets'
})
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

function fail() {
  const error = new Error('INVALID_AGENT_GRAPH_SURFACE')
  error.code = 'INVALID_AGENT_GRAPH_SURFACE'
  throw error
}

function plain(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.prototype.toString.call(value) === '[object Object]'
  )
}

function exact(value, keys) {
  if (!plain(value)) fail()
  const actual = Reflect.ownKeys(value)
  if (
    actual.some((key) => typeof key !== 'string') ||
    actual.length !== keys.length ||
    keys.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    fail()
  }
}

function clone(value, maximumBytes = 6 * 1024 * 1024) {
  let encoded
  try {
    encoded = JSON.stringify(value)
  } catch {
    fail()
  }
  if (typeof encoded !== 'string' || Buffer.byteLength(encoded, 'utf8') > maximumBytes) fail()
  try {
    return Object.freeze(structuredClone(value))
  } catch {
    fail()
  }
}

function validateLookup(input) {
  exact(input, ['repoId'])
  if (typeof input.repoId !== 'string' || !ID_PATTERN.test(input.repoId)) fail()
  return clone(input, 512)
}

function validateRun(input) {
  exact(input, ['graphId', 'revision'])
  if (
    typeof input.graphId !== 'string' ||
    !ID_PATTERN.test(input.graphId) ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 1
  ) {
    fail()
  }
  return clone(input, 512)
}

function validateGraph(input) {
  const expected =
    input?.schemaVersion === 2
      ? [
          'schemaVersion',
          'graphId',
          'repoId',
          'revision',
          'executionMode',
          'nodes',
          'edges',
          'viewport'
        ]
      : ['schemaVersion', 'graphId', 'repoId', 'revision', 'nodes', 'edges', 'viewport']
  exact(input, expected)
  if (
    (input.schemaVersion !== 1 && input.schemaVersion !== 2) ||
    typeof input.graphId !== 'string' ||
    !ID_PATTERN.test(input.graphId) ||
    typeof input.repoId !== 'string' ||
    !ID_PATTERN.test(input.repoId) ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0 ||
    !Array.isArray(input.nodes) ||
    input.nodes.length > 256 ||
    !Array.isArray(input.edges) ||
    input.edges.length > 1024 ||
    !plain(input.viewport)
  ) {
    fail()
  }
  return clone(input)
}

function validateIdentity(input) {
  exact(input, ['graphId', 'repoId', 'revision'])
  if (
    typeof input.graphId !== 'string' ||
    !ID_PATTERN.test(input.graphId) ||
    typeof input.repoId !== 'string' ||
    !ID_PATTERN.test(input.repoId) ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0
  ) {
    fail()
  }
}

function validatePlanImport(input) {
  exact(input, ['identity', 'manifest', 'files'])
  validateIdentity(input.identity)
  if (!plain(input.manifest) || !plain(input.files)) fail()
  return clone(input)
}

function validateWayfinderImport(input) {
  exact(input, ['identity', 'toolId', 'tickets'])
  validateIdentity(input.identity)
  if (
    (input.toolId !== 'codex' && input.toolId !== 'claude') ||
    !Array.isArray(input.tickets) ||
    input.tickets.length === 0 ||
    input.tickets.length > 256
  ) {
    fail()
  }
  return clone(input)
}

function createAgentGraphsApi(ipcRenderer) {
  if (typeof ipcRenderer?.invoke !== 'function') fail()
  return Object.freeze({
    get: Object.freeze(async (input) =>
      clone(await ipcRenderer.invoke(CHANNELS.get, validateLookup(input)))
    ),
    save: Object.freeze(async (graph) =>
      clone(await ipcRenderer.invoke(CHANNELS.save, validateGraph(graph)))
    ),
    run: Object.freeze(async (input) =>
      clone(await ipcRenderer.invoke(CHANNELS.run, validateRun(input)))
    ),
    importPlanPackage: Object.freeze(async (input) =>
      clone(await ipcRenderer.invoke(CHANNELS.importPlanPackage, validatePlanImport(input)))
    ),
    exportPlanPackage: Object.freeze(async (graph) =>
      clone(await ipcRenderer.invoke(CHANNELS.exportPlanPackage, validateGraph(graph)))
    ),
    importWayfinderTickets: Object.freeze(async (input) =>
      clone(
        await ipcRenderer.invoke(CHANNELS.importWayfinderTickets, validateWayfinderImport(input))
      )
    )
  })
}

module.exports = Object.freeze({ CHANNELS, createAgentGraphsApi })
