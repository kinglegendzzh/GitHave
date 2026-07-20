<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useTheme } from '@/composables/useTheme'
import { bridge } from '@/bridge/wails'

// --- Theme ---
const { isDark, toggleTheme } = useTheme()

// --- Router ---
const router = useRouter()
const route = useRoute()

// --- Navigation items ---
const navItems = [
  { id: 'start', icon: 'rocket', label: '快速开始', to: '/start' },
  { id: 'repo', icon: 'git-branch', label: '仓库', to: '/repo' },
  { id: 'model', icon: 'cpu', label: '模型配置', to: '/model' },
  { id: 'agent', icon: 'bot', label: '智能体', to: '/agent' },
  { id: 'divider-1', type: 'divider' },
  { id: 'scan', icon: 'scan-search', label: '上下文索引', to: '/scan' },
  { id: 'search', icon: 'search', label: '深度搜索', to: '/search' },
  { id: 'module-graphs', icon: 'network', label: '脉络感知', to: '/module-graphs' },
  { id: 'commits', icon: 'git-commit-horizontal', label: '提交审查', to: '/commits/history' },
  { id: 'divider-2', type: 'divider' },
  { id: 'finder', icon: 'folder-open', label: '代码视窗', to: '/finder' },
  { id: 'diff', icon: 'file-diff', label: '代码审查', to: '/diff/viewer' },
  { id: 'report', icon: 'file-text', label: '文件枢纽', to: '/report' },
  { id: 'sender', icon: 'send', label: '推送机器人', to: '/sender' },
  { id: 'divider-3', type: 'divider' },
  { id: 'term', icon: 'terminal', label: '终端', to: '/term' },
]

// --- Service health ---
const appHealth = ref(false)
const fmHealth = ref(false)
let healthTimer = null

async function checkServiceHealth() {
  try {
    appHealth.value = await bridge.goService.checkHealth('app')
  } catch { appHealth.value = false }
  try {
    fmHealth.value = await bridge.goService.checkHealth('fm_http')
  } catch { fmHealth.value = false }
}

onMounted(() => {
  checkServiceHealth()
  healthTimer = setInterval(checkServiceHealth, 8000)
})
onBeforeUnmount(() => {
  if (healthTimer) clearInterval(healthTimer)
})

// --- Tab system ---
const openTabs = ref([])
const activeTabId = ref(null)
const dragTargetIdx = ref(null)

const activeTab = computed(() =>
  openTabs.value.find(t => t.id === activeTabId.value)
)

function navigateTo(item) {
  if (!item.to) return

  // Check if tab already open
  const existing = openTabs.value.find(t => t.routePath === item.to)
  if (existing) {
    activeTabId.value = existing.id
    if (route.path !== item.to) router.push(item.to)
    return
  }

  const tab = {
    id: `tab-${Date.now()}`,
    label: item.label,
    icon: item.icon,
    routePath: item.to,
    closable: item.to !== '/start',
  }
  openTabs.value.push(tab)
  activeTabId.value = tab.id
  router.push(item.to)
}

function closeTab(tabId) {
  const idx = openTabs.value.findIndex(t => t.id === tabId)
  if (idx === -1) return

  openTabs.value.splice(idx, 1)

  if (activeTabId.value === tabId) {
    // Switch to adjacent tab or home
    const next = openTabs.value[Math.min(idx, openTabs.value.length - 1)]
    if (next) {
      activeTabId.value = next.id
      router.push(next.routePath)
    } else {
      activeTabId.value = null
      router.push('/start')
    }
  }
}

function switchTab(tab) {
  activeTabId.value = tab.id
  if (route.path !== tab.routePath) {
    router.push(tab.routePath)
  }
}

// Keep tabs in sync with route
watch(() => route.path, (newPath) => {
  const matchingTab = openTabs.value.find(t => newPath.startsWith(t.routePath))
  if (matchingTab) {
    activeTabId.value = matchingTab.id
  }
})

// Initialize with /start tab
onMounted(() => {
  if (openTabs.value.length === 0) {
    const startItem = navItems.find(n => n.id === 'start')
    if (startItem) navigateTo(startItem)
  }
})

