<script setup>
/**
 * 控制台 panel —— VS Code Terminal 风格底部可折叠日志面板
 * spec-004 T03-T08 整体重写：
 *
 * - v-dialog 弹窗 → fixed 底部 panel（30vh 默认 + 拖拽 + localStorage 缓存）
 * - 仅按服务过滤 → 三维过滤（服务 chip + level chip + 全文搜索）
 * - 卡片化日志 → 紧凑单行（time | level | source | message）+ hover 展开
 * - 分页 → 虚拟滚动（vue-virtual-scroller）+ 5000 条 FIFO buffer
 * - 新增：Cmd/Ctrl+` 全局快捷键 / 全屏切换 / 跟随末尾 / 跳到最新浮动按钮
 *
 * 接口契约（向后兼容）：
 *   v-model        Boolean   显隐
 *   :logs          Array     现有 LogEntry[]（父组件维护）
 *   :max-logs      Number    内存上限（默认 5000）
 *   :is-listening  Boolean   是否监听中（父组件给）
 *   @add-log       新日志（父 push 到 logs）
 *   @remove-oldest-log  超上限触发
 *   @clear-logs    清空所有日志
 *   @toggle-listening   开关监听
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { RecycleScroller } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css'
import { useTheme } from 'vuetify'
import { filterLogs, highlightQuery, formatLogTime } from '../utils/logFilter'

defineOptions({ name: 'LogConsole' })

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  logs: { type: Array, default: () => [] },
  maxLogs: { type: Number, default: 5000 },
  isListening: { type: Boolean, default: false }
})

const emit = defineEmits([
  'update:modelValue',
  'add-log',
  'remove-oldest-log',
  'clear-logs',
  'toggle-listening'
])

// v-model 双向绑定
const show = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v)
})

// ── 主题（Teleport 出去时手动挂主题 class） ────────────────
const vTheme = useTheme()
const themeClass = computed(() =>
  vTheme.global.current.value.dark ? 'v-theme--dark' : 'v-theme--light'
)

// ── 过滤状态 ─────────────────────────────────────────
const SERVICES = [
  { key: 'system', label: 'Electron-Core' },
  { key: 'childProcess', label: 'BotGo / FM' }
]
const LEVELS = [
  { key: 'info', label: 'INFO', cssVar: '--gh-console-level-info' },
  { key: 'success', label: 'OK', cssVar: '--gh-console-level-info' }, // alias to info color
  { key: 'warn', label: 'WARN', cssVar: '--gh-console-level-warn' },
  { key: 'error', label: 'ERROR', cssVar: '--gh-console-level-error' },
  { key: 'debug', label: 'DEBUG', cssVar: '--gh-console-level-debug' }
]

// 用 Set 存储多选状态：空 Set = 显示全部
const selectedServices = ref(new Set())
const selectedLevels = ref(new Set())
const searchQuery = ref('')

function toggleService(key) {
  const s = new Set(selectedServices.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  selectedServices.value = s
}
function toggleLevel(key) {
  const s = new Set(selectedLevels.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  selectedLevels.value = s
}

// 归一化父组件传入的原始日志（兼容 MainLayout 用 type 字段 + 缺失 level / time 等情况）
const normalizedLogs = computed(() => {
  const raw = props.logs
  if (!Array.isArray(raw) || !raw.length) return []
  return raw.map((log, idx) => {
    if (log && typeof log === 'object' && typeof log.level === 'string' && log.time && log.id) {
      return log
    }
    return normalizeLog(log || {}, log?.service || 'system', idx)
  })
})

const filteredLogs = computed(() =>
  filterLogs(normalizedLogs.value, {
    services: selectedServices.value,
    levels: selectedLevels.value,
    query: searchQuery.value
  })
)

// ── 高度状态机：拖拽 + 缓存 + 全屏 ─────────────────────
const HEIGHT_KEY = 'gh.console.height'
const DEFAULT_HEIGHT_VH = 0.3
const MIN_HEIGHT = 80

function loadCachedHeight() {
  try {
    const v = parseInt(localStorage.getItem(HEIGHT_KEY), 10)
    if (v && v >= MIN_HEIGHT && v <= window.innerHeight) return v
  } catch {
    /* ignore */
  }
  return Math.round(window.innerHeight * DEFAULT_HEIGHT_VH)
}
function persistHeight(v) {
  try {
    localStorage.setItem(HEIGHT_KEY, String(v))
  } catch {
    /* ignore */
  }
}

