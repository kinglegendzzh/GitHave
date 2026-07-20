<script setup>
/**
 * 文件枢纽左栏：搜索 + 6 类 accordion 分组
 * spec-003 T06 + 优化轮：
 * - 宽度可拖拽 resize（右边缘 handle）+ localStorage 缓存
 * - 6 大分类 accordion 加大视觉权重（48px header + 图标 + 分隔线）
 * - exclusive 单展开模式（父组件已改为 string 类型）
 */
import { computed, ref, onBeforeUnmount } from 'vue'

defineOptions({ name: 'FpSidebar' })

const props = defineProps({
  categorizedFiles: { type: Object, default: () => ({}) },
  // 'codeReport' | 'commitAnalysis' | ... | null（exclusive 单展开）
  expandedCategory: { type: String, default: 'codeReport' },
  activeFile: { type: Object, default: null },
  searchQuery: { type: String, default: '' },
  loading: { type: Object, default: () => ({}) }
})

const emit = defineEmits([
  'update:searchQuery',
  'category-toggle',
  'preview-file',
  'pin-file',
  'rename-file',
  /** inline rename 提交：{ file, newName } */
  'inline-rename',
  'remove-file',
  'open-external',
  'refresh'
])

// 分类元数据（含 SVG 图标 path）
const CATEGORIES = [
  {
    key: 'codeReport',
    label: '代码分析报告',
    icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8'
  },
  {
    key: 'commitAnalysis',
    label: '提交分析报告',
    icon: 'M3 3v18h18M9 17V9M14 17v-5M19 17v-3'
  },
  {
    key: 'commitDetails',
    label: '提交修改明细',
    icon: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'
  },
  {
    key: 'contributionChart',
    label: '提交贡献榜',
    icon: 'M12 2L15 9l8 .7-6 5.3 2 8L12 18l-7 5 2-8L1 9.7 9 9z'
  },
  {
    key: 'activityHeatmap',
    label: '提交热力图',
    icon: 'M3 3h6v6H3zM12 3h6v6h-6zM3 12h6v6H3zM12 12h6v6h-6z'
  },
  {
    key: 'weeklyReport',
    label: '仓库报刊',
    icon: 'M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16M6 19a1 1 0 1 1-2 0 1 1 0 0 1 2 0z'
  }
]

const openMenuId = ref(null)
// 右键菜单位置（screen 坐标），打开时与 openMenuId 同步
const menuPos = ref({ x: 0, y: 0 })
const menuTrigger = ref('button') // 'button' | 'contextmenu'

// ── inline rename 状态机 ──
const renamingId = ref(null) // 当前正在 inline rename 的 file.path
const renameDraft = ref('') // input 当前值

function startRename(file) {
  closeMenu()
  renamingId.value = file.path
  renameDraft.value = file.name
  // 下一 tick 聚焦 input + 选中文件名主体（不选扩展名）
  setTimeout(() => {
    const el = document.querySelector(`[data-fp-rename-input="${CSS.escape(file.path)}"]`)
    if (el) {
      el.focus()
      const dot = file.name.lastIndexOf('.')
      const end = dot > 0 ? dot : file.name.length
      try {
        el.setSelectionRange(0, end)
      } catch {
        /* ignore */
      }
    }
  }, 0)
}

function commitRename(file) {
  const newName = (renameDraft.value || '').trim()
  if (!newName || newName === file.name) {
    renamingId.value = null
    return
  }
  emit('inline-rename', { file, newName })
  renamingId.value = null
}

function cancelRename() {
  renamingId.value = null
  renameDraft.value = ''
}

function onRenameKey(e, file) {
  if (e.key === 'Enter') {
    e.preventDefault()
    commitRename(file)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    cancelRename()
  }
}

/** 通过 path 反查 file 对象（右键菜单按 path 索引时使用） */
function findFileById(path) {
  for (const cat of CATEGORIES) {
    const list = props.categorizedFiles[cat.key] || []
    const found = list.find((f) => f.path === path)
    if (found) return found
  }
  return null
}

// ── 单展开模式（accordion exclusive） ──
function isCategoryExpanded(key) {
  return props.expandedCategory === key
}
function toggleCategory(key) {
  emit('category-toggle', key)
}

function filteredFiles(category) {
  const list = props.categorizedFiles[category] || []
  const q = props.searchQuery.trim().toLowerCase()
  if (!q) return list
  return list.filter((f) => f.name.toLowerCase().includes(q))
}

function categoryCount(key) {
  return filteredFiles(key).length
}

