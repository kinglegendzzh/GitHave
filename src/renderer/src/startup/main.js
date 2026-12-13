import { createStartupMotion, normalizeStartupVariant } from './artStartup.js'

const LABELS = Object.freeze({
  boot: '正在启动',
  resources: '准备资源',
  environment: '载入环境',
  workspace: '打开工作区',
  failed: '启动未完成'
})
const label = document.querySelector('#stage-label')
const retry = document.querySelector('#retry')
const shell = document.querySelector('.startup-shell')
let startupMotion = null

function applyStage(state) {
  const stage = LABELS[state.stage] ? state.stage : 'boot'

  label.textContent = LABELS[stage]
  retry.hidden = !(stage === 'failed' && state.retryable === true)
  shell.dataset.stage = stage
  shell.setAttribute('aria-busy', stage === 'failed' ? 'false' : 'true')
  startupMotion?.setStage(stage)
}

const artRoot = document.querySelector('#art-startup')
const startupVariant =
  normalizeStartupVariant(new URLSearchParams(globalThis.location.search).get('variant')) ?? 'A'
artRoot.dataset.variant = startupVariant
try {
  startupMotion = createStartupMotion(artRoot, startupVariant)
} catch {
  artRoot.dataset.motion = 'static'
}

applyStage({ stage: 'boot', retryable: false })

const startupBridge = window.githaveStartup
const unsubscribe = startupBridge?.onStageChange?.((state) => applyStage(state)) ?? (() => {})

retry.addEventListener('click', async () => {
  retry.disabled = true
  try {
    await startupBridge?.retry?.()
  } finally {
    retry.disabled = false
  }
})

window.addEventListener(
  'beforeunload',
  () => {
    unsubscribe()
    startupMotion?.dispose()
  },
  { once: true }
)