const panelHeight = ref(loadCachedHeight())
const isFullscreen = ref(false)
const isResizing = ref(false)
let rafId = 0

const effectiveHeight = computed(() => {
  if (!show.value) return 0
  if (isFullscreen.value) return window.innerHeight
  return panelHeight.value
})

function onResizeStart(e) {
  if (isFullscreen.value) return
  isResizing.value = true
  document.body.style.cursor = 'row-resize'
  document.body.style.userSelect = 'none'
  document.addEventListener('mousemove', onResizeMove)
  document.addEventListener('mouseup', onResizeEnd)
  e.preventDefault()
}
function onResizeMove(e) {
  if (!isResizing.value) return
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    const next = window.innerHeight - e.clientY
    if (next > window.innerHeight * 0.85) {
      isFullscreen.value = true
      isResizing.value = false
      cleanupResize()
      return
    }
    panelHeight.value = Math.max(MIN_HEIGHT, Math.min(window.innerHeight - 80, next))
  })
}
function onResizeEnd() {
  if (!isResizing.value) return
  isResizing.value = false
  if (!isFullscreen.value) persistHeight(panelHeight.value)
  cleanupResize()
}
function cleanupResize() {
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  document.removeEventListener('mousemove', onResizeMove)
  document.removeEventListener('mouseup', onResizeEnd)
}
function onResetHeight() {
  const next = Math.round(window.innerHeight * DEFAULT_HEIGHT_VH)
  panelHeight.value = next
  isFullscreen.value = false
  persistHeight(next)
}
function toggleFullscreen() {
  isFullscreen.value = !isFullscreen.value
}

// ── 跟随末尾 + 跳到最新 ────────────────────────────────
const followTail = ref(true)
const newLogsAfterScrollUp = ref(0)
const scrollerRef = ref(null)

function scrollToBottom() {
  const el = scrollerRef.value?.$el
  if (!el) return
  el.scrollTop = el.scrollHeight
}
function onScrollerScroll(e) {
  const el = e?.target
  if (!el) return
  const distToBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  if (distToBottom < 30) {
    followTail.value = true
    newLogsAfterScrollUp.value = 0
  } else if (distToBottom > 100) {
    followTail.value = false
  }
}
function onJumpToLatest() {
  followTail.value = true
  newLogsAfterScrollUp.value = 0
  nextTick(scrollToBottom)
}

// 父组件 logs 变化时跟随末尾（用户上滑时累计未读）
let lastLogCount = 0
watch(
  () => props.logs.length,
  (now) => {
    const added = now - lastLogCount
    lastLogCount = now
    if (added <= 0) return
    if (followTail.value) {
      nextTick(scrollToBottom)
    } else {
      newLogsAfterScrollUp.value += added
    }
  }
)