// --- Tab drag & drop ---
function onDragStart(e, idx) {
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', String(idx))
}
function onDrop(e, targetIdx) {
  const sourceIdx = parseInt(e.dataTransfer.getData('text/plain'))
  if (isNaN(sourceIdx) || sourceIdx === targetIdx) return
  const [moved] = openTabs.value.splice(sourceIdx, 1)
  openTabs.value.splice(targetIdx, 0, moved)
  dragTargetIdx.value = null
}

// --- Service dialog ---
const showServiceDialog = ref(false)
const serviceDialogLoading = ref(false)

async function handleServiceAction(service, action) {
  serviceDialogLoading.value = true
  try {
    if (action === 'start') {
      const configPath = service === 'app'
        ? await bridge.config.getConfigPath('config')
        : await bridge.config.getConfigPath('fm')
      await bridge.goService.start(service, configPath)
    } else {
      await bridge.goService.stop(service)
    }
    // Wait and re-check health
    setTimeout(checkServiceHealth, 2000)
  } catch (err) {
    console.error(`[MainLayout] Service ${action} failed:`, err)
  } finally {
    serviceDialogLoading.value = false
  }
}

// --- SVG icon helper ---
// Using inline Lucide icon paths
const iconPaths = {
  'rocket': 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0 M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5',
  'git-branch': 'M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9a9 9 0 0 1-9 9',
  'cpu': 'M9 2v2 M15 2v2 M9 20v2 M15 20v2 M2 9h2 M2 15h2 M20 9h2 M20 15h2 M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 9h6v6H9z',
  'bot': 'M12 8V4H8 M6 14v.01 M18 14v.01 M12 2a2 2 0 0 0-2 2v4h4V4a2 2 0 0 0-2-2z M4 9h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z',
  'scan-search': 'M10.97 4.97a.75.75 0 0 1 1.07 1.05l-3.99 4.99a.75.75 0 0 1-1.08.02L4.324 8.384a.75.75 0 1 1 1.06-1.06l2.094 2.093 3.473-4.425z M2 7v-3a2 2 0 0 1 2-2h3 M17 2h3a2 2 0 0 1 2 2v3 M22 17v3a2 2 0 0 1-2 2h-3 M7 22H4a2 2 0 0 1-2-2v-3',
  'search': 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.35-4.35',
  'network': 'M12 2a4 4 0 0 0-4 4c0 2 4 6 4 6s4-4 4-6a4 4 0 0 0-4-4z M5 10a2 2 0 0 0-2 2c0 1 2 3 2 3s2-2 2-3a2 2 0 0 0-2-2z M19 10a2 2 0 0 0-2 2c0 1 2 3 2 3s2-2 2-3a2 2 0 0 0-2-2z M12 14v4 M5 14v4 M19 14v4 M5 18h14',
  'git-commit-horizontal': 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M2 12h5 M17 12h5',
  'folder-open': 'M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2',
  'file-diff': 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z M9 10h6 M9 14h6 M9 18h6',
  'file-text': 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8',
  'send': 'M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z M21.854 2.147l-10.94 10.939',
  'terminal': 'M4 17l6-6-6-6 M12 19h8',
  'sun': 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41',
  'moon': 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z',
  'server': 'M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5z M2 15a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4z M6 7h.01 M6 17h.01',
  'refresh': 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8 M21 3v5h-5 M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16 M3 21v-5h5',
  'x': 'M18 6L6 18 M6 6l12 12',
  'chevron-left': 'M15 18l-6-6 6-6',
  'chevron-right': 'M9 18l6-6-6-6',
  'circle': 'M12 12m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0',
  'alert-circle': 'M12 12m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0 M12 8v4 M12 16h.01',
}
</script>

