<template>
  <ConfigProvider :locale="arcoLocale">
    <section
      :key="stableKey"
      class="paperclip-workspace-host"
      :data-paperclip-state="state"
      :data-paperclip-workspace-mode="workspaceMode"
    >
      <nav
        v-if="showProfessionalControls"
        class="governance-strip"
        :aria-label="t('agent.workspaceNavigation.shortcuts')"
      >
        <span class="governance-strip__identity">
          <ProjectScout pose="dispatch" />
          <strong>GitHave</strong>
        </span>
        <button
          v-for="(icon, view) in governanceIcons"
          :key="view"
          type="button"
          :title="governanceLabel(view)"
          :aria-label="governanceLabel(view)"
          @click="openGovernance({ view, entityIds: {} })"
        >
          <v-icon size="17">{{ icon }}</v-icon>
          <span>{{ t('agent.workflow.plan.views.' + view) }}</span>
        </button>
      </nav>
      <nav
        ref="modeSwitch"
        class="paperclip-workspace-host__mode-switch"
        data-paperclip-workspace-mode-switch
        :aria-label="t('agent.paperclipHost.modeLabel')"
      >
        <RadioGroup
          type="button"
          size="small"
          :model-value="workspaceMode"
          @change="selectWorkspaceMode"
        >
          <Radio value="simple">
            <v-icon size="16">mdi-view-dashboard-outline</v-icon>
            {{ t('agent.paperclipHost.modeSimple') }}
          </Radio>
          <Radio value="professional" :disabled="state !== 'ready'">
            <v-icon size="16">mdi-view-grid-plus-outline</v-icon>
            {{ t('agent.paperclipHost.modeProfessional') }}
          </Radio>
          <Radio value="canvas">
            <v-icon size="16">mdi-vector-polyline</v-icon>
            {{ t('agent.paperclipHost.modeCanvas') }}
          </Radio>
        </RadioGroup>
      </nav>

      <Alert
        v-if="diagnosticCode && workspaceMode !== 'canvas'"
        class="paperclip-workspace-host__diagnostic"
        data-paperclip-native-diagnostic
        type="error"
        :title="t('agent.paperclipHost.errorTitle')"
        show-icon
      >
        <div class="paperclip-workspace-host__diagnostic-copy">
          <span>{{ diagnosticMessage }}</span>
          <code>{{ diagnosticCode }}</code>
        </div>
        <template #action>
          <Button type="primary" size="small" data-paperclip-retry @click="retryWorkspace">
            {{ t('agent.paperclipHost.retry') }}
          </Button>
        </template>
      </Alert>

      <div
        v-if="state === 'mounting' && workspaceMode !== 'canvas'"
        class="paperclip-workspace-host__progress"
        data-paperclip-native-progress
        role="status"
        aria-live="polite"
      >
        <ProjectScout pose="guide" />
        <span class="paperclip-workspace-host__eyebrow">{{
          t('agent.paperclipHost.progressEyebrow')
        }}</span>
        <Spin :size="28" :tip="t('agent.paperclipHost.progressTitle')" />
        <Steps :current="loadingStageIndex" small>
          <Step :title="t('agent.paperclipHost.stageRuntime')" />
          <Step :title="t('agent.paperclipHost.stageWorkspace')" />
          <Step :title="t('agent.paperclipHost.stageBoard')" />
        </Steps>
      </div>

      <div
        class="paperclip-workspace-host__surface paperclip-workspace-host__surface--simple"
        data-paperclip-workspace-simple
        :data-active="workspaceMode === 'simple'"
        :aria-hidden="workspaceMode !== 'simple'"
      >
        <div
          :id="rootId"
          ref="rootElement"
          class="paperclip-workspace-host__root"
          :aria-busy="state === 'mounting'"
        />
      </div>
      <div
        ref="professionalViewElement"
        class="paperclip-workspace-host__surface paperclip-workspace-host__surface--professional"
        data-paperclip-workspace-professional
        :data-active="workspaceMode === 'professional'"
        :aria-hidden="workspaceMode !== 'professional'"
      >
        <div
          v-if="showProfessionalControls && professionalStatus !== 'visible'"
          class="professional-feedback"
          :role="professionalStatus === 'failed' ? 'alert' : 'status'"
        >
          <ProjectScout pose="dispatch" />
          <template v-if="professionalStatus === 'failed'">
            <strong>{{ t('agent.workspaceNavigation.failed') }}</strong>
            <span>{{ t('agent.workspaceNavigation.recover') }}</span>
            <div>
              <button type="button" @click="selectWorkspaceMode('canvas')">
                {{ t('agent.workspaceNavigation.return') }}
              </button>
              <button type="button" class="retry" @click="retryProfessionalView">
                {{ t('agent.workspaceNavigation.retry') }}
              </button>
            </div>
          </template>
          <template v-else>
            <strong>{{ t('agent.workspaceNavigation.opening') }}</strong>
            <span>{{ t('agent.workspaceNavigation.wait') }}</span>
          </template>
        </div>
      </div>
      <div
        class="paperclip-workspace-host__surface paperclip-workspace-host__surface--canvas"
        data-paperclip-workspace-canvas
        :data-active="workspaceMode === 'canvas'"
        :aria-hidden="workspaceMode !== 'canvas'"
      >
        <AgentFlowWorkspace embedded @governance="openGovernance" />
      </div>
      <div
        :id="portalId"
        ref="portalElement"
        class="paperclip-workspace-host__portal"
        :inert="workspaceMode !== 'simple'"
        aria-live="polite"
      />
    </section>
  </ConfigProvider>