// ── 行展开 ────────────────────────────────────────
const expandedRows = ref(new Set())
function toggleRow(id) {
  const s = new Set(expandedRows.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  expandedRows.value = s
}

// ── 监听器生命周期（保留现有 IPC 调用方式） ───────────
let serviceLogListener = null
let winstonLogListener = null
let childProcessLogListener = null

function cleanupLogListeners() {
  if (serviceLogListener) {
    try {
      serviceLogListener()
    } catch {
      /* ignore */
    }
    serviceLogListener = null
  }
  if (winstonLogListener) {
    try {
      winstonLogListener()
    } catch {
      /* ignore */
    }
    winstonLogListener = null
  }
  if (childProcessLogListener) {
    try {
      childProcessLogListener()
    } catch {
      /* ignore */
    }
    childProcessLogListener = null
  }
}

function setupServiceLogListener() {
  cleanupLogListeners()
  if (!window?.electron) return

  if (window.electron.onServiceLog) {
    serviceLogListener = window.electron.onServiceLog((logData) => {
      emit('add-log', normalizeLog(logData, 'system'))
    })
  }
  if (window.electron.onWinstonLog) {
    winstonLogListener = window.electron.onWinstonLog((logData) => {
      emit('add-log', normalizeLog(logData, 'system'))
    })
  }
  if (window.electron.onChildProcessLog) {
    childProcessLogListener = window.electron.onChildProcessLog((logData) => {
      emit('add-log', normalizeLog(logData, 'childProcess'))
    })
  }
}

function normalizeLog(logData, defaultService, seq) {
  // 兼容现有 IPC 数据形态：{ message, type/level, source/serviceName, time/timestamp }
  const safe = logData && typeof logData === 'object' ? logData : {}
  const time = safe.time || safe.timestamp || Date.now()
  const level = normalizeLevel(safe.level || safe.type)
  const id =
    safe.id ||
    `log-${time}-${typeof seq === 'number' ? seq : Math.random().toString(36).slice(2, 9)}`
  return Object.freeze({
    id,
    time,
    level,
    source: safe.source || safe.serviceName || defaultService || 'system',
    service: safe.service || safe.serviceName || defaultService || 'system',
    message: String(safe.message ?? ''),
    detail: safe.detail || safe.stack || null
  })
}

function normalizeLevel(raw) {
  if (!raw) return 'info'
  const s = String(raw).toLowerCase()
  if (s.includes('err')) return 'error'
  if (s.includes('warn')) return 'warn'
  if (s.includes('debug')) return 'debug'
  if (s.includes('success') || s === 'ok') return 'success'
  return 'info'
}

function onToggleListening() {
  emit('toggle-listening')
}

// ── 全局快捷键 Cmd/Ctrl+` ─────────────────────────
function onGlobalKeydown(e) {
  if ((e.metaKey || e.ctrlKey) && e.key === '`') {
    e.preventDefault()
    show.value = !show.value
  } else if (e.key === 'Escape' && show.value && isFullscreen.value) {
    e.preventDefault()
    isFullscreen.value = false
  }
}

// ── 渲染辅助 ──────────────────────────────────────
function levelColor(level) {
  const map = {
    info: 'var(--gh-console-level-info)',
    success: 'var(--gh-console-level-info)',
    warn: 'var(--gh-console-level-warn)',
    error: 'var(--gh-console-level-error)',
    debug: 'var(--gh-console-level-debug)'
  }
  return map[level] || map.info
}
function levelLabel(level) {
  const map = { info: 'INFO', success: 'OK', warn: 'WARN', error: 'ERROR', debug: 'DEBUG' }
  if (!level) return 'INFO'
  return map[level] || String(level).toUpperCase()
}

/** 单行 message 渲染（含关键字高亮） */
function renderMessage(log) {
  return highlightQuery(log.message || '', searchQuery.value)
}
function renderSource(log) {
  return highlightQuery(log.source || '', searchQuery.value)
}
// log.detail 在 template 中走 {{ }} mustache 自动转义，无需 escapeHtml wrapper

// ── 生命周期 ──────────────────────────────────────
onMounted(() => {
  lastLogCount = props.logs.length
  setupServiceLogListener()
  document.addEventListener('keydown', onGlobalKeydown)
  nextTick(scrollToBottom)
})

onBeforeUnmount(() => {
  cleanupLogListeners()
  cleanupResize()
  document.removeEventListener('keydown', onGlobalKeydown)
})

// 父组件传入的 maxLogs 变化时不做特殊处理（保留现状）
</script>

<template>
  <Teleport to="body">
    <Transition name="gh-console-slide">
      <aside
        v-if="show"
        :class="[
          'gh-console',
          themeClass,
          { 'is-fullscreen': isFullscreen, 'is-resizing': isResizing }
        ]"
        :style="{ height: effectiveHeight + 'px' }"
        @click.stop
      >
        <!-- 4px 拖拽分隔条 -->
        <div
          class="gh-console__resizer"
          :title="'拖动调整高度（双击重置）'"
          @mousedown="onResizeStart"
          @dblclick="onResetHeight"
        />

        <!-- Header -->
        <header class="gh-console__head">
          <span class="gh-console__title">控制台</span>
          <div class="gh-console__chips">
            <button
              v-for="svc in SERVICES"
              :key="svc.key"
              type="button"
              class="gh-chip"
              :class="{ 'is-active': selectedServices.has(svc.key) }"
              @click="toggleService(svc.key)"
            >
              {{ svc.label }}
            </button>
          </div>
          <span class="gh-console__spacer" />
          <button
            type="button"
            class="gh-console__icon-btn"
            :title="isFullscreen ? '退出全屏 (Esc)' : '全屏'"
            @click="toggleFullscreen"
          >
            <svg
              v-if="!isFullscreen"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"
              />
            </svg>
            <svg
              v-else
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"
              />
            </svg>
          </button>
          <button
            type="button"
            class="gh-console__icon-btn"
            title="关闭 (Cmd/Ctrl+`)"
            @click="show = false"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        <!-- Toolbar -->
        <div class="gh-console__toolbar">
          <div class="gh-console__chips">
            <button
              v-for="lv in LEVELS"
              :key="lv.key"
              type="button"
              class="gh-chip gh-chip--level"
              :class="{ 'is-active': selectedLevels.has(lv.key) }"
              :style="{ '--lvc': `var(${lv.cssVar})` }"
              @click="toggleLevel(lv.key)"
            >
              {{ lv.label }}
            </button>
          </div>
          <div class="gh-console__search">
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            <input
              v-model="searchQuery"
              type="text"
              class="gh-console__search-input"
              placeholder="搜索日志…"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="gh-console__search-clear"
              aria-label="清除"
              @click="searchQuery = ''"
            >
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
          <span class="gh-console__spacer" />
          <span
            class="gh-chip gh-chip--status"
            :class="{ 'is-active': isListening }"
            :title="isListening ? '监听中（点击重启）' : '已停止（点击启动）'"
            @click="onToggleListening"
          >
            <span class="gh-chip__dot" :class="{ 'is-live': isListening }" />
            {{ isListening ? '监听中' : '已停止' }}
          </span>
          <button
            type="button"
            class="gh-console__icon-btn"
            title="清空"
            @click="emit('clear-logs')"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
          </button>
        </div>

        <!-- Log List -->
        <div class="gh-console__body">
          <div v-if="!filteredLogs.length" class="gh-console__empty">
            {{
              searchQuery || selectedLevels.size || selectedServices.size
                ? '无匹配日志（清空过滤可恢复）'
                : '暂无日志'
            }}
          </div>
          <RecycleScroller
            v-else
            ref="scrollerRef"
            :items="filteredLogs"
            :item-size="24"
            key-field="id"
            class="gh-console__scroller"
            @scroll.passive="onScrollerScroll"
          >
            <template #default="{ item: log }">
              <div
                class="gh-log-row"
                :class="{ 'is-expanded': expandedRows.has(log.id) }"
                @click="log.detail && toggleRow(log.id)"
              >
                <span class="gh-log-row__time">{{ formatLogTime(log.time) }}</span>
                <span class="gh-log-row__level" :style="{ color: levelColor(log.level) }">
                  {{ levelLabel(log.level) }}
                </span>
                <span class="gh-log-row__source" v-html="renderSource(log)" />
                <span class="gh-log-row__msg" v-html="renderMessage(log)" />
                <span v-if="log.detail" class="gh-log-row__expand" aria-hidden="true">
                  {{ expandedRows.has(log.id) ? '▾' : '▸' }}
                </span>
                <pre v-if="expandedRows.has(log.id) && log.detail" class="gh-log-row__detail">{{
                  log.detail
                }}</pre>
              </div>
            </template>
          </RecycleScroller>

          <!-- 跳到最新浮动按钮 -->
          <Transition name="gh-jump-fade">
            <button
              v-if="!followTail && newLogsAfterScrollUp > 0"
              type="button"
              class="gh-console__jump"
              @click="onJumpToLatest"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M12 5v14M5 12l7 7 7-7" />
              </svg>
              跳到最新 (+{{ newLogsAfterScrollUp }})
            </button>
          </Transition>
        </div>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ── 容器 ──────────────────────────────────── */
