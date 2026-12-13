<template>
  <main class="rt-page">
    <div class="rt-shell">
      <header class="rt-hero">
        <div class="rt-hero__copy">
          <div class="rt-eyebrow">
            <i class="mdi mdi-shield-check-outline" aria-hidden="true"></i>
            {{ t('agent.runtime.eyebrow') }}
          </div>
          <h1>{{ t('agent.runtime.title') }}</h1>
          <p>{{ t('agent.runtime.subtitle') }}</p>
        </div>
        <button
          class="rt-button rt-button--secondary"
          type="button"
          :disabled="loading || ccSwitchMutating"
          @click="refresh"
        >
          <i class="mdi mdi-refresh" aria-hidden="true"></i>
          {{ t('agent.runtime.refresh') }}
        </button>
      </header>

      <section class="rt-journey" :aria-label="t('agent.runtime.journey.title')">
        <div class="rt-journey__intro">
          <span>{{ t('agent.runtime.journey.kicker') }}</span>
          <strong>{{ t('agent.runtime.journey.title') }}</strong>
        </div>
        <div v-for="(step, index) in journeySteps" :key="step.title" class="rt-journey__step">
          <span class="rt-journey__number">{{ index + 1 }}</span>
          <div>
            <strong>{{ step.title }}</strong>
            <small>{{ step.description }}</small>
          </div>
        </div>
      </section>

      <div v-if="errorCode" class="rt-callout rt-callout--error" role="alert">
        <i class="mdi mdi-alert-circle-outline" aria-hidden="true"></i>
        <div>
          <strong>{{ t('agent.runtime.errors.title') }}</strong>
          <span>{{ t('agent.runtime.errors.description', { code: errorCode }) }}</span>
        </div>
      </div>
      <div v-else-if="progress" class="rt-callout" role="status">
        <i class="mdi mdi-progress-wrench" aria-hidden="true"></i>
        <span>{{
          t(`agent.runtime.progress.${progress.phase}`, { tool: toolName(progress.toolId) })
        }}</span>
      </div>

      <section class="rt-summary" aria-live="polite">
        <article>
          <span>{{ t('agent.runtime.summary.ready') }}</span>
          <strong>{{ summary.ready }}/{{ summary.total }}</strong>
        </article>
        <article>
          <span>{{ t('agent.runtime.summary.builtin') }}</span>
          <strong>{{ summary.builtin }}</strong>
        </article>
        <article>
          <span>{{ t('agent.runtime.summary.managed') }}</span>
          <strong>{{ summary.managed }}</strong>
        </article>
        <article>
          <span>{{ t('agent.runtime.summary.attention') }}</span>
          <strong>{{ summary.attention }}</strong>
        </article>
      </section>

      <AgentProviderCoverage :tools="cliTools" />

      <section class="rt-section">
        <div class="rt-section__heading">
          <div>
            <span>{{ t('agent.runtime.sections.builtinKicker') }}</span>
            <h2>{{ t('agent.runtime.sections.builtin') }}</h2>
          </div>
          <p>{{ t('agent.runtime.sections.builtinDescription') }}</p>
        </div>
        <div class="rt-grid rt-grid--featured">
          <RuntimeCard
            v-for="item in builtinTools"
            :key="item.toolId"
            :tool="item"
            :busy="busyToolId === item.toolId"
            :name="toolName(item.toolId)"
            :description="toolDescription(item.toolId)"
            :status-label="statusLabel(item)"
            :dimension-label="dimensionLabel"
            :action-label="actionLabel"
            @action="runAction(item, $event)"
          />
        </div>
      </section>

      <section class="rt-section">
        <div class="rt-section__heading">
          <div>
            <span>{{ t('agent.runtime.sections.cliKicker') }}</span>
            <h2>{{ t('agent.runtime.sections.cli') }}</h2>
          </div>
          <p>{{ t('agent.runtime.sections.cliDescription') }}</p>
        </div>
        <div class="rt-grid">
          <RuntimeCard
            v-for="item in cliTools"
            :key="item.toolId"
            :tool="item"
            :busy="busyToolId === item.toolId"
            :name="toolName(item.toolId)"
            :description="toolDescription(item.toolId)"
            :status-label="statusLabel(item)"
            :dimension-label="dimensionLabel"
            :action-label="actionLabel"
            @action="runAction(item, $event)"
          />
        </div>
      </section>

      <section v-if="ccSwitchTool" class="rt-section rt-config">
        <div class="rt-section__heading">
          <div>
            <span>{{ t('agent.runtime.ccSwitch.kicker') }}</span>
            <h2>{{ t('agent.runtime.ccSwitch.title') }}</h2>
          </div>
          <p>{{ t('agent.runtime.ccSwitch.description') }}</p>
        </div>

        <div v-if="!ccSwitchTool.ready" class="rt-callout" role="status">
          {{ t('agent.runtime.coverage.configUnavailable') }}
        </div>
        <div v-else class="rt-config__surface">
          <div class="rt-config__toolbar">
            <div class="rt-tabs" role="tablist" :aria-label="t('agent.runtime.ccSwitch.title')">
              <button
                v-for="tab in ccSwitchTabs"
                :key="tab"
                class="rt-tab"
                :class="{ 'rt-tab--active': ccSwitchTab === tab }"
                type="button"
                role="tab"
                :aria-selected="ccSwitchTab === tab"
                :disabled="ccSwitchMutating"
                @click="selectResource(tab)"
              >
                {{ t(`agent.runtime.ccSwitch.tabs.${tab}`) }}
              </button>
            </div>
            <label
              v-if="ccSwitchTab === 'providers' || ccSwitchTab === 'mcp'"
              class="rt-app-select"
            >
              <span>{{ t('agent.runtime.ccSwitch.app') }}</span>
              <select v-model="ccSwitchApp" :disabled="ccSwitchMutating" @change="loadCcSwitch">
                <option v-for="app in ccSwitchApps" :key="app" :value="app">
                  {{ t(`agent.runtime.ccSwitch.apps.${app}`) }}
                </option>
              </select>
            </label>
          </div>

          <div v-if="ccSwitchLoading" class="rt-config__empty" role="status">
            <i class="mdi mdi-loading mdi-spin" aria-hidden="true"></i>
            {{ t('agent.runtime.ccSwitch.loading') }}
          </div>
          <div v-else-if="ccSwitchError" class="rt-callout rt-callout--error" role="alert">
            <i class="mdi mdi-alert-circle-outline" aria-hidden="true"></i>
            <span>{{ t('agent.runtime.ccSwitch.unavailable', { code: ccSwitchError }) }}</span>
            <button type="button" class="rt-button rt-button--secondary" @click="loadCcSwitch">
              {{ t('agent.runtime.refresh') }}
            </button>
          </div>
          <div v-else-if="ccSwitchTab === 'providers'" class="rt-config__list">
            <p class="rt-provider-hint">
              {{ t('agent.runtime.coverage.providerHint', { app: toolName(ccSwitchApp) }) }}
            </p>
            <article
              v-for="provider in ccSwitchData.providers"
              :key="provider.id"
              class="rt-config__row"
            >
              <div>
                <strong>{{ provider.name || provider.id }}</strong
                ><small>{{ provider.category || provider.id }}</small>
              </div>
              <div class="rt-config__actions">
                <button
                  class="rt-button rt-button--secondary"
                  type="button"
                  @click="runCcSwitchAction('provider.switch', provider.id)"
                >
                  {{ t('agent.runtime.ccSwitch.actions.activate') }}
                </button>
                <button
                  class="rt-button rt-button--danger"
                  type="button"
                  @click="runCcSwitchAction('provider.delete', provider.id)"
                >
                  {{ t('agent.runtime.ccSwitch.actions.delete') }}
                </button>
              </div>
            </article>
            <div v-if="ccSwitchData.providers.length === 0" class="rt-config__empty">
              {{ t('agent.runtime.ccSwitch.empty.providers') }}
            </div>
          </div>
          <div v-else-if="ccSwitchTab === 'mcp'" class="rt-config__list">
            <article v-for="server in ccSwitchData.mcp" :key="server.id" class="rt-config__row">
              <div>
                <strong>{{ server.name || server.id }}</strong
                ><small>{{ server.id }}</small>
              </div>
              <div class="rt-config__actions">
                <button
                  class="rt-button rt-button--secondary"
                  type="button"
                  @click="runCcSwitchAction('mcp.toggle', server.id, !mcpEnabled(server))"
                >
                  {{
                    t(`agent.runtime.ccSwitch.actions.${mcpEnabled(server) ? 'disable' : 'enable'}`)
                  }}
                </button>
                <button
                  class="rt-button rt-button--danger"
                  type="button"
                  @click="runCcSwitchAction('mcp.delete', server.id)"
                >
                  {{ t('agent.runtime.ccSwitch.actions.delete') }}
                </button>
              </div>
            </article>
            <div v-if="ccSwitchData.mcp.length === 0" class="rt-config__empty">
              {{ t('agent.runtime.ccSwitch.empty.mcp') }}
            </div>
          </div>
          <div v-else-if="ccSwitchTab === 'skills'" class="rt-config__list">
            <article v-for="skill in ccSwitchData.skills" :key="skill.id" class="rt-config__row">
              <div>
                <strong>{{ skill.name || skill.id }}</strong
                ><small>{{ skill.description || skill.version || skill.id }}</small>
              </div>
              <button
                class="rt-button rt-button--danger"
                type="button"
                @click="runCcSwitchAction('skill.uninstall', skill.id)"
              >
                {{ t('agent.runtime.ccSwitch.actions.uninstall') }}
              </button>
            </article>
            <div v-if="ccSwitchData.skills.length === 0" class="rt-config__empty">
              {{ t('agent.runtime.ccSwitch.empty.skills') }}
            </div>
          </div>
          <div v-else class="rt-config__list">
            <div class="rt-config__snapshot-create">
              <p>{{ t('agent.runtime.ccSwitch.snapshotHint') }}</p>
              <button
                class="rt-button rt-button--primary"
                type="button"
                @click="runCcSwitchAction('snapshot.create', null)"
              >
                <i class="mdi mdi-content-save-outline" aria-hidden="true"></i
                >{{ t('agent.runtime.ccSwitch.actions.createSnapshot') }}
              </button>
            </div>
            <article
              v-for="snapshot in ccSwitchData.snapshots"
              :key="snapshot"
              class="rt-config__row"
            >
              <div>
                <strong>{{ snapshot }}</strong>
              </div>
              <button
                class="rt-button rt-button--secondary"
                type="button"
                @click="runCcSwitchAction('snapshot.restore', snapshot)"
              >
                {{ t('agent.runtime.ccSwitch.actions.restore') }}
              </button>
            </article>
            <div v-if="ccSwitchData.snapshots.length === 0" class="rt-config__empty">
              {{ t('agent.runtime.ccSwitch.empty.snapshots') }}
            </div>
          </div>
        </div>
      </section>

      <section class="rt-next">
        <div>
          <span>{{ t('agent.runtime.next.kicker') }}</span>
          <h2>{{ t('agent.runtime.next.title') }}</h2>
          <p>{{ t('agent.runtime.next.description') }}</p>
        </div>
        <div class="rt-next__actions">
          <button
            class="rt-button rt-button--secondary"
            type="button"
            @click="router.push('/repo')"
          >
            <i class="mdi mdi-source-repository" aria-hidden="true"></i>
            {{ t('agent.runtime.next.repositories') }}
          </button>
          <button
            class="rt-button rt-button--primary"
            type="button"
            @click="router.push({ path: '/paperclip', query: { mode: 'canvas', step: 'plan' } })"
          >
            {{ t('agent.runtime.next.workspace') }}
            <i class="mdi mdi-arrow-right" aria-hidden="true"></i>
          </button>
        </div>
      </section>
    </div>
  </main>