</template>

<script setup>
import {
  Alert,
  Button,
  ConfigProvider,
  Radio,
  RadioGroup,
  Spin,
  Step,
  Steps
} from '@arco-design/web-vue'
import enUS from '@arco-design/web-vue/es/locale/lang/en-us'
import zhCN from '@arco-design/web-vue/es/locale/lang/zh-cn'
import '@arco-design/web-vue/es/alert/style/css.js'
import '@arco-design/web-vue/es/button/style/css.js'
import '@arco-design/web-vue/es/radio/style/css.js'
import '@arco-design/web-vue/es/spin/style/css.js'
import '@arco-design/web-vue/es/steps/style/css.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { enqueuePaperclipLifecycle } from '../utils/paperclipLifecycleQueue.js'
import { clipProfessionalViewBounds } from '../utils/paperclipProfessionalBounds.js'
import AgentFlowWorkspace from './AgentFlowWorkspace.vue'
import ProjectScout from './components/ProjectScout.vue'

const CLOSED_VIEWS = new Set([
  'tasks',
  'agents',
  'skills',
  'approvals',
  'costs',
  'activity',
  'project',
  'settings'
])
const CLOSED_THEMES = new Set(['dark', 'light', 'system'])
const HOST_INTENTS = new Set([
  'terminal.pending',
  'file.readonly',
  'review.open',
  'tab.focus',
  'notify',
  'tab.state'
])
const ENTITY_ID_KEYS = Object.freeze([
  'companyId',
  'fileId',
  'issueId',
  'projectId',
  'runId',
  'snapshotRequestId',
  'workspaceId'
])
const WORKSPACE_DIAGNOSTIC_DELAYS_MS = Object.freeze([0, 250, 2000])
const MOUNT_PENDING_DIAGNOSTIC_MS = 5000
const CONTENT_READY_TIMEOUT_MS = 12000
const LOADING_STAGE_DELAYS_MS = Object.freeze([1200, 3200])
const EMBEDDED_WORKSPACE_READY_SELECTOR =
  '[data-paperclip-embedded-layout][data-paperclip-visual-system]'

const props = defineProps({
  instanceKey: {
    type: String,
    default: 'primary'
  },
  location: {
    type: Object,
    default: () => ({ entityIds: {}, revision: 0, view: 'tasks' })
  },
  theme: {
    type: String,
    default: 'system'
  }
})
const emit = defineEmits(['host-intent'])
const { locale, t } = useI18n()
const route = useRoute()
let pendingGovernance = null

function closedPaperclipLocale(value) {
  return value === 'zh-CN' ? 'zh-CN' : 'en'
}

function normalizeStableKey(value) {
  const candidate = typeof value === 'string' ? value.trim() : ''
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(candidate) ? candidate : 'primary'
}

const stableKey = normalizeStableKey(props.instanceKey)
const instanceId = `githave-paperclip-${stableKey}`
const rootId = `githave-paperclip-root-${stableKey}`
const portalId = `githave-paperclip-portal-${stableKey}`
const rootElement = ref(null)
const portalElement = ref(null)
const professionalViewElement = ref(null)
const modeSwitch = ref(null)
const state = ref('idle')
function closedWorkspaceMode(value) {
  return value === 'professional' || value === 'canvas' ? value : 'simple'
}