.gh-console {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--gh-z-drawer);
  display: flex;
  flex-direction: column;
  background: var(--gh-bg-1);
  border-top: 1px solid var(--gh-border);
  box-shadow: 0 -4px 20px oklch(0% 0 0 / 0.12);
  font-family: var(--gh-font-sans);
  min-height: 0;
  overflow: hidden;
}
.gh-console.is-fullscreen {
  top: 0;
  height: 100vh !important;
}
.gh-console.is-resizing {
  user-select: none;
}

/* 滑入 transition */
.gh-console-slide-enter-active,
.gh-console-slide-leave-active {
  transition: transform var(--gh-duration-normal) var(--gh-ease-snappy);
}
.gh-console-slide-enter-from,
.gh-console-slide-leave-to {
  transform: translateY(100%);
}

/* ── 拖拽分隔条 ──────────────────────────────── */
.gh-console__resizer {
  height: 4px;
  background: transparent;
  cursor: row-resize;
  flex-shrink: 0;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.gh-console__resizer:hover,
.gh-console.is-resizing .gh-console__resizer {
  background: var(--gh-brand);
  opacity: 0.6;
}
.gh-console.is-fullscreen .gh-console__resizer {
  display: none;
}

/* ── Header ──────────────────────────────── */
.gh-console__head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  height: var(--gh-console-head-h);
  padding: 0 var(--gh-space-3);
  background: var(--gh-bg-2);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}
