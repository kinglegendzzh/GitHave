'use strict'

const CHANNELS = Object.freeze({
  snapshot: 'githave-agent-workflows:snapshot',
  createTask: 'githave-agent-workflows:create-task'
})
const TOOL_IDS = new Set(['claude', 'codex'])
const CONTEXT_MODES = new Set(['indexed', 'repository'])
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

function fail() {
  const error = new Error('INVALID_AGENT_WORKFLOW_SURFACE')
  error.code = 'INVALID_AGENT_WORKFLOW_SURFACE'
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

function boundedText(value, minimum, maximum) {
  return typeof value === 'string' && value.trim().length >= minimum && value.length <= maximum
}

function clone(value, maximumBytes = 1024 * 1024) {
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

function validateCreateTask(input) {
  exact(input, ['repoId', 'toolId', 'title', 'description', 'contextMode'])
  if (
    typeof input.repoId !== 'string' ||
    !ID_PATTERN.test(input.repoId) ||
    !TOOL_IDS.has(input.toolId) ||
    !boundedText(input.title, 1, 512) ||
    !boundedText(input.description, 1, 16_384) ||
    !CONTEXT_MODES.has(input.contextMode)
  ) {
    fail()
  }
  return clone(input, 20 * 1024)
}

function createAgentWorkflowsApi(ipcRenderer) {
  if (typeof ipcRenderer?.invoke !== 'function') fail()
  return Object.freeze({
    snapshot: Object.freeze(async () => clone(await ipcRenderer.invoke(CHANNELS.snapshot))),
    createTask: Object.freeze(async (input) =>
      clone(await ipcRenderer.invoke(CHANNELS.createTask, validateCreateTask(input)))
    )
  })
}

module.exports = Object.freeze({ CHANNELS, createAgentWorkflowsApi })