const workspaceMode = ref(closedWorkspaceMode(route.query.mode))
const professionalStatus = ref('idle')
const showProfessionalControls = computed(
  () => workspaceMode.value === 'professional' && state.value === 'ready'
)
const governanceIcons = {
  tasks: 'mdi-clipboard-text-outline',
  approvals: 'mdi-check-decagram-outline',
  activity: 'mdi-pulse',
  costs: 'mdi-wallet-outline'
}
let nativeDestination = null
function requiresProfessionalView(view) {
  return view === 'activity' || view === 'costs'
}
function governanceLabel(view) {
  return t(
    requiresProfessionalView(view)
      ? 'agent.workspaceNavigation.openProfessional'
      : 'agent.workspaceNavigation.open',
    { view: t('agent.workflow.plan.views.' + view) }
  )
}
const diagnosticCode = ref('')
const diagnosticMessage = ref('')
const loadingStage = ref('runtime')
const arcoLocale = computed(() => (locale.value === 'zh-CN' ? zhCN : enUS))
const loadingStageIndex = computed(() => {
  if (loadingStage.value === 'workspace') return 2
  if (loadingStage.value === 'board') return 3
  return 1
})
const mountStarted = ref(false)
const mounted = ref(false)
const disposeStarted = ref(false)
const revisionValue = ref(0)
const activeGeneration = ref(0)
const hostIntentRevision = ref(0)
const handledHostEventIds = new Set()
const diagnosticTimers = new Set()
const loadingTimers = new Set()
let hostIntentDispose = null
let mountPendingTimer = null
let contentReadyCancel = null
let professionalResizeObserver = null
let professionalFrameRequest = null
let professionalRevision = 0

function selectWorkspaceMode(mode) {
  if (mode !== 'simple' && mode !== 'professional' && mode !== 'canvas') return
  if (mode === 'professional' && state.value !== 'ready') return
  const previousMode = workspaceMode.value
  workspaceMode.value = mode
  if (previousMode === 'professional' && mode === 'simple' && !pendingGovernance) {
    navigateWorkspace(props.location)
  }
  if (previousMode === 'professional' && mode !== previousMode) {
    nativeDestination = null
    void nextTick(() => modeSwitch.value?.querySelector('input:checked')?.focus())
  }
  // Changing the route query remounts the host. Keep mode changes inside the mounted workspace.
  if (mode !== 'simple') pendingGovernance = null
  void nextTick(scheduleProfessionalViewPresentation)
}

function openGovernance(location) {
  if (!CLOSED_VIEWS.has(location?.view)) return
  if (requiresProfessionalView(location.view) && state.value === 'ready') {
    nativeDestination = { view: location.view, loading: false }
    professionalStatus.value = 'loading'
    selectWorkspaceMode('professional')
    return
  }
  pendingGovernance = location
  selectWorkspaceMode('simple')
  if (state.value === 'ready') {
    navigateWorkspace(location)
    pendingGovernance = null
  }
}

async function openNativeDestination(destination) {
  if (destination.loading) return
  destination.loading = true
  try {
    await navigateWorkspace({ view: destination.view, entityIds: {} })
    if (nativeDestination === destination) nativeDestination = null
  } catch {
    if (nativeDestination !== destination || disposeStarted.value) return
    destination.loading = false
    professionalStatus.value = 'failed'
    console.warn('[PaperclipWorkspaceDiagnostics] governance page unavailable')
    await window.electron.setPaperclipProfessionalView({
      active: false,
      bounds: closedProfessionalBounds()
    })
  }
}

function closedProfessionalBounds() {
  const element = professionalViewElement.value
  if (!(element instanceof HTMLElement)) {
    return Object.freeze({ height: 0, width: 0, x: 0, y: 0 })
  }
  const style = window.getComputedStyle(element)
  if (!element.isConnected || style.display === 'none' || style.visibility === 'hidden') {
    return Object.freeze({ height: 0, width: 0, x: 0, y: 0 })
  }
  const rect = element.getBoundingClientRect()
  return clipProfessionalViewBounds({
    rect,
    viewport: {
      height: window.innerHeight,
      width: window.innerWidth
    }
  })
}

async function presentProfessionalView() {
  if (disposeStarted.value) return
  const requestedActive = showProfessionalControls.value
  if (requestedActive && professionalStatus.value === 'failed') return
  const bounds = closedProfessionalBounds()
  const active = requestedActive && bounds.width > 0 && bounds.height > 0
  const revision = ++professionalRevision
  if (!active) professionalStatus.value = 'idle'
  else if (professionalStatus.value !== 'visible') professionalStatus.value = 'loading'
  try {
    await window.electron.setPaperclipProfessionalView({ active, bounds })
    if (revision === professionalRevision && active && showProfessionalControls.value) {
      professionalStatus.value = 'visible'
      if (nativeDestination) await openNativeDestination(nativeDestination)
    }
  } catch {
    if (revision !== professionalRevision || disposeStarted.value) return
    if (active && showProfessionalControls.value) professionalStatus.value = 'failed'
    console.warn('[PaperclipWorkspaceDiagnostics] native presentation failed', { active })
  }
}

