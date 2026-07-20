<script setup>
/**
 * SlToolbar — 空间透镜 v2 顶部工具条
 *
 * spec-002 v2 C2 ship；v2.1 polish 把仓库下拉改为 autocomplete 输入框。
 *
 * 视觉：
 * ┌────────────────────────────────────────────────────────────────────┐
 * │ [🔍 输入或选仓库... ⌄]  [☐ 全量扫描]  [⚡深度扫描]                  │
 * │                                  [索引] [视窗] [流程] [报告]       │
 * │ ━━━━━━━━━━━━━━ 扫描中 src/core...  [取消]                          │ ← 仅扫描时
 * └────────────────────────────────────────────────────────────────────┘
 */
import { computed, ref, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

const { t } = useI18n()

defineOptions({ name: 'SlToolbar' })

const emit = defineEmits([
  'open-sheet' // kind: 'index' | 'finder' | 'architecture' | 'report'
])

const store = useSpaceLens()
const router = useRouter()

const progressPercent = computed(() => store.progress?.percent ?? 0)
const progressMessage = computed(() => store.progress?.message ?? '')

// —— Autocomplete 状态 ——
const inputValue = ref(store.repoPath || '')
const dropdownOpen = ref(false)
const highlightIdx = ref(-1)
const inputEl = ref(null)
const dropdownEl = ref(null)

// 当 store.repoPath 从外部变化（例如路由参数预填），同步到输入框
watch(
  () => store.repoPath,
  (v) => {
    if (v !== inputValue.value) inputValue.value = v || ''
  }
)

// v2.7: 搜索范围扩到 description + branch + repoUrl
const filteredRepos = computed(() => {
  const q = inputValue.value.trim().toLowerCase()
  if (!q) return store.repos
  return store.repos.filter((r) => {
    return (
      r.title?.toLowerCase().includes(q) ||
      r.value?.toLowerCase().includes(q) ||
      r.description?.toLowerCase().includes(q) ||
      r.branch?.toLowerCase().includes(q) ||
      r.repoUrl?.toLowerCase().includes(q)
    )
  })
})

function openDropdown() {
  dropdownOpen.value = true
  highlightIdx.value = -1
}

function closeDropdown() {
  // 延迟一帧，让 click 事件先触发
  setTimeout(() => {
    dropdownOpen.value = false
    highlightIdx.value = -1
  }, 150)
}

function onInputFocus() {
  openDropdown()
}

function onInput(e) {
  inputValue.value = e.target.value
  openDropdown()
  // 用户自由输入时，先把 store.repoPath 同步（允许任意路径，不限制必须从下拉选）
  store.repoPath = inputValue.value
}

function selectRepo(repo) {
  inputValue.value = repo.value
  store.repoPath = repo.value
  dropdownOpen.value = false
  inputEl.value?.blur()
}

function onKeydown(e) {
  if (!dropdownOpen.value) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    highlightIdx.value = Math.min(filteredRepos.value.length - 1, highlightIdx.value + 1)
    scrollToHighlighted()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    highlightIdx.value = Math.max(0, highlightIdx.value - 1)
    scrollToHighlighted()
  } else if (e.key === 'Enter') {
    if (highlightIdx.value >= 0 && filteredRepos.value[highlightIdx.value]) {
      selectRepo(filteredRepos.value[highlightIdx.value])
    } else if (store.canScan) {
      onScan()
    }
  } else if (e.key === 'Escape') {
    dropdownOpen.value = false
    inputEl.value?.blur()
  }
}

function scrollToHighlighted() {
  if (!dropdownEl.value) return
  nextTick(() => {
    const item = dropdownEl.value.children[highlightIdx.value]
    item?.scrollIntoView({ block: 'nearest' })
  })
}

function clearInput() {
  inputValue.value = ''
  store.repoPath = ''
  inputEl.value?.focus()
}

function onScan() {
  if (store.isScanning) return
  store.triggerScan({ fullScan: store.fullScan })
}

function onCancel() {
  store.cancelScan()
}

function onFullScanToggle(e) {
  store.fullScan = !!e.target.checked
}

function openKind(kind) {
  emit('open-sheet', kind)
  store.openSheet(kind)
}

// 代码视窗：直接跳转 finder，不弹 sheet（v1 同款行为）
function openFinder() {
  const targetPath = store.activeNode?.path || store.repoPath
  if (!targetPath) {
    store.showToast?.(t('subviews.sl.toolbar.needRepo'), 'warning', 1500)
    return
  }
  router.push({ name: 'finder', params: { localPath: targetPath } }).catch(() => {})
}
</script>