.gh-console__title {
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-2);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

/* ── Toolbar ──────────────────────────────── */
.gh-console__toolbar {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  height: var(--gh-console-toolbar-h);
  padding: 0 var(--gh-space-3);
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}

.gh-console__chips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.gh-console__spacer {
  flex: 1;
}

/* ── chip 通用 ──────────────────────────────── */
.gh-chip {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 var(--gh-space-2);
  background: transparent;
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    background var(--gh-duration-fast) var(--gh-ease),
    border-color var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}
.gh-chip:hover {
  border-color: var(--gh-border);
  color: var(--gh-text-1);
}
.gh-chip.is-active {
  background: var(--gh-brand-subtle);
  border-color: var(--gh-brand);
  color: var(--gh-brand);
}

/* level chip 用 --lvc 自定义颜色，active 时 fill */
.gh-chip--level.is-active {
  background: color-mix(in oklch, var(--lvc) 18%, transparent);
  border-color: var(--lvc);
  color: var(--lvc);
}

.gh-chip--status {
  gap: 6px;
  padding: 0 var(--gh-space-3);
  background: var(--gh-bg-2);
}
.gh-chip__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--gh-text-4);
}
.gh-chip__dot.is-live {
  background: var(--gh-success);
  box-shadow: 0 0 0 2px color-mix(in oklch, var(--gh-success) 30%, transparent);
}

/* ── 搜索框 ──────────────────────────────── */
.gh-console__search {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 var(--gh-space-2);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
  min-width: 200px;
  flex: 0 1 320px;
  color: var(--gh-text-3);
}
.gh-console__search:focus-within {
  border-color: var(--gh-border-strong);
}
.gh-console__search-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  outline: 0;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-1);
}
.gh-console__search-input::placeholder {
  color: var(--gh-text-4);
}
.gh-console__search-clear {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-3);
  cursor: pointer;
}
.gh-console__search-clear:hover {
  background: var(--gh-bg-3);
  color: var(--gh-text-1);
}