function retryProfessionalView() {
  if (!showProfessionalControls.value || professionalStatus.value !== 'failed') return
  professionalStatus.value = 'idle'
  scheduleProfessionalViewPresentation()
}

function scheduleProfessionalViewPresentation() {
  if (disposeStarted.value) return
  if (professionalFrameRequest !== null) cancelAnimationFrame(professionalFrameRequest)
  professionalFrameRequest = requestAnimationFrame(() => {
    professionalFrameRequest = null
    void presentProfessionalView()
  })
}

function installProfessionalViewObserver() {
  professionalResizeObserver = new ResizeObserver(scheduleProfessionalViewPresentation)
  if (professionalViewElement.value) {
    professionalResizeObserver.observe(professionalViewElement.value)
  }
  window.addEventListener('resize', scheduleProfessionalViewPresentation)
  window.addEventListener('scroll', scheduleProfessionalViewPresentation, true)
  scheduleProfessionalViewPresentation()
}

function disposeProfessionalViewObserver() {
  professionalRevision++
  if (professionalFrameRequest !== null) {
    cancelAnimationFrame(professionalFrameRequest)
    professionalFrameRequest = null
  }
  professionalResizeObserver?.disconnect()
  professionalResizeObserver = null
  window.removeEventListener('resize', scheduleProfessionalViewPresentation)
  window.removeEventListener('scroll', scheduleProfessionalViewPresentation, true)
  const bounds = closedProfessionalBounds()
  void window.electron
    .setPaperclipProfessionalView({ active: false, bounds })
    .catch(() => console.warn('[PaperclipWorkspaceDiagnostics] native hide failed'))
}

function finitePixel(value) {
  return Number.isFinite(value) ? Math.round(value) : 0
}

function closedElementObservation(element) {
  if (!(element instanceof HTMLElement)) {
    return Object.freeze({ present: false })
  }
  const rect = element.getBoundingClientRect()
  const style = window.getComputedStyle(element)
  return Object.freeze({
    backgroundColor: style.backgroundColor,
    childElementCount: element.childElementCount,
    color: style.color,
    connected: element.isConnected,
    descendantCount: element.querySelectorAll('*').length,
    display: style.display,
    height: finitePixel(rect.height),
    opacity: style.opacity,
    overflow: style.overflow,
    position: style.position,
    present: true,
    visibility: style.visibility,
    width: finitePixel(rect.width)
  })
}

function recordWorkspaceObservation(stage) {
  const root = rootElement.value
  const snapshot = Object.freeze({
    diagnosticCode: diagnosticCode.value,
    hasEmbeddedRootClass: root?.classList.contains('githave-paperclip-root') === true,
    hasWorkspaceContent: root?.querySelector(EMBEDDED_WORKSPACE_READY_SELECTOR) !== null,
    host: closedElementObservation(root?.parentElement),
    portal: closedElementObservation(portalElement.value),
    root: closedElementObservation(root),
    stage,
    state: state.value
  })
  console.info('[PaperclipWorkspaceDiagnostics]', JSON.stringify(snapshot))
}

function clearWorkspaceDiagnostics() {
  for (const timer of diagnosticTimers) clearTimeout(timer)
  diagnosticTimers.clear()
}

function scheduleWorkspaceDiagnostics(stage) {
  clearWorkspaceDiagnostics()
  for (const delay of WORKSPACE_DIAGNOSTIC_DELAYS_MS) {
    const timer = setTimeout(() => {
      diagnosticTimers.delete(timer)
      recordWorkspaceObservation(`${stage}:${delay}ms`)
    }, delay)
    diagnosticTimers.add(timer)
  }
}

function clearMountPendingDiagnostic() {
  if (mountPendingTimer === null) return
  clearTimeout(mountPendingTimer)
  mountPendingTimer = null
}

function hasEmbeddedWorkspaceContent() {
  return rootElement.value?.querySelector(EMBEDDED_WORKSPACE_READY_SELECTOR) !== null
}

function waitForEmbeddedWorkspaceContent() {
  if (hasEmbeddedWorkspaceContent()) return Promise.resolve()
  const root = rootElement.value
  if (!(root instanceof HTMLElement)) {
    return Promise.reject(
      Object.assign(new Error('Paperclip workspace root is unavailable'), {
        code: 'PAPERCLIP_CONTAINER_UNAVAILABLE'
      })
    )
  }
  return new Promise((resolve, reject) => {
    let settled = false
    let timer = null
    const observer = new MutationObserver(() => {
      if (hasEmbeddedWorkspaceContent()) finish()
    })
    const finish = (error) => {
      if (settled) return
      settled = true
      observer.disconnect()
      if (timer !== null) clearTimeout(timer)
      contentReadyCancel = null
      if (error) reject(error)
      else resolve()
    }
    contentReadyCancel = () =>
      finish(
        Object.assign(new Error('Paperclip workspace content wait was cancelled'), {
          code: 'PAPERCLIP_CONTENT_WAIT_CANCELLED'
        })
      )
    observer.observe(root, { childList: true, subtree: true })
    timer = setTimeout(() => {
      finish(
        Object.assign(new Error('Paperclip workspace content did not become ready'), {
          code: 'PAPERCLIP_CONTENT_TIMEOUT'
        })
      )
    }, CONTENT_READY_TIMEOUT_MS)
  })
}