<template>
  <div class="sl-toolbar">
    <div class="sl-toolbar__row sl-toolbar__row--main">
      <!-- 仓库选择（autocomplete） -->
      <div class="sl-toolbar__field sl-toolbar__field--repo">
        <i class="mdi mdi-folder-search-outline sl-toolbar__field-icon" aria-hidden="true"></i>
        <input
          ref="inputEl"
          :value="inputValue"
          type="text"
          class="sl-toolbar__autocomplete-input"
          :placeholder="$t('subviews.sl.toolbar.searchPlaceholder')"
          :aria-label="$t('subviews.sl.toolbar.ariaPick')"
          autocomplete="off"
          spellcheck="false"
          @focus="onInputFocus"
          @blur="closeDropdown"
          @input="onInput"
          @keydown="onKeydown"
        />
        <button
          v-if="inputValue"
          type="button"
          class="sl-toolbar__autocomplete-clear"
          tabindex="-1"
          :aria-label="$t('subviews.sl.toolbar.clearAria')"
          @mousedown.prevent="clearInput"
        >
          <i class="mdi mdi-close-circle" aria-hidden="true"></i>
        </button>
        <i
          class="mdi mdi-chevron-down sl-toolbar__autocomplete-chevron"
          :class="{ 'sl-toolbar__autocomplete-chevron--open': dropdownOpen }"
          aria-hidden="true"
        ></i>

        <ul
          v-show="dropdownOpen && filteredRepos.length > 0"
          ref="dropdownEl"
          class="sl-toolbar__autocomplete-list"
          role="listbox"
        >
          <li
            v-for="(r, idx) in filteredRepos"
            :key="r.value + idx"
            class="sl-toolbar__autocomplete-item"
            :class="{ 'sl-toolbar__autocomplete-item--active': idx === highlightIdx }"
            role="option"
            :aria-selected="idx === highlightIdx"
            @mousedown.prevent="selectRepo(r)"
            @mouseenter="highlightIdx = idx"
          >
            <i
              class="mdi mdi-folder-outline sl-toolbar__autocomplete-folder"
              aria-hidden="true"
            ></i>
            <div class="sl-toolbar__autocomplete-main">
              <div class="sl-toolbar__autocomplete-line1">
                <span class="sl-toolbar__autocomplete-title">{{ r.title }}</span>
                <span v-if="r.branch" class="sl-toolbar__autocomplete-branch">
                  <i class="mdi mdi-source-branch" aria-hidden="true"></i>
                  {{ r.branch }}
                </span>
              </div>
              <div class="sl-toolbar__autocomplete-path">{{ r.value }}</div>
              <div v-if="r.description" class="sl-toolbar__autocomplete-desc">
                {{ r.description }}
              </div>
              <div v-else-if="r.repoUrl" class="sl-toolbar__autocomplete-url">
                <i class="mdi mdi-link-variant" aria-hidden="true"></i>{{ r.repoUrl }}
              </div>
            </div>
          </li>
        </ul>
        <div
          v-show="dropdownOpen && inputValue && filteredRepos.length === 0"
          class="sl-toolbar__autocomplete-empty"
        >
          {{ $t('subviews.sl.toolbar.noMatchRepo') }}
        </div>
      </div>

      <!-- 全量扫描 toggle -->
      <label class="sl-toolbar__toggle" :title="$t('subviews.sl.toolbar.fullScanTip')">
        <input
          type="checkbox"
          :checked="store.fullScan"
          :disabled="store.isScanning"
          @change="onFullScanToggle"
        />
        <span class="sl-toolbar__toggle-track">
          <span class="sl-toolbar__toggle-thumb"></span>
        </span>
        <span class="sl-toolbar__toggle-label">{{ $t('subviews.sl.toolbar.fullScanLabel') }}</span>
      </label>

      <!-- 主操作：扫描按钮文案保持原样不切 loading，扫描进度通过下方进度条体现 -->
      <button
        v-if="!store.lensData"
        type="button"
        class="sl-btn sl-btn--primary"
        :disabled="!store.canScan"
        @click="onScan"
      >
        <i class="mdi mdi-line-scan" aria-hidden="true"></i>
        <span>{{ $t('subviews.sl.toolbar.deepScan') }}</span>
      </button>

      <!-- 扫描完成后切换为 icon 按钮（强调 "再来一次" 的轻动作） -->
      <button
        v-else
        type="button"
        class="sl-toolbar__rescan"
        :disabled="store.isScanning"
        :title="store.isScanning ? $t('subviews.sl.toolbar.scanning') : $t('subviews.sl.toolbar.rescanTitle')"
        :aria-label="$t('subviews.sl.toolbar.rescanAria')"
        @click="onScan"
      >
        <i
          :class="['mdi', store.isScanning ? 'mdi-loading mdi-spin' : 'mdi-refresh']"
          aria-hidden="true"
        ></i>
      </button>

      <!-- 次操作组 -->
      <div class="sl-toolbar__secondary">
        <button type="button" class="sl-btn sl-btn--ghost" @click="openKind('index')">
          <i class="mdi mdi-database-plus" aria-hidden="true"></i><span>{{ $t('subviews.sl.toolbar.buildIndex') }}</span>
        </button>
        <button type="button" class="sl-btn sl-btn--ghost" @click="openFinder">
          <i class="mdi mdi-code-braces" aria-hidden="true"></i><span>{{ $t('subviews.sl.toolbar.openFinder') }}</span>
        </button>
        <button type="button" class="sl-btn sl-btn--ghost" @click="openKind('architecture')">
          <i class="mdi mdi-sitemap" aria-hidden="true"></i><span>{{ $t('subviews.sl.toolbar.flowChart') }}</span>
        </button>
        <button type="button" class="sl-btn sl-btn--ghost" @click="openKind('report')">
          <i class="mdi mdi-file-document-outline" aria-hidden="true"></i><span>{{ $t('subviews.sl.toolbar.report') }}</span>
        </button>
      </div>
    </div>

    <!-- 进度条 -->
    <div
      v-if="store.isScanning || store.progress"
      class="sl-toolbar__progress"
      :data-state="
        store.progress?.cancelling
          ? 'cancelling'
          : store.progress?.percent === 100
            ? 'done'
            : 'scanning'
      "
    >
      <div class="sl-toolbar__progress-bar" :style="{ width: `${progressPercent}%` }"></div>
      <div class="sl-toolbar__progress-row">
        <span class="sl-toolbar__progress-msg">{{ progressMessage }}</span>
        <button
          v-if="store.isScanning && !store.progress?.cancelling"
          type="button"
          class="sl-toolbar__progress-cancel"
          @click="onCancel"
        >
          {{ $t('subviews.sl.toolbar.cancel') }}
        </button>
        <span v-else-if="store.progress?.cancelling" class="sl-toolbar__progress-cancelling">
          <i class="mdi mdi-stop-circle" aria-hidden="true"></i> {{ $t('subviews.sl.toolbar.cancelling') }}
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sl-toolbar {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-2, 8px);
  padding: var(--gh-space-3, 12px) var(--gh-space-4, 16px);
  background-color: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.sl-toolbar__row--main {
  display: flex;
  align-items: center;
  gap: var(--gh-space-3, 12px);
  flex-wrap: wrap;
}