/* ── icon button ──────────────────────────── */
.gh-console__icon-btn {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    background var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}
.gh-console__icon-btn:hover {
  background: var(--gh-bg-3);
  color: var(--gh-text-1);
}

/* ── Body ──────────────────────────────── */
.gh-console__body {
  position: relative;
  flex: 1;
  min-height: 0;
  background: var(--gh-bg-0);
}

.gh-console__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: var(--gh-text-xs);
  color: var(--gh-text-4);
}

.gh-console__scroller {
  height: 100%;
}

/* ── log row（24px 单行） ──────────────────── */
.gh-log-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  height: var(--gh-console-row-h);
  padding: 0 var(--gh-space-3);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  white-space: nowrap;
  cursor: default;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.gh-log-row:hover {
  background: var(--gh-bg-2);
}
.gh-log-row:hover .gh-log-row__msg {
  /* hover 时整行允许换行展示完整内容（浮在原行上方） */
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  z-index: 5;
  background: var(--gh-bg-1);
  padding: 4px var(--gh-space-3) 4px 200px;
  white-space: pre-wrap;
  word-break: break-all;
  box-shadow: var(--gh-shadow-md);
  border-bottom: 1px solid var(--gh-border-subtle);
  min-height: var(--gh-console-row-h);
}

.gh-log-row__time {
  flex-shrink: 0;
  width: 96px;
  color: var(--gh-text-4);
}

.gh-log-row__level {
  flex-shrink: 0;
  width: 48px;
  font-weight: var(--gh-weight-semibold);
}

.gh-log-row__source {
  flex-shrink: 0;
  width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--gh-text-3);
}

.gh-log-row__msg {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--gh-text-1);
}

.gh-log-row__expand {
  flex-shrink: 0;
  color: var(--gh-text-4);
  font-size: 10px;
  padding: 0 4px;
  cursor: pointer;
}

.gh-log-row.is-expanded {
  height: auto;
  min-height: var(--gh-console-row-h);
  background: var(--gh-bg-1);
  padding-top: 4px;
  padding-bottom: 4px;
}
.gh-log-row.is-expanded .gh-log-row__detail {
  flex-basis: 100%;
  margin: 6px 0 0;
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow-y: auto;
}

/* 关键字高亮（v-html 注入） */
.gh-log-row :deep(.gh-log-hl) {
  background: var(--gh-console-hl-bg);
  color: var(--gh-console-hl-text);
  padding: 0 2px;
  border-radius: 2px;
}

/* ── 跳到最新浮动按钮 ──────────────────── */
.gh-console__jump {
  position: absolute;
  bottom: var(--gh-space-3);
  right: var(--gh-space-4);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px var(--gh-space-3);
  background: var(--gh-brand);
  color: var(--gh-text-inverse, white);
  border: 0;
  border-radius: var(--gh-radius-full);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-medium);
  cursor: pointer;
  box-shadow: var(--gh-shadow-md);
  z-index: 10;
}
.gh-console__jump:hover {
  background: var(--gh-brand-hover);
}
.gh-jump-fade-enter-active,
.gh-jump-fade-leave-active {
  transition:
    opacity var(--gh-duration-fast) var(--gh-ease),
    transform var(--gh-duration-fast) var(--gh-ease);
}
.gh-jump-fade-enter-from,
.gh-jump-fade-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

@media (prefers-reduced-motion: reduce) {
  .gh-console-slide-enter-active,
  .gh-console-slide-leave-active,
  .gh-jump-fade-enter-active,
  .gh-jump-fade-leave-active,
  .gh-console__resizer,
  .gh-chip,
  .gh-console__icon-btn,
  .gh-log-row {
    transition: none;
  }
}
</style>