function cancelEmbeddedWorkspaceContentWait() {
  contentReadyCancel?.()
  contentReadyCancel = null
}

function stopLoadingProgress() {
  for (const timer of loadingTimers) clearTimeout(timer)
  loadingTimers.clear()
}

function startLoadingProgress() {
  stopLoadingProgress()
  loadingStage.value = 'runtime'
  const stages = ['workspace', 'board']
  LOADING_STAGE_DELAYS_MS.forEach((delay, index) => {
    const timer = setTimeout(() => {
      loadingTimers.delete(timer)
      loadingStage.value = stages[index]
    }, delay)
    loadingTimers.add(timer)
  })
}

function nextRevision() {
  revisionValue.value += 1
  return revisionValue.value
}

function closedLocation(value, revision) {
  const candidate = value && typeof value === 'object' ? value : {}
  const view = CLOSED_VIEWS.has(candidate.view) ? candidate.view : 'tasks'
  const sourceIds =
    candidate.entityIds && typeof candidate.entityIds === 'object' ? candidate.entityIds : {}
  const entityIds = {}
  for (const key of ENTITY_ID_KEYS) {
    const identifier = sourceIds[key]
    if (typeof identifier === 'string' && identifier.length > 0 && identifier.length <= 128) {
      entityIds[key] = identifier
    }
  }
  return Object.freeze({
    entityIds: Object.freeze(entityIds),
    revision: revision,
    view
  })
}

function closedTheme(value) {
  return CLOSED_THEMES.has(value) ? value : 'system'
}

function assertLifecycleShell() {
  const shell = window.githavePaperclipShell
  if (
    !shell ||
    typeof shell.mount !== 'function' ||
    typeof shell.navigate !== 'function' ||
    typeof shell.setLocale !== 'function' ||
    typeof shell.setTheme !== 'function' ||
    typeof shell.onHostIntent !== 'function' ||
    typeof shell.ackHostIntent !== 'function' ||
    typeof shell.dispose !== 'function'
  ) {
    const error = new Error('Paperclip lifecycle shell is unavailable')
    error.code = 'PAPERCLIP_SHELL_UNAVAILABLE'
    throw error
  }
}

function freezeHostIntent(intent) {
  const entityIds = {}
  for (const key of ENTITY_ID_KEYS) {
    const identifier = intent.entityIds?.[key]
    if (typeof identifier === 'string' && identifier.length > 0 && identifier.length <= 128) {
      entityIds[key] = identifier
    }
  }
  const typedIntent = {
    entityIds: Object.freeze(entityIds),
    eventId: intent.eventId,
    generation: intent.generation,
    instanceId: intent.instanceId,
    intent: intent.intent,
    revision: intent.revision
  }
  if (
    intent.intent === 'terminal.pending' ||
    intent.intent === 'file.readonly' ||
    intent.intent === 'review.open'
  ) {
    typedIntent.launchGrantId = intent.launchGrantId
  }
  if (intent.intent === 'terminal.pending') {
    typedIntent.activationControlId = intent.activationControlId
  }
  return Object.freeze(typedIntent)
}

function receiveHostIntent(intent) {
  if (
    disposeStarted.value ||
    !mounted.value ||
    !intent ||
    typeof intent !== 'object' ||
    !HOST_INTENTS.has(intent.intent) ||
    intent.instanceId !== instanceId ||
    intent.generation !== activeGeneration.value ||
    !Number.isSafeInteger(intent.revision) ||
    intent.revision <= hostIntentRevision.value ||
    typeof intent.eventId !== 'string' ||
    intent.eventId.length === 0 ||
    intent.eventId.length > 128 ||
    handledHostEventIds.has(intent.eventId)
  ) {
    return
  }
  hostIntentRevision.value = intent.revision
  handledHostEventIds.add(intent.eventId)
  if (handledHostEventIds.size > 256) {
    handledHostEventIds.delete(handledHostEventIds.values().next().value)
  }
  const typedIntent = freezeHostIntent(intent)
  emit('host-intent', typedIntent)
  const acknowledgement = window.githavePaperclipShell.ackHostIntent({
    eventId: typedIntent.eventId,
    generation: typedIntent.generation,
    instanceId: typedIntent.instanceId,
    resultCode: 'handled'
  })
  void acknowledgement.catch(recordDiagnostic)
}