function onSingleClick(file) {
  emit('preview-file', file)
}
function onDoubleClick(file) {
  emit('pin-file', file)
}
function onKeydownItem(e, file) {
  if (e.key === 'Enter') {
    e.preventDefault()
    emit('pin-file', file)
  }
}
function toggleMenu(id, e) {
  e.stopPropagation()
  if (openMenuId.value === id) {
    closeMenu()
    return
  }
  // 触发自 ⋯ 按钮：菜单贴行尾（相对定位）
  menuTrigger.value = 'button'
  openMenuId.value = id
}

/** 右键触发：菜单跟随鼠标位置（fixed 定位） */
function onContextMenu(e, file) {
  e.preventDefault()
  e.stopPropagation()
  menuTrigger.value = 'contextmenu'
  // 视口边缘 fallback：菜单宽 160 / 高 ~ 132，超出右下时左偏 / 上偏
  const MENU_W = 160
  const MENU_H = 132
  const vw = window.innerWidth
  const vh = window.innerHeight
  menuPos.value = {
    x: Math.min(e.clientX, vw - MENU_W - 4),
    y: Math.min(e.clientY, vh - MENU_H - 4)
  }
  openMenuId.value = file.path
}

function closeMenu() {
  openMenuId.value = null
}
function onMenuAction(action, file) {
  closeMenu()
  if (action === 'open') emit('open-external', file)
  else if (action === 'rename')
    startRename(file) // 改为 inline
  else if (action === 'remove') emit('remove-file', file)
}

function formatDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

function fileIconPath(type) {
  if (['png', 'jpg', 'jpeg'].includes(type)) {
    return 'M3 16l5-5 2 2 5-5 6 6M21 8a3 3 0 1 0-6 0 3 3 0 0 0 6 0z'
  }
  if (type === 'csv') return 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18'
  if (type === 'docx' || type === 'doc') {
    return 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8'
  }
  return 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6'
}

const totalCount = computed(() => CATEGORIES.reduce((sum, c) => sum + categoryCount(c.key), 0))

// ── 宽度可拖拽 resize + localStorage 缓存 ──
const SIDEBAR_WIDTH_KEY = 'gh.fp.sidebar.width'
const MIN_WIDTH = 240
const MAX_WIDTH = 560

const sidebarWidth = ref(loadCachedWidth())
const isResizing = ref(false)
const resizeStartX = ref(0)
const resizeStartWidth = ref(0)

function loadCachedWidth() {
  try {
    const v = parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY), 10)
    if (v && v >= MIN_WIDTH && v <= MAX_WIDTH) return v
  } catch {
    /* ignore */
  }
  return 320
}

function persistWidth(v) {
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(v))
  } catch {
    /* ignore */
  }
}

function onResizeStart(e) {
  isResizing.value = true
  resizeStartX.value = e.clientX
  resizeStartWidth.value = sidebarWidth.value
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  document.addEventListener('mousemove', onResizeMove)
  document.addEventListener('mouseup', onResizeEnd)
}

function onResizeMove(e) {
  if (!isResizing.value) return
  const delta = e.clientX - resizeStartX.value
  const next = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, resizeStartWidth.value + delta))
  sidebarWidth.value = next
}

function onResizeEnd() {
  if (!isResizing.value) return
  isResizing.value = false
  persistWidth(sidebarWidth.value)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  document.removeEventListener('mousemove', onResizeMove)
  document.removeEventListener('mouseup', onResizeEnd)
}

onBeforeUnmount(() => {
  document.removeEventListener('mousemove', onResizeMove)
  document.removeEventListener('mouseup', onResizeEnd)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
})

// 双击 resizer 重置宽度
function onResizeDblClick() {
  sidebarWidth.value = 320
  persistWidth(320)
}
</script>