.sl-toolbar__field--repo {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 280px;
  flex: 1 1 360px;
  max-width: 520px;
}

.sl-toolbar__field-icon {
  position: absolute;
  left: 10px;
  color: var(--gh-text-3);
  font-size: 16px;
  pointer-events: none;
  z-index: 1;
}

.sl-toolbar__autocomplete-input {
  width: 100%;
  height: 36px;
  padding: 0 56px 0 32px;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  background-color: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  outline: none;
  transition:
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    box-shadow var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-toolbar__autocomplete-input:hover {
  border-color: var(--gh-border-strong);
}

.sl-toolbar__autocomplete-input:focus {
  border-color: var(--gh-brand);
  box-shadow: 0 0 0 3px var(--gh-brand-subtle);
}

.sl-toolbar__autocomplete-input::placeholder {
  color: var(--gh-text-4);
}

.sl-toolbar__autocomplete-clear {
  position: absolute;
  right: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  background: none;
  border: none;
  color: var(--gh-text-3);
  cursor: pointer;
  z-index: 2;
}

.sl-toolbar__autocomplete-clear:hover {
  color: var(--gh-text-1);
}

.sl-toolbar__autocomplete-chevron {
  position: absolute;
  right: 10px;
  color: var(--gh-text-3);
  font-size: 16px;
  pointer-events: none;
  transition: transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-toolbar__autocomplete-chevron--open {
  transform: rotate(180deg);
}

.sl-toolbar__autocomplete-list {
  position: absolute;
  top: 40px;
  left: 0;
  right: 0;
  z-index: 100;
  margin: 0;
  padding: 4px;
  list-style: none;
  max-height: 320px;
  overflow-y: auto;
  background-color: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
}

.sl-toolbar__autocomplete-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--gh-radius-sm, 4px);
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  cursor: pointer;
  user-select: none;
}

.sl-toolbar__autocomplete-item--active,
.sl-toolbar__autocomplete-item:hover {
  background-color: var(--gh-brand-subtle);
}