function recordDiagnostic(error) {
  state.value = 'error'
  diagnosticCode.value =
    typeof error?.code === 'string' ? error.code : 'PAPERCLIP_WORKSPACE_UNAVAILABLE'
  diagnosticMessage.value = t('agent.paperclipHost.errorDescription')
}

function enqueueLifecycle(operation) {
  const pending = enqueuePaperclipLifecycle(stableKey, operation)
  void pending.catch(recordDiagnostic)
  return pending
}

async function releaseMountedInstance() {
  if (!mounted.value) return
  const revision = nextRevision()
  assertLifecycleShell()
  await window.githavePaperclipShell.dispose({ instanceId, revision: revision })
  mounted.value = false
  activeGeneration.value = 0
}

async function mountWorkspace() {
  if (mountStarted.value) return
  mountStarted.value = true
  state.value = 'mounting'
  diagnosticCode.value = ''
  diagnosticMessage.value = ''
  startLoadingProgress()
  recordWorkspaceObservation('vue-mounted')
  return enqueueLifecycle(async () => {
    try {
      if (!rootElement.value || !portalElement.value) {
        throw Object.assign(new Error('Paperclip mount containers are unavailable'), {
          code: 'PAPERCLIP_CONTAINER_UNAVAILABLE'
        })
      }
      assertLifecycleShell()
      recordWorkspaceObservation('containers-ready')
      const revision = nextRevision()
      mountPendingTimer = setTimeout(() => {
        mountPendingTimer = null
        recordWorkspaceObservation('mount-pending:5000ms')
      }, MOUNT_PENDING_DIAGNOSTIC_MS)
      const result = await window.githavePaperclipShell.mount({
        initialLocation: closedLocation(props.location, revision),
        instanceId,
        portalId,
        revision: revision,
        rootId,
        theme: closedTheme(props.theme)
      })
      clearMountPendingDiagnostic()
      if (!result || result.mounted !== true || result.instanceId !== instanceId) {
        throw Object.assign(new Error('Paperclip mount was rejected'), {
          code: 'PAPERCLIP_MOUNT_REJECTED'
        })
      }
      activeGeneration.value = result.generation
      mounted.value = true
      const localeRevision = nextRevision()
      await window.githavePaperclipShell.setLocale({
        instanceId,
        locale: closedPaperclipLocale(locale.value),
        revision: localeRevision
      })
      await waitForEmbeddedWorkspaceContent()
      if (disposeStarted.value) {
        await releaseMountedInstance()
        state.value = 'disposed'
        return
      }
      hostIntentDispose = window.githavePaperclipShell.onHostIntent(receiveHostIntent)
      state.value = 'ready'
      if (pendingGovernance && workspaceMode.value === 'simple') {
        const destination = pendingGovernance
        pendingGovernance = null
        openGovernance(destination)
      }
      stopLoadingProgress()
      scheduleWorkspaceDiagnostics('mount-accepted')
    } catch (error) {
      clearMountPendingDiagnostic()
      stopLoadingProgress()
      if (mounted.value) {
        try {
          await releaseMountedInstance()
        } catch (releaseError) {
          console.warn(
            '[PaperclipWorkspaceDiagnostics] failed to release rejected mount',
            releaseError
          )
        }
      }
      if (disposeStarted.value) {
        state.value = 'disposed'
      } else {
        recordDiagnostic(error)
        recordWorkspaceObservation('mount-error')
      }
    }
  })
}

async function retryWorkspace() {
  if (disposeStarted.value || state.value !== 'error') return
  diagnosticCode.value = ''
  diagnosticMessage.value = ''
  try {
    await enqueueLifecycle(async () => {
      if (mounted.value) await releaseMountedInstance()
    })
    mountStarted.value = false
    await mountWorkspace()
  } catch (error) {
    recordDiagnostic(error)
  }
}

function navigateWorkspace(location) {
  if (!mounted.value || disposeStarted.value) return
  const revision = nextRevision()
  const destination = nativeDestination
  const navigate = async () => {
    assertLifecycleShell()
    await window.githavePaperclipShell.navigate({
      instanceId,
      location: closedLocation(location, revision),
      revision: revision
    })
  }
  if (destination && requiresProfessionalView(location.view)) {
    return enqueuePaperclipLifecycle(stableKey, () => {
      if (destination === nativeDestination && showProfessionalControls.value) return navigate()
    })
  }
  void enqueueLifecycle(navigate)
}