</template>

<script setup>
import { computed, defineComponent, h, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AgentProviderCoverage from './AgentProviderCoverage.vue'
import { createProviderReader } from '../utils/agentProviderCoverage.js'

const { t } = useI18n()
const router = useRouter()
const tools = ref([])
const loading = ref(false)
const busyToolId = ref(null)
const errorCode = ref(null)
const progress = ref(null)
const ccSwitchTab = ref('providers')
const ccSwitchApp = ref('codex')
const ccSwitchLoading = ref(false)
const ccSwitchError = ref(null)
const ccSwitchData = ref({})
const ccSwitchMutating = ref(false)
const readConfiguration = createProviderReader((request) =>
  window.githaveAgentToolchains.readCcSwitch(request)
)
const ccSwitchTabs = Object.freeze(['providers', 'mcp', 'skills', 'snapshots'])
const ccSwitchApps = Object.freeze(['codex', 'claude', 'opencode', 'pi', 'hermes'])
let disposeProgress = null

const RuntimeCard = defineComponent({
  name: 'RuntimeCard',
  props: {
    tool: { type: Object, required: true },
    busy: { type: Boolean, default: false },
    name: { type: String, required: true },
    description: { type: String, required: true },
    statusLabel: { type: String, required: true },
    dimensionLabel: { type: Function, required: true },
    actionLabel: { type: Function, required: true }
  },
  emits: ['action'],
  setup(props, { emit }) {
    const icon = computed(
      () =>
        ({
          paperclip: 'mdi-vector-link',
          'cc-switch': 'mdi-tune-variant',
          codex: 'mdi-code-braces-box',
          claude: 'mdi-creation-outline',
          opencode: 'mdi-code-json',
          pi: 'mdi-chart-arc',
          hermes: 'mdi-feather',
          'deepseek-harness': 'mdi-vector-polyline'
        })[props.tool.toolId] || 'mdi-console'
    )
    const dimensions = computed(() => [
      ['runtimeStatus', props.tool.dimensions.runtimeStatus],
      ['adapterStatus', props.tool.dimensions.adapterStatus],
      ['authStatus', props.tool.dimensions.authStatus],
      ['healthStatus', props.tool.dimensions.healthStatus],
      ['updateStatus', props.tool.dimensions.updateStatus]
    ])
    return () =>
      h('article', { class: ['rt-card', { 'rt-card--ready': props.tool.ready }] }, [
        h('div', { class: 'rt-card__top' }, [
          h('span', { class: 'rt-card__icon' }, [
            h('i', { class: ['mdi', icon.value], 'aria-hidden': 'true' })
          ]),
          h('span', { class: ['rt-status', props.tool.ready ? 'rt-status--ready' : ''] }, [
            h('span', { class: 'rt-status__dot' }),
            props.statusLabel
          ])
        ]),
        h('div', { class: 'rt-card__copy' }, [h('h3', props.name), h('p', props.description)]),
        h('dl', { class: 'rt-card__meta' }, [
          h('div', [
            h('dt', t('agent.runtime.metadata.version')),
            h('dd', props.tool.metadata.version || '—')
          ]),
          h('div', [
            h('dt', t('agent.runtime.metadata.license')),
            h('dd', props.tool.metadata.license || '—')
          ])
        ]),
        h(
          'div',
          { class: 'rt-dimensions' },
          dimensions.value.map(([key, value]) =>
            h(
              'span',
              { class: `rt-dimension rt-dimension--${value}` },
              props.dimensionLabel(key, value)
            )
          )
        ),
        props.tool.reasonCode
          ? h(
              'p',
              { class: 'rt-card__reason' },
              t(`agent.runtime.reasons.${props.tool.reasonCode}`)
            )
          : null,
        h(
          'div',
          { class: 'rt-card__actions' },
          props.tool.allowedActions.length > 0
            ? props.tool.allowedActions.map((action) =>
                h(
                  'button',
                  {
                    class: [
                      'rt-button',
                      action === 'verify' ? 'rt-button--secondary' : 'rt-button--primary'
                    ],
                    disabled: props.busy,
                    type: 'button',
                    onClick: () => emit('action', action)
                  },
                  [
                    props.busy ? h('i', { class: 'mdi mdi-loading mdi-spin' }) : null,
                    props.actionLabel(action)
                  ]
                )
              )
            : [
                h('span', { class: 'rt-card__locked' }, [
                  h('i', { class: 'mdi mdi-lock-clock', 'aria-hidden': 'true' }),
                  t('agent.runtime.actions.none')
                ])
              ]
        )
      ])
  }
})

const builtinTools = computed(() => tools.value.filter((tool) => tool.delivery === 'bundled'))
const cliTools = computed(() => tools.value.filter((tool) => tool.delivery === 'managed_private'))
const ccSwitchTool = computed(() => tools.value.find((tool) => tool.toolId === 'cc-switch') ?? null)
const summary = computed(() => ({
  total: cliTools.value.filter((tool) => tool.governedAdapter).length,
  ready: cliTools.value.filter((tool) => tool.governedAdapter && tool.ready).length,
  builtin: builtinTools.value.filter((tool) => tool.ready).length,
  managed: cliTools.value.filter((tool) => tool.dimensions.runtimeStatus === 'installed').length,
  attention: tools.value.filter(
    (tool) =>
      ['failed', 'repair_required'].includes(tool.dimensions.healthStatus) ||
      tool.dimensions.runtimeStatus === 'repair_required'
  ).length
}))
const journeySteps = computed(() =>
  [1, 2, 3].map((number) => ({
    title: t(`agent.runtime.journey.step${number}Title`),
    description: t(`agent.runtime.journey.step${number}Description`)
  }))
)

function toolName(toolId) {
  return t(`agent.runtime.tools.${toolId}.name`)
}
function toolDescription(toolId) {
  return t(`agent.runtime.tools.${toolId}.description`)
}
function statusLabel(tool) {
  return t(`agent.runtime.status.${tool.ready ? 'ready' : tool.dimensions.runtimeStatus}`)
}
function dimensionLabel(key, value) {
  return t(`agent.runtime.dimensions.${key}.${value}`)
}
function actionLabel(action) {
  return t(`agent.runtime.actions.${action}`)
}

async function refresh() {
  if (loading.value) return
  if (!window.githaveAgentToolchains) {
    errorCode.value = 'AGENT_TOOLCHAIN_SURFACE_UNAVAILABLE'
    return
  }
  loading.value = true
  errorCode.value = null
  try {
    const result = await window.githaveAgentToolchains.list()
    tools.value = result.tools
    await loadCcSwitch()
  } catch (error) {
    tools.value = []
    errorCode.value = error?.code || 'AGENT_TOOLCHAIN_LIST_FAILED'
  } finally {
    loading.value = false
  }
}

function mcpEnabled(server) {
  if (Array.isArray(server?.apps)) return server.apps.includes(ccSwitchApp.value)
  return server?.apps?.[ccSwitchApp.value] === true
}

function selectResource(tab) {
  if (ccSwitchMutating.value || !ccSwitchTabs.includes(tab)) return
  ccSwitchTab.value = tab
  void loadCcSwitch()
}

async function loadCcSwitch() {
  ccSwitchLoading.value = true
  ccSwitchError.value = null
  ccSwitchData.value = {}
  const state = await readConfiguration({
    resource: ccSwitchTab.value,
    app: ccSwitchApp.value,
    available: ccSwitchTool.value?.ready === true
  })
  if (!state) return
  ccSwitchData.value = state
  ccSwitchError.value = state.error
  ccSwitchLoading.value = false
}

async function runCcSwitchAction(action, id, enabled = null) {
  if (
    !window.githaveAgentToolchains?.mutateCcSwitch ||
    ccSwitchTool.value?.ready !== true ||
    ccSwitchLoading.value ||
    loading.value ||
    busyToolId.value ||
    ccSwitchMutating.value ||
    ccSwitchError.value ||
    ccSwitchData.value.app !== ccSwitchApp.value ||
    ccSwitchData.value.resource !== ccSwitchTab.value
  )
    return
  if (action === 'provider.switch') {
    const provider = ccSwitchData.value.providers?.find((item) => item.id === id)
    if (
      !provider ||
      !window.confirm(
        t('agent.runtime.coverage.switchProvider', {
          app: toolName(ccSwitchApp.value),
          provider: provider.name || provider.id
        })
      )
    )
      return
  }
  const destructive = [
    'provider.delete',
    'mcp.delete',
    'skill.uninstall',
    'snapshot.restore'
  ].includes(action)
  if (
    destructive &&
    !window.confirm(t(`agent.runtime.ccSwitch.confirm.${action.replace('.', '_')}`))
  )
    return
  const app = ['provider.switch', 'provider.delete', 'mcp.toggle'].includes(action)
    ? ccSwitchApp.value
    : null
  const confirmation =
    {
      'provider.delete': `DELETE_PROVIDER:${app}:${id}`,
      'mcp.delete': `DELETE_MCP:${id}`,
      'skill.uninstall': `UNINSTALL_SKILL:${id}`,
      'snapshot.restore': `RESTORE_SNAPSHOT:${id}`
    }[action] ?? null
  ccSwitchMutating.value = true
  ccSwitchLoading.value = true
  ccSwitchError.value = null
  try {
    await window.githaveAgentToolchains.mutateCcSwitch({ action, app, id, enabled, confirmation })
    if (action.startsWith('provider.') || action === 'snapshot.restore') await refresh()
    else await loadCcSwitch()
  } catch (error) {
    ccSwitchError.value = error?.code || 'CC_SWITCH_CORE_MUTATION_FAILED'
  } finally {
    ccSwitchLoading.value = false
    ccSwitchMutating.value = false
  }
}

async function runAction(tool, action) {
  if (busyToolId.value !== null || loading.value || ccSwitchMutating.value) return
  if (['purge', 'uninstall_preserve_data'].includes(action)) {
    const accepted = window.confirm(
      t(`agent.runtime.confirm.${action}`, { tool: toolName(tool.toolId) })
    )
    if (!accepted) return
  }
  busyToolId.value = tool.toolId
  errorCode.value = null
  try {
    await window.githaveAgentToolchains.mutate({
      toolId: tool.toolId,
      action,
      channelId: 'stable',
      confirmation: action === 'purge' ? `PURGE:${tool.toolId}` : null
    })
    await refresh()
  } catch (error) {
    errorCode.value = error?.code || 'AGENT_TOOLCHAIN_ACTION_FAILED'
  } finally {
    busyToolId.value = null
  }
}

onMounted(() => {
  if (window.githaveAgentToolchains?.onProgress) {
    disposeProgress = window.githaveAgentToolchains.onProgress((event) => {
      progress.value = event
      if (event.phase !== 'started')
        window.setTimeout(() => {
          progress.value = null
        }, 2500)
    })
  }
  void refresh()
})
onBeforeUnmount(() => disposeProgress?.())
</script>

<style scoped>
.rt-page {
  --rt-surface: rgb(var(--v-theme-surface));
  --rt-background: rgb(var(--v-theme-background));
  --rt-text: rgb(var(--v-theme-on-surface));
  --rt-muted: color-mix(in srgb, var(--rt-text) 62%, transparent);
  --rt-border: color-mix(in srgb, var(--rt-text) 12%, transparent);
  --rt-primary: #2451c6;
  --rt-primary-soft: color-mix(in srgb, var(--rt-primary) 10%, var(--rt-surface));
  height: calc(100vh - 60px);
  overflow: auto;
  color: var(--rt-text);
  background:
    radial-gradient(
      circle at 8% 0%,
      color-mix(in srgb, var(--rt-primary) 9%, transparent),
      transparent 34rem
    ),
    var(--rt-background);
}
.rt-shell {
  width: min(1480px, calc(100% - 56px));
  margin: 0 auto;
  padding: 40px 0 72px;
}
.rt-hero {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 32px;
  margin-bottom: 28px;
}
.rt-eyebrow,
.rt-section__heading span,
.rt-next span {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--rt-primary);
  font-size: 12px;
  font-weight: 760;
  letter-spacing: 0.09em;
  text-transform: uppercase;
}
.rt-hero h1 {
  margin: 10px 0 8px;
  font-size: clamp(30px, 4vw, 48px);
  line-height: 1.08;
  letter-spacing: -0.04em;
}
.rt-hero p,
.rt-section__heading p,
.rt-next p {
  max-width: 720px;
  margin: 0;
  color: var(--rt-muted);
  line-height: 1.7;
}
.rt-journey {
  display: grid;
  grid-template-columns: 1.1fr repeat(3, 1fr);
  gap: 10px;
  margin-bottom: 22px;
  padding: 10px;
  border: 1px solid var(--rt-border);
  border-radius: 20px;
  background: color-mix(in srgb, var(--rt-surface) 90%, transparent);
  box-shadow: 0 14px 40px rgb(0 0 0 / 5%);
}
.rt-journey__intro,
.rt-journey__step {
  min-height: 84px;
  padding: 16px;
  border-radius: 14px;
}
.rt-journey__intro {
  display: flex;
  flex-direction: column;
  justify-content: center;
  background: var(--rt-primary);
  color: white;
}
.rt-journey__intro span {
  font-size: 11px;
  opacity: 0.72;
}
.rt-journey__intro strong {
  margin-top: 6px;
  font-size: 17px;
}
.rt-journey__step {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--rt-background);
}
.rt-journey__number {
  display: grid;
  flex: 0 0 32px;
  height: 32px;
  place-items: center;
  border-radius: 10px;
  color: var(--rt-primary);
  background: var(--rt-primary-soft);
  font-weight: 800;
}
.rt-journey__step strong,
.rt-journey__step small {
  display: block;
}
.rt-journey__step small {
  margin-top: 4px;
  color: var(--rt-muted);
  line-height: 1.45;
}
.rt-callout {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 0 18px;
  padding: 14px 16px;
  border: 1px solid color-mix(in srgb, var(--rt-primary) 24%, transparent);
  border-radius: 14px;
  color: var(--rt-primary);
  background: var(--rt-primary-soft);
}
.rt-callout--error {
  color: rgb(var(--v-theme-error));
  background: color-mix(in srgb, rgb(var(--v-theme-error)) 8%, var(--rt-surface));
}
.rt-callout div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.rt-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 42px;
}
.rt-summary article {
  padding: 18px 20px;
  border: 1px solid var(--rt-border);
  border-radius: 16px;
  background: var(--rt-surface);
  box-shadow: 0 8px 24px rgb(0 0 0 / 4%);
}
.rt-summary span {
  color: var(--rt-muted);
  font-size: 13px;
}
.rt-summary strong {
  display: block;
  margin-top: 8px;
  font-size: 26px;
  letter-spacing: -0.03em;
}
.rt-section {
  margin-top: 38px;
}
.rt-section__heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 28px;
  margin-bottom: 16px;
}
.rt-section__heading h2,
.rt-next h2 {
  margin: 5px 0 0;
  font-size: 24px;
  letter-spacing: -0.025em;
}
.rt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 14px;
}
.rt-grid--featured {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
:deep(.rt-card) {
  display: flex;
  min-height: 360px;
  flex-direction: column;
  padding: 20px;
  overflow: hidden;
  border: 1px solid var(--rt-border);
  border-radius: 20px;
  background: var(--rt-surface);
  box-shadow: 0 12px 30px rgb(0 0 0 / 4%);
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease,
    border-color 0.2s ease;
}
:deep(.rt-card:hover) {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--rt-primary) 32%, var(--rt-border));
  box-shadow: 0 18px 46px rgb(0 0 0 / 8%);
}
:deep(.rt-card__top) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
:deep(.rt-card__icon) {
  display: grid;
  width: 46px;
  height: 46px;
  place-items: center;
  border-radius: 14px;
  color: var(--rt-primary);
  background: var(--rt-primary-soft);
  font-size: 22px;
}
:deep(.rt-status) {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 9px;
  border-radius: 999px;
  color: var(--rt-muted);
  background: var(--rt-background);
  font-size: 12px;
  font-weight: 680;
}
.rt-status__dot,
:deep(.rt-status__dot) {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
:deep(.rt-status--ready) {
  color: rgb(var(--v-theme-success));
}
:deep(.rt-card__copy h3) {
  margin: 20px 0 7px;
  font-size: 21px;
  letter-spacing: -0.02em;
}
:deep(.rt-card__copy p) {
  min-height: 48px;
  margin: 0;
  color: var(--rt-muted);
  line-height: 1.55;
}
:deep(.rt-card__meta) {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin: 18px 0 12px;
}
:deep(.rt-card__meta div) {
  padding: 10px 11px;
  border-radius: 11px;
  background: var(--rt-background);
}
:deep(.rt-card__meta dt) {
  color: var(--rt-muted);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
:deep(.rt-card__meta dd) {
  margin: 4px 0 0;
  overflow: hidden;
  font-size: 12px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:deep(.rt-dimensions) {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
:deep(.rt-dimension) {
  padding: 5px 8px;
  border: 1px solid var(--rt-border);
  border-radius: 8px;
  color: var(--rt-muted);
  font-size: 10px;
  background: var(--rt-background);
}
:deep(.rt-dimension--ready),
:deep(.rt-dimension--installed),
:deep(.rt-dimension--embedded),
:deep(.rt-dimension--authenticated),
:deep(.rt-dimension--current) {
  color: rgb(var(--v-theme-success));
  border-color: color-mix(in srgb, rgb(var(--v-theme-success)) 28%, transparent);
}
:deep(.rt-card__reason) {
  margin: 12px 0 0;
  color: var(--rt-muted);
  font-size: 12px;
  line-height: 1.5;
}
:deep(.rt-card__actions) {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  padding-top: 18px;
}
:deep(.rt-card__locked) {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--rt-muted);
  font-size: 12px;
}
.rt-button,
:deep(.rt-button) {
  display: inline-flex;
  min-height: 38px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: 11px;
  font: inherit;
  font-size: 13px;
  font-weight: 720;
  cursor: pointer;
  transition:
    transform 0.18s ease,
    background 0.18s ease,
    box-shadow 0.18s ease;
}
.rt-button:hover:not(:disabled),
:deep(.rt-button:hover:not(:disabled)) {
  transform: translateY(-1px);
}
.rt-button:disabled,
:deep(.rt-button:disabled) {
  cursor: wait;
  opacity: 0.56;
}
.rt-button--primary,
:deep(.rt-button--primary) {
  color: white;
  background: var(--rt-primary);
  box-shadow: 0 7px 18px color-mix(in srgb, var(--rt-primary) 22%, transparent);
}
.rt-button--secondary,
:deep(.rt-button--secondary) {
  color: var(--rt-text);
  border-color: var(--rt-border);
  background: var(--rt-surface);
}
.rt-button--danger {
  color: rgb(var(--v-theme-error));
  border-color: color-mix(in srgb, rgb(var(--v-theme-error)) 24%, transparent);
  background: color-mix(in srgb, rgb(var(--v-theme-error)) 6%, var(--rt-surface));
}
.rt-config__surface {
  overflow: hidden;
  border: 1px solid var(--rt-border);
  border-radius: 20px;
  background: var(--rt-surface);
  box-shadow: 0 12px 30px rgb(0 0 0 / 4%);
}
.rt-config__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 12px;
  border-bottom: 1px solid var(--rt-border);
  background: color-mix(in srgb, var(--rt-background) 74%, var(--rt-surface));
}
.rt-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.rt-tab {
  min-height: 36px;
  padding: 0 13px;
  border: 0;
  border-radius: 10px;
  color: var(--rt-muted);
  background: transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition:
    color 0.18s ease,
    background 0.18s ease,
    box-shadow 0.18s ease;
}
.rt-tab:hover {
  color: var(--rt-text);
  background: var(--rt-surface);
}
.rt-tab--active {
  color: var(--rt-primary);
  background: var(--rt-primary-soft);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--rt-primary) 18%, transparent);
}
.rt-app-select {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--rt-muted);
  font-size: 12px;
}
.rt-app-select select {
  min-width: 150px;
  min-height: 36px;
  padding: 0 34px 0 11px;
  border: 1px solid var(--rt-border);
  border-radius: 10px;
  color: var(--rt-text);
  background: var(--rt-surface);
  font: inherit;
  font-size: 13px;
}
.rt-provider-hint {
  margin: 0;
  padding: 14px 20px;
  color: var(--rt-muted);
  font-size: 13px;
}
.rt-config__list {
  padding: 8px 14px 14px;
}
.rt-config__row,
.rt-config__snapshot-create {
  display: flex;
  min-height: 68px;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 12px 4px;
  border-bottom: 1px solid var(--rt-border);
}
.rt-config__row:last-child {
  border-bottom: 0;
}
.rt-config__row strong,
.rt-config__row small {
  display: block;
}
.rt-config__row strong {
  font-size: 14px;
}
.rt-config__row small {
  max-width: 680px;
  margin-top: 4px;
  overflow: hidden;
  color: var(--rt-muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rt-config__actions {
  display: flex;
  flex: 0 0 auto;
  gap: 8px;
}
.rt-config__empty {
  display: flex;
  min-height: 116px;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 24px;
  color: var(--rt-muted);
  font-size: 13px;
}
.rt-config__snapshot-create {
  padding: 15px 4px;
}
.rt-config__snapshot-create p {
  margin: 0;
  color: var(--rt-muted);
  line-height: 1.55;
}
.rt-next {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 28px;
  margin-top: 46px;
  padding: 26px;
  border: 1px solid color-mix(in srgb, var(--rt-primary) 22%, transparent);
  border-radius: 22px;
  background: var(--rt-primary-soft);
}
.rt-next__actions {
  display: flex;
  flex: 0 0 auto;
  gap: 10px;
}
@media (max-width: 1000px) {
  .rt-journey {
    grid-template-columns: 1fr 1fr;
  }
  .rt-grid--featured {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 720px) {
  .rt-shell {
    width: min(100% - 28px, 1480px);
    padding-top: 24px;
  }
  .rt-hero,
  .rt-section__heading,
  .rt-next,
  .rt-config__toolbar,
  .rt-config__row,
  .rt-config__snapshot-create {
    align-items: stretch;
    flex-direction: column;
  }
  .rt-journey,
  .rt-summary {
    grid-template-columns: 1fr;
  }
  .rt-next__actions,
  .rt-config__actions {
    flex-direction: column;
  }
  .rt-app-select {
    justify-content: space-between;
  }
  .rt-config__row small {
    white-space: normal;
  }
}
@media (prefers-reduced-motion: reduce) {
  :deep(.rt-card),
  .rt-button,
  :deep(.rt-button) {
    transition: none;
  }
}
</style>
