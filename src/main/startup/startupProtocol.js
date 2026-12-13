export const STARTUP_CHANNELS = Object.freeze({
  STATE: 'githave-startup:state',
  RETRY: 'githave-startup:retry'
})

export const STARTUP_STAGES = Object.freeze({
  BOOT: 'boot',
  RESOURCES: 'resources',
  ENVIRONMENT: 'environment',
  WORKSPACE: 'workspace',
  FAILED: 'failed'
})

export const STARTUP_STAGE_ORDER = Object.freeze([
  STARTUP_STAGES.BOOT,
  STARTUP_STAGES.RESOURCES,
  STARTUP_STAGES.ENVIRONMENT,
  STARTUP_STAGES.WORKSPACE
])

export function isStartupStage(value) {
  return STARTUP_STAGE_ORDER.includes(value) || value === STARTUP_STAGES.FAILED
}