watch(
  () => route.query.mode,
  (mode) => {
    const nextMode = closedWorkspaceMode(mode)
    if (nextMode === 'professional' && state.value !== 'ready') return
    if (nextMode !== workspaceMode.value) {
      selectWorkspaceMode(nextMode)
    }
  }
)

watch(
  () => locale.value,
  (nextLocale) => {
    if (!mounted.value || disposeStarted.value) return
    const revision = nextRevision()
    void enqueueLifecycle(async () => {
      assertLifecycleShell()
      await window.githavePaperclipShell.setLocale({
        instanceId,
        locale: closedPaperclipLocale(nextLocale),
        revision
      })
    })
  }
)

watch(
  () => props.location,
  (location) => {
    navigateWorkspace(location)
  },
  { deep: true }
)

watch(
  () => props.theme,
  (theme) => {
    if (!mounted.value || disposeStarted.value) return
    const revision = nextRevision()
    void enqueueLifecycle(async () => {
      assertLifecycleShell()
      await window.githavePaperclipShell.setTheme({
        instanceId,
        revision: revision,
        theme: closedTheme(theme)
      })
    })
  }
)

watch(showProfessionalControls, (active) => {
  if (active) void nextTick(scheduleProfessionalViewPresentation)
  else void presentProfessionalView()
})

async function disposeWorkspace() {
  if (disposeStarted.value) return
  disposeStarted.value = true
  nativeDestination = null
  clearMountPendingDiagnostic()
  cancelEmbeddedWorkspaceContentWait()
  clearWorkspaceDiagnostics()
  stopLoadingProgress()
  if (typeof hostIntentDispose === 'function') {
    hostIntentDispose()
    hostIntentDispose = null
  }
  handledHostEventIds.clear()
  try {
    await enqueueLifecycle(async () => {
      if (mounted.value) await releaseMountedInstance()
    })
  } catch (error) {
    recordDiagnostic(error)
  } finally {
    activeGeneration.value = 0
    mounted.value = false
    state.value = 'disposed'
  }
}

onMounted(mountWorkspace)
onMounted(installProfessionalViewObserver)
onBeforeUnmount(disposeWorkspace)
onBeforeUnmount(disposeProfessionalViewObserver)
</script>

<style scoped>
.paperclip-workspace-host {
  position: relative;
  container: workspace / inline-size;
  width: 100%;
  height: 100%;
  min-height: 0;
  color: rgb(var(--v-theme-on-surface));
  background: rgb(var(--v-theme-surface));
  overflow: hidden;
}