<template>
  <aside class="fp-sidebar" :style="{ width: sidebarWidth + 'px' }" @click="closeMenu">
    <!-- 顶部搜索 -->
    <div class="fp-sidebar__head">
      <div class="fp-sidebar__search">
        <svg
          class="fp-sidebar__search-icon"
          width="14"
          height="14"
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
          type="text"
          class="fp-sidebar__search-input"
          :value="searchQuery"
          placeholder="搜索文件名…"
          @input="emit('update:searchQuery', $event.target.value)"
        />
        <button
          v-if="searchQuery"
          type="button"
          class="fp-sidebar__search-clear"
          aria-label="清除搜索"
          @click="emit('update:searchQuery', '')"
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
    </div>

    <!-- accordion 列表 -->
    <nav class="fp-sidebar__body">
      <section
        v-for="cat in CATEGORIES"
        :key="cat.key"
        class="fp-cat"
        :class="{ 'is-expanded': isCategoryExpanded(cat.key) }"
      >
        <button
          type="button"
          class="fp-cat__head"
          :aria-expanded="isCategoryExpanded(cat.key)"
          @click="toggleCategory(cat.key)"
        >
          <svg
            class="fp-cat__chevron"
            width="11"
            height="11"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
          <svg
            class="fp-cat__icon"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path :d="cat.icon" />
          </svg>
          <span class="fp-cat__label">{{ cat.label }}</span>
          <span class="fp-cat__count">{{ categoryCount(cat.key) }}</span>
          <span v-if="loading[cat.key]" class="fp-cat__loading" aria-hidden="true" />
        </button>

        <ul v-show="isCategoryExpanded(cat.key)" class="fp-cat__list">
          <li v-if="!filteredFiles(cat.key).length" class="fp-cat__empty">
            {{ searchQuery ? '无匹配文件' : '暂无文件' }}
          </li>
          <li
            v-for="file in filteredFiles(cat.key)"
            :key="file.path"
            class="fp-item"
            :class="{
              'is-active': activeFile?.path === file.path,
              'is-renaming': renamingId === file.path
            }"
            tabindex="0"
            @click="renamingId !== file.path && onSingleClick(file)"
            @dblclick="renamingId !== file.path && onDoubleClick(file)"
            @keydown="renamingId !== file.path && onKeydownItem($event, file)"
            @contextmenu="onContextMenu($event, file)"
          >
            <svg
              class="fp-item__icon"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path :d="fileIconPath(file.type)" />
            </svg>

            <!-- inline rename：渲染 input 替代 span -->
            <input
              v-if="renamingId === file.path"
              v-model="renameDraft"
              type="text"
              class="fp-item__rename-input"
              :data-fp-rename-input="file.path"
              @click.stop
              @dblclick.stop
              @keydown="onRenameKey($event, file)"
              @blur="commitRename(file)"
            />
            <span v-else class="fp-item__name" :title="file.name">{{ file.name }}</span>

            <span v-if="renamingId !== file.path" class="fp-item__time">
              {{ formatDate(file.modifiedTime) }}
            </span>
            <button
              v-if="renamingId !== file.path"
              type="button"
              class="fp-item__menu-trigger"
              :aria-label="`${file.name} 更多操作`"
              @click="toggleMenu(file.path, $event)"
            >
              <svg width="14" height="3" viewBox="0 0 24 4" fill="currentColor">
                <circle cx="3" cy="2" r="2" />
                <circle cx="12" cy="2" r="2" />
                <circle cx="21" cy="2" r="2" />
              </svg>
            </button>

            <!-- ⋯ 按钮触发：相对行内定位 -->
            <div
              v-if="openMenuId === file.path && menuTrigger === 'button'"
              class="fp-item__menu"
              @click.stop
            >
              <button type="button" class="fp-item__menu-btn" @click="onMenuAction('open', file)">
                在外部打开
              </button>
              <button type="button" class="fp-item__menu-btn" @click="onMenuAction('rename', file)">
                重命名
              </button>
              <button
                type="button"
                class="fp-item__menu-btn fp-item__menu-btn--danger"
                @click="onMenuAction('remove', file)"
              >
                删除
              </button>
            </div>
          </li>
        </ul>
      </section>
    </nav>

    <!-- 底部 footer -->
    <footer class="fp-sidebar__foot">
      <span class="fp-sidebar__count">{{ totalCount }} 个文件</span>
      <button
        type="button"
        class="fp-sidebar__refresh"
        title="刷新所有列表"
        @click="emit('refresh')"
      >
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
          <path d="M3 12a9 9 0 0 1 15.5-6.4L21 8" />
          <path d="M21 3v5h-5" />
          <path d="M21 12a9 9 0 0 1-15.5 6.4L3 16" />
          <path d="M3 21v-5h5" />
        </svg>
        刷新
      </button>
    </footer>

    <!-- 右边缘 resizer -->
    <div
      class="fp-sidebar__resizer"
      :class="{ 'is-active': isResizing }"
      title="拖动调整宽度（双击重置）"
      @mousedown="onResizeStart"
      @dblclick="onResizeDblClick"
    />

    <!-- 右键菜单：Teleport 内嵌于 <aside> 内，让 FpSidebar 保持单根组件
         （避免 multi-root 导致父组件 v-show / :style 等 directive 失效 +
         反复触发 Vue warn 拖累主线程） -->
    <Teleport to="body">
      <div
        v-if="openMenuId && menuTrigger === 'contextmenu'"
        class="fp-context-menu"
        :style="{ left: menuPos.x + 'px', top: menuPos.y + 'px' }"
        @click.stop
        @contextmenu.prevent
      >
        <button
          type="button"
          class="fp-context-menu__btn"
          @click="onMenuAction('open', findFileById(openMenuId))"
        >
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
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <path d="M15 3h6v6M10 14L21 3" />
          </svg>
          在外部打开
        </button>
        <button
          type="button"
          class="fp-context-menu__btn"
          @click="onMenuAction('rename', findFileById(openMenuId))"
        >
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
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z" />
          </svg>
          重命名
        </button>
        <div class="fp-context-menu__divider" />
        <button
          type="button"
          class="fp-context-menu__btn fp-context-menu__btn--danger"
          @click="onMenuAction('remove', findFileById(openMenuId))"
        >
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
            <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          </svg>
          删除
        </button>
      </div>
      <!-- 点击遮罩关闭 context menu -->
      <div
        v-if="openMenuId && menuTrigger === 'contextmenu'"
        class="fp-context-menu__backdrop"
        @click="closeMenu"
        @contextmenu.prevent="closeMenu"
      />
    </Teleport>
  </aside>