.sl-toolbar__autocomplete-folder {
  color: var(--gh-brand);
  font-size: 18px;
  margin-top: 1px;
  flex-shrink: 0;
}

.sl-toolbar__autocomplete-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sl-toolbar__autocomplete-line1 {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sl-toolbar__autocomplete-title {
  font-weight: var(--gh-weight-semibold, 600);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--gh-text-1);
}

.sl-toolbar__autocomplete-branch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 6px;
  font-size: var(--gh-text-xs, 11px);
  font-family: var(--gh-font-mono, monospace);
  color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
  border: 1px solid var(--gh-brand);
  border-radius: var(--gh-radius-sm, 4px);
  flex-shrink: 0;
}

.sl-toolbar__autocomplete-branch .mdi {
  font-size: 10px;
}

.sl-toolbar__autocomplete-path {
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-toolbar__autocomplete-desc {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.4;
}

.sl-toolbar__autocomplete-url {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-4);
}

.sl-toolbar__autocomplete-url .mdi {
  font-size: 10px;
}

.sl-toolbar__autocomplete-empty {
  position: absolute;
  top: 40px;
  left: 0;
  right: 0;
  z-index: 100;
  padding: 10px 12px;
  background-color: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  font-style: italic;
}

/* 全量扫描 toggle */
.sl-toolbar__toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
}

.sl-toolbar__toggle input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.sl-toolbar__toggle-track {
  position: relative;
  display: inline-block;
  width: 32px;
  height: 18px;
  background-color: var(--gh-bg-3);
  border-radius: 999px;
  transition: background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-toolbar__toggle-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  background-color: #fff;
  border-radius: 50%;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  transition: transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-toolbar__toggle input:checked + .sl-toolbar__toggle-track {
  background-color: var(--gh-brand);
}

.sl-toolbar__toggle input:checked + .sl-toolbar__toggle-track .sl-toolbar__toggle-thumb {
  transform: translateX(14px);
}

.sl-toolbar__toggle-label {
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-2);
}

/* 按钮通用 */
.sl-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
  border-radius: var(--gh-radius-md, 8px);
  cursor: pointer;
  border: 1px solid transparent;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.sl-btn:not(:disabled):active {
  transform: translateY(1px);
}

.sl-btn .mdi {
  font-size: 16px;
}

/* 主操作 */
.sl-btn--primary {
  background-color: var(--gh-brand);
  color: #fff;
  border-color: var(--gh-brand);
}

.sl-btn--primary:not(:disabled):hover {
  background-color: var(--gh-brand-hover);
  border-color: var(--gh-brand-hover);
}

/* Rescan icon 按钮 */
.sl-toolbar__rescan {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  color: var(--gh-text-2);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-toolbar__rescan:hover {
  background-color: var(--gh-brand-subtle);
  border-color: var(--gh-brand);
  color: var(--gh-brand);
}

.sl-toolbar__rescan .mdi {
  font-size: 18px;
}

/* 次操作 ghost */
.sl-btn--ghost {
  background-color: transparent;
  color: var(--gh-text-2);
  border-color: var(--gh-border);
}

.sl-btn--ghost:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
  border-color: var(--gh-border-strong);
}

.sl-toolbar__secondary {
  display: inline-flex;
  gap: 6px;
  margin-left: auto;
  flex-wrap: wrap;
}

/* 进度条 */
.sl-toolbar__progress {
  position: relative;
  padding-top: 4px;
}

.sl-toolbar__progress-bar {
  height: 2px;
  background-color: var(--gh-brand);
  border-radius: 1px;
  transition:
    width var(--gh-duration-normal, 200ms) var(--gh-ease, ease),
    background-color 200ms ease;
}

.sl-toolbar__progress[data-state='cancelling'] .sl-toolbar__progress-bar {
  background-color: var(--gh-warning);
}

.sl-toolbar__progress[data-state='done'] .sl-toolbar__progress-bar {
  background-color: var(--gh-success);
}

.sl-toolbar__progress-cancelling {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 12px;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-warning);
  font-weight: var(--gh-weight-medium, 500);
}

.sl-toolbar__progress-cancelling .mdi {
  font-size: 14px;
}

.sl-toolbar__progress-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4px;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-toolbar__progress-msg {
  font-family: var(--gh-font-mono, monospace);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-toolbar__progress-cancel {
  margin-left: 12px;
  height: 22px;
  padding: 0 10px;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm, 4px);
  cursor: pointer;
}

.sl-toolbar__progress-cancel:hover {
  color: var(--gh-error);
  border-color: var(--gh-error);
}
</style>