<template>
  <div class="app-layout">
    <!-- ===== SIDEBAR ===== -->
    <aside class="sidebar drag-region">
      <nav class="sidebar__nav no-drag">
        <template v-for="item in navItems" :key="item.id">
          <!-- Divider -->
          <div v-if="item.type === 'divider'" class="sidebar__divider" />

          <!-- Nav Item -->
          <button
            v-else
            class="sidebar__item"
            :class="{ 'sidebar__item--active': route.path.startsWith(item.to) }"
            :data-tooltip="item.label"
            @click="navigateTo(item)"
          >
            <svg
              class="sidebar__icon"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path :d="iconPaths[item.icon] || ''" />
            </svg>
          </button>
        </template>
      </nav>

      <!-- Bottom controls -->
      <div class="sidebar__bottom no-drag">
        <!-- Service status -->
        <button
          class="sidebar__item"
          :data-tooltip="
            `服务: ${appHealth ? '✓' : '✗'} 核心 / ${fmHealth ? '✓' : '✗'} 索引`
          "
          @click="showServiceDialog = true"
        >
          <svg
            class="sidebar__icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path :d="iconPaths['server']" />
          </svg>
          <span
            class="sidebar__status-dot"
            :class="{
              'sidebar__status-dot--ok': appHealth && fmHealth,
              'sidebar__status-dot--warn': appHealth !== fmHealth,
              'sidebar__status-dot--err': !appHealth && !fmHealth,
            }"
          />
        </button>

        <!-- Theme toggle -->
        <button
          class="sidebar__item"
          :data-tooltip="isDark ? '切换到浅色' : '切换到深色'"
          @click="toggleTheme"
        >
          <svg
            class="sidebar__icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path :d="isDark ? iconPaths['sun'] : iconPaths['moon']" />
          </svg>
        </button>
      </div>
    </aside>

    <!-- ===== MAIN AREA ===== -->
    <div class="main-area">
      <!-- Tab bar -->
      <div class="topbar drag-region">
        <div class="topbar__tabs no-drag">
          <button
            v-for="(tab, idx) in openTabs"
            :key="tab.id"
            class="topbar__tab"
            :class="{
              'topbar__tab--active': tab.id === activeTabId,
              'topbar__tab--drop': dragTargetIdx === idx,
            }"
            draggable="true"
            @click="switchTab(tab)"
            @dragstart="onDragStart($event, idx)"
            @dragover.prevent="dragTargetIdx = idx"
            @dragleave="dragTargetIdx = null"
            @drop="onDrop($event, idx)"
          >
            <svg
              class="topbar__tab-icon"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path :d="iconPaths[tab.icon] || ''" />
            </svg>
            <span class="topbar__tab-label text-truncate">{{ tab.label }}</span>
            <button
              v-if="tab.closable"
              class="topbar__tab-close"
              @click.stop="closeTab(tab.id)"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" stroke-width="2.5"
                stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 6L6 18 M6 6l12 12" />
              </svg>
            </button>
          </button>

          <span v-if="openTabs.length === 0" class="topbar__empty">
            尚无打开的页面
          </span>
        </div>
      </div>

      <!-- Page content -->
      <main class="content">
        <RouterView v-slot="{ Component }">
          <Suspense>
            <KeepAlive :max="8">
              <component :is="Component" :key="route.path" />
            </KeepAlive>
          </Suspense>
        </RouterView>
      </main>
    </div>

    <!-- ===== SERVICE DIALOG ===== -->
    <Teleport to="body">
      <div v-if="showServiceDialog" class="dialog-overlay" @click.self="showServiceDialog = false">
        <div class="dialog" style="max-width: 420px">
          <div class="dialog__header">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="1.75"
              stroke-linecap="round" stroke-linejoin="round">
              <path :d="iconPaths['server']" />
            </svg>
            服务管理
          </div>
          <div class="dialog__body">
            <!-- App service -->
            <div class="service-row">
              <div class="service-row__info">
                <span class="service-row__name">核心服务 (app)</span>
                <span class="badge" :class="appHealth ? 'badge--success' : 'badge--danger'">
                  {{ appHealth ? '运行中' : '已停止' }}
                </span>
              </div>
              <div class="service-row__actions">
                <button
                  class="btn btn--sm btn--primary"
                  :disabled="appHealth || serviceDialogLoading"
                  @click="handleServiceAction('app', 'start')"
                >启动</button>
                <button
                  class="btn btn--sm btn--danger"
                  :disabled="!appHealth || serviceDialogLoading"
                  @click="handleServiceAction('app', 'stop')"
                >停止</button>
              </div>
            </div>

            <hr class="divider" />

            <!-- FM HTTP service -->
            <div class="service-row">
              <div class="service-row__info">
                <span class="service-row__name">索引服务 (fm_http)</span>
                <span class="badge" :class="fmHealth ? 'badge--success' : 'badge--danger'">
                  {{ fmHealth ? '运行中' : '已停止' }}
                </span>
              </div>
              <div class="service-row__actions">
                <button
                  class="btn btn--sm btn--primary"
                  :disabled="fmHealth || serviceDialogLoading"
                  @click="handleServiceAction('fm_http', 'start')"
                >启动</button>
                <button
                  class="btn btn--sm btn--danger"
                  :disabled="!fmHealth || serviceDialogLoading"
                  @click="handleServiceAction('fm_http', 'stop')"
                >停止</button>
              </div>
            </div>
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="showServiceDialog = false">
              关闭
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/* ===== App layout ===== */
.app-layout {
  display: flex;
  height: 100vh;
  overflow: hidden;
}