</template>

<style scoped>
/* ── 容器 ──────────────────────────── */
.fp-sidebar {
  position: relative;
  flex-shrink: 0;
  height: 100%; /* 占满 .fp-page 的 flex row 行高 */
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--gh-bg-1);
  border-right: 1px solid var(--gh-border-subtle);
  font-family: var(--gh-font-sans);
  overflow: hidden;
  min-width: 240px;
  max-width: 560px;
}

/* ── 顶部搜索 ──────────────────────── */
.fp-sidebar__head {
  padding: var(--gh-space-3);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}
.fp-sidebar__search {
  position: relative;
  display: flex;
  align-items: center;
  height: 32px;
  padding: 0 var(--gh-space-3);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
}
.fp-sidebar__search:focus-within {
  border-color: var(--gh-border-strong);
}
.fp-sidebar__search-icon {
  color: var(--gh-text-3);
  flex-shrink: 0;
  margin-right: var(--gh-space-2);
}
.fp-sidebar__search-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  outline: 0;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
}
.fp-sidebar__search-input::placeholder {
  color: var(--gh-text-4);
}
.fp-sidebar__search-clear {
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-3);
  cursor: pointer;
}
.fp-sidebar__search-clear:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-3);
}

/* ── accordion 主体 ──────────────────── */
.fp-sidebar__body {
  flex: 1;
  overflow-y: auto;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.fp-cat {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  border-bottom: 1px solid var(--gh-border-subtle);
}
/* 展开的 section 可以撑高（auto），让列表内容可见 */
.fp-cat.is-expanded {
  flex: 1 1 auto;
  min-height: 0;
}

/* 加大 header 视觉权重：44px + medium 字号 + 图标 */
.fp-cat__head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  width: 100%;
  height: 44px;
  padding: 0 var(--gh-space-4);
  background: transparent;
  border: 0;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-1);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.fp-cat__head:hover {
  background: var(--gh-bg-2);
}
.fp-cat.is-expanded .fp-cat__head {
  background: var(--gh-bg-2);
}
.fp-cat__chevron {
  color: var(--gh-text-3);
  flex-shrink: 0;
  transition: transform var(--gh-duration-fast) var(--gh-ease);
}
.fp-cat.is-expanded .fp-cat__chevron {
  transform: rotate(90deg);
  color: var(--gh-brand);
}
.fp-cat__icon {
  color: var(--gh-text-3);
  flex-shrink: 0;
}
.fp-cat.is-expanded .fp-cat__icon {
  color: var(--gh-brand);
}
.fp-cat__label {
  flex: 1;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fp-cat__count {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-normal);
  color: var(--gh-text-3);
  padding: 1px 6px;
  background: var(--gh-bg-3);
  border-radius: var(--gh-radius-sm);
  min-width: 22px;
  text-align: center;
}
.fp-cat.is-expanded .fp-cat__count {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
}
.fp-cat__loading {
  width: 8px;
  height: 8px;
  background: var(--gh-brand);
  border-radius: 50%;
  animation: fp-pulse 1.4s ease-in-out infinite;
}

@keyframes fp-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.3;
  }
}

.fp-cat__list {
  margin: 0;
  padding: var(--gh-space-1) 0 var(--gh-space-2);
  list-style: none;
  flex: 1;
  overflow-y: auto;
  min-height: 0;
  background: var(--gh-bg-1);
}
.fp-cat__empty {
  padding: var(--gh-space-3) var(--gh-space-6);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-4);
  text-align: center;
}