.paperclip-workspace-host__root {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.paperclip-workspace-host__mode-switch {
  position: absolute;
  bottom: max(12px, env(safe-area-inset-bottom));
  right: 16px;
  z-index: var(--gh-z-toolbar, 250);
  display: inline-flex;
  padding: 2px;
  background: color-mix(in oklch, var(--gh-bg-1) 94%, transparent);
  border: 1px solid var(--gh-border-subtle);
  border-radius: 11px;
  box-shadow: var(--gh-shadow-sm);
  backdrop-filter: blur(12px);
}

.paperclip-workspace-host__mode-switch :deep(.arco-radio-group-button) {
  display: flex;
  height: auto;
  padding: 0;
  background: transparent;
  border: 0;
}

.paperclip-workspace-host__mode-switch :deep(.arco-radio-button) {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding-inline: 12px;
  color: var(--gh-text-2);
  font-size: 13px;
  border-radius: 8px;
  white-space: nowrap;
}

.paperclip-workspace-host__mode-switch :deep(.arco-radio-button-content) {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-inline: 0;
}

.paperclip-workspace-host__mode-switch :deep(.arco-radio-button.arco-radio-disabled) {
  color: var(--gh-text-3);
  opacity: 0.72;
}

.paperclip-workspace-host__mode-switch :deep(.arco-radio-button.arco-radio-checked) {
  box-shadow: var(--gh-shadow-sm);
  color: #fff;
  background: #2451c6;
}

.paperclip-workspace-host__mode-switch :deep(.arco-radio-button:has(:focus-visible)),
.governance-strip button:focus-visible,
.professional-feedback button:focus-visible {
  outline: 2px solid var(--gh-brand, #2451c6);
  outline-offset: 2px;
}

.governance-strip {
  position: absolute;
  inset: auto 0 0;
  display: flex;
  align-items: center;
  gap: 3px;
  height: 56px;
  padding-inline: 16px;
  background: var(--gh-bg-0);
  border-top: 1px solid var(--gh-border);
}

.governance-strip__identity,
.governance-strip button,
.professional-feedback > div {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.governance-strip__identity {
  margin-right: 9px;
  padding-right: 15px;
  border-right: 1px solid var(--gh-border);
  color: var(--gh-text-1);
  font-size: 15px;
  letter-spacing: -0.03em;
}

.governance-strip__identity .scout {
  width: 32px;
}

.governance-strip button,
.professional-feedback button {
  min-height: 34px;
  padding-inline: 10px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--gh-text-2);
  font-size: 13px;
  font-weight: 500;
}

.governance-strip button:hover,
.professional-feedback button:hover {
  background: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.professional-feedback {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 12px;
  height: 100%;
  padding: 24px;
  background:
    radial-gradient(ellipse at 50% 40%, var(--gh-brand-subtle), transparent 55%), var(--gh-bg-0);
  color: var(--gh-text-2);
  text-align: center;
  font-size: 14px;
  overflow: auto;
}

.professional-feedback .scout,
.paperclip-workspace-host__progress .scout {
  width: 82px;
  margin-inline: auto;
}

.professional-feedback strong {
  color: var(--gh-text-1);
  font-size: 20px;
}

.professional-feedback > div {
  margin-top: 10px;
}

.professional-feedback .retry {
  padding-inline: 16px;
  background: #2451c6;
  color: #fff;
}

.professional-feedback .retry:hover {
  background: #173da6;
  color: #fff;
}

@container workspace (max-width: 968px) {
  .governance-strip button span {
    display: none;
  }
}

@container workspace (max-width: 740px) {
  .governance-strip__identity {
    display: none;
  }
  .paperclip-workspace-host__mode-switch :deep(.arco-radio-button) {
    padding-inline: 8px;
  }
}

@container workspace (max-width: 600px) {
  .paperclip-workspace-host__mode-switch :deep(.v-icon) {
    display: none;
  }
  .governance-strip {
    padding-inline: 6px;
  }
  .governance-strip button {
    padding-inline: 7px;
  }
}

@container workspace (max-width: 450px) {
  .governance-strip {
    display: none;
  }
  .paperclip-workspace-host__mode-switch {
    right: 6px;
    max-width: calc(100% - 12px);
    overflow-x: auto;
  }
}

.paperclip-workspace-host__surface {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: rgb(var(--v-theme-surface));
  border: 0;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

.paperclip-workspace-host__surface[data-active='true'] {
  z-index: 1;
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.paperclip-workspace-host__surface--simple {
  height: auto;
  bottom: 56px;
  overflow: hidden;
}

.paperclip-workspace-host__surface--professional {
  inset: 0 0 56px;
  width: auto;
  height: auto;
  color-scheme: light dark;
  background: transparent;
}

.paperclip-workspace-host__surface--canvas {
  overflow: hidden;
  background: var(--gh-bg-0, rgb(var(--v-theme-surface)));
}

.paperclip-workspace-host__surface--simple :deep(.githave-paperclip-native-mode-switch) {
  display: none !important;
}

.paperclip-workspace-host__portal {
  position: absolute;
  inset: 0;
  z-index: var(--gh-z-modal, 350);
  /* Paperclip applies its theme root class to this portal after mount. Keep the
     full-screen portal visually inert so it cannot cover the embedded canvas. */
  background: transparent !important;
  background-color: transparent !important;
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .paperclip-workspace-host__surface {
    transition: opacity var(--gh-duration-normal, 200ms)
      var(--gh-ease-snappy, cubic-bezier(0.22, 1, 0.36, 1));
  }
}

.paperclip-workspace-host__portal:has(*) {
  pointer-events: auto;
}

.paperclip-workspace-host__portal[inert] {
  visibility: hidden;
  pointer-events: none;
}

.paperclip-workspace-host__progress {
  position: absolute;
  inset: 0;
  z-index: var(--gh-z-toast, 450);
  display: grid;
  place-content: center;
  gap: 20px;
  width: min(560px, calc(100% - 48px));
  margin-inline: auto;
  color: rgb(var(--v-theme-on-surface));
  text-align: center;
  background: rgb(var(--v-theme-surface));
}

.paperclip-workspace-host__progress :deep(.arco-spin-tip) {
  margin-top: 10px;
  color: rgb(var(--v-theme-on-surface));
  font-size: 16px;
  font-weight: 600;
}

.paperclip-workspace-host__eyebrow {
  color: rgba(var(--v-theme-on-surface), 0.62);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.paperclip-workspace-host__diagnostic {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: var(--gh-z-toast, 450);
  width: min(640px, calc(100% - 48px));
  transform: translate(-50%, -50%);
  box-shadow: var(--gh-shadow-lg);
}

.paperclip-workspace-host__diagnostic-copy {
  display: grid;
  gap: 6px;
}

.paperclip-workspace-host__diagnostic-copy code {
  color: rgba(var(--v-theme-on-surface), 0.62);
  font-size: 12px;
}
</style>