/* ===== Sidebar ===== */
.sidebar {
  width: var(--sidebar-width);
  min-width: var(--sidebar-width);
  height: 100vh;
  background: var(--color-sidebar-bg);
  border-right: 1px solid var(--color-sidebar-border);
  display: flex;
  flex-direction: column;
  padding-top: 38px; /* macOS traffic lights */
  z-index: var(--z-sidebar);
}

.sidebar__nav {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: var(--space-2) var(--space-2);
  overflow-y: auto;
  overflow-x: hidden;
}

.sidebar__item {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all var(--duration-normal) var(--ease-out);
}
.sidebar__item:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}
.sidebar__item--active {
  background: var(--color-brand-muted);
  color: var(--color-brand);
}
.sidebar__item:active {
  transform: scale(0.92);
}

.sidebar__icon {
  flex-shrink: 0;
}

.sidebar__divider {
  width: 24px;
  height: 1px;
  background: var(--color-divider);
  margin: var(--space-2) 0;
}

.sidebar__bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: var(--space-2);
  border-top: 1px solid var(--color-divider);
}

.sidebar__status-dot {
  position: absolute;
  bottom: 4px;
  right: 4px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  border: 1.5px solid var(--color-sidebar-bg);
}
.sidebar__status-dot--ok {
  background: var(--color-success);
}
.sidebar__status-dot--warn {
  background: var(--color-warning);
}
.sidebar__status-dot--err {
  background: var(--color-danger);
}

/* ===== Main area ===== */
.main-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
}

/* ===== Top bar / Tab bar ===== */
.topbar {
  height: var(--topbar-height);
  min-height: var(--topbar-height);
  background: var(--color-topbar-bg);
  border-bottom: 1px solid var(--color-topbar-border);
  display: flex;
  align-items: center;
  padding: 0 var(--space-2);
  z-index: var(--z-topbar);
}

.topbar__tabs {
  display: flex;
  align-items: center;
  gap: 1px;
  overflow-x: auto;
  flex: 1;
  height: 100%;
  padding-left: 68px; /* macOS traffic lights offset */
}
.topbar__tabs::-webkit-scrollbar {
  height: 0;
}

.topbar__tab {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 30px;
  padding: 0 var(--space-3);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-family: var(--font-body);
  font-size: var(--text-xs);
  cursor: pointer;
  white-space: nowrap;
  transition: all var(--duration-fast) var(--ease-out);
  max-width: 160px;
}
.topbar__tab:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}
.topbar__tab--active {
  background: var(--color-bg-active);
  color: var(--color-text-primary);
}
.topbar__tab--drop {
  border-left: 2px solid var(--color-brand);
}

.topbar__tab-icon {
  flex-shrink: 0;
  opacity: 0.7;
}

.topbar__tab-label {
  max-width: 100px;
}

.topbar__tab-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-tertiary);
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--duration-fast);
}
.topbar__tab:hover .topbar__tab-close {
  opacity: 1;
}
.topbar__tab-close:hover {
  background: var(--color-danger-muted);
  color: var(--color-danger);
}

.topbar__empty {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
  padding: 0 var(--space-4);
}

/* ===== Content area ===== */
.content {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--color-bg-base);
}

/* ===== Service dialog rows ===== */
.service-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) 0;
}
.service-row__info {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.service-row__name {
  font-size: var(--text-sm);
  font-weight: 500;
}
.service-row__actions {
  display: flex;
  gap: var(--space-2);
}
</style>