/* ── 文件项 ──────────────────────────── */
.fp-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  height: 30px;
  padding: 0 var(--gh-space-3) 0 var(--gh-space-6);
  color: var(--gh-text-2);
  cursor: pointer;
  outline: none;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.fp-item:hover {
  background: var(--gh-bg-2);
}
.fp-item:focus-visible {
  background: var(--gh-bg-2);
  box-shadow: inset 2px 0 0 var(--gh-brand);
}
.fp-item.is-active {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
}
.fp-item__icon {
  color: var(--gh-text-3);
  flex-shrink: 0;
}
.fp-item.is-active .fp-item__icon {
  color: var(--gh-brand);
}
.fp-item__name {
  flex: 1;
  min-width: 0;
  font-size: var(--gh-text-sm);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fp-item__time {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
  flex-shrink: 0;
}
.fp-item__menu-trigger {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-4);
  cursor: pointer;
  opacity: 0;
  transition:
    opacity var(--gh-duration-fast) var(--gh-ease),
    background var(--gh-duration-fast) var(--gh-ease);
}
.fp-item:hover .fp-item__menu-trigger,
.fp-item:focus-within .fp-item__menu-trigger {
  opacity: 1;
}
.fp-item__menu-trigger:hover {
  background: var(--gh-bg-3);
  color: var(--gh-text-1);
}

.fp-item__menu {
  position: absolute;
  top: 100%;
  right: var(--gh-space-3);
  z-index: var(--gh-z-dropdown);
  min-width: 140px;
  padding: var(--gh-space-1);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-md);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.fp-item__menu-btn {
  display: block;
  width: 100%;
  padding: var(--gh-space-2) var(--gh-space-3);
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  text-align: left;
  cursor: pointer;
}
.fp-item__menu-btn:hover {
  background: var(--gh-bg-2);
}
.fp-item__menu-btn--danger {
  color: var(--gh-error);
}
.fp-item__menu-btn--danger:hover {
  background: var(--gh-error-subtle);
}

/* ── inline rename input ──────────────── */
.fp-item.is-renaming {
  background: var(--gh-bg-2);
  cursor: text;
}
.fp-item__rename-input {
  flex: 1;
  min-width: 0;
  height: 22px;
  padding: 0 var(--gh-space-2);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-brand);
  border-radius: var(--gh-radius-sm);
  outline: none;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
}
.fp-item__rename-input:focus {
  box-shadow: 0 0 0 2px var(--gh-brand-subtle);
}

/* ── 右键 context menu（Teleport 到 body） ──────────── */
.fp-context-menu {
  position: fixed;
  z-index: var(--gh-z-modal);
  min-width: 160px;
  padding: var(--gh-space-1);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-lg);
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-family: var(--gh-font-sans);
}
.fp-context-menu__btn {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  width: 100%;
  padding: var(--gh-space-2) var(--gh-space-3);
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  text-align: left;
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.fp-context-menu__btn:hover {
  background: var(--gh-bg-2);
}
.fp-context-menu__btn--danger {
  color: var(--gh-error);
}
.fp-context-menu__btn--danger:hover {
  background: var(--gh-error-subtle);
}
.fp-context-menu__divider {
  height: 1px;
  background: var(--gh-border-subtle);
  margin: 2px 0;
}
.fp-context-menu__backdrop {
  position: fixed;
  inset: 0;
  z-index: calc(var(--gh-z-modal) - 1);
  background: transparent;
}

/* ── 底部 footer ──────────────────── */
.fp-sidebar__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--gh-space-2) var(--gh-space-3);
  border-top: 1px solid var(--gh-border-subtle);
  background: var(--gh-bg-1);
  flex-shrink: 0;
}
.fp-sidebar__count {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
}
.fp-sidebar__refresh {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  cursor: pointer;
  transition: border-color var(--gh-duration-fast) var(--gh-ease);
}
.fp-sidebar__refresh:hover {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

/* ── 右边缘 resizer ──────────────────── */
.fp-sidebar__resizer {
  position: absolute;
  top: 0;
  right: -2px; /* 把 hit-area 跨在 border 上 */
  width: 5px;
  height: 100%;
  cursor: col-resize;
  background: transparent;
  z-index: 10;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.fp-sidebar__resizer:hover,
.fp-sidebar__resizer.is-active {
  background: var(--gh-brand);
  opacity: 0.5;
}

@media (prefers-reduced-motion: reduce) {
  .fp-cat__chevron,
  .fp-cat__loading,
  .fp-item,
  .fp-item__menu-trigger,
  .fp-sidebar__resizer {
    transition: none;
    animation: none;
  }
}
</style>
