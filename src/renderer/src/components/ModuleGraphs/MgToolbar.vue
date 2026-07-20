<script setup>
/**
 * 脉络感知顶部工具条
 * spec-001 T06 实现。
 *
 * 视觉锚：fb-dash-header（FileBrowser）+ qs-* 命名风格（QuickStartTimeline）
 *
 * 上行：仓库下拉 + 状态徽标 + 操作按钮组（刷新 / 生成分析 / 清除 / 帮助）
 * 下行：分析进度条（仅 analyzing 时显示）
 */
import { ref, computed, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'

defineOptions({ name: 'MgToolbar' })

const props = defineProps({
  repos: { type: Array, default: () => [] }, // [{ title, value }]
  selected: { type: Object, default: null }, // { title, value } | null
  loading: { type: Boolean, default: false }, // 刷新中
  updating: { type: Boolean, default: false }, // 分析任务排队中
  progress: { type: Object, default: null }, // { show, percent, completed, total, status, stopLoading }
  helpText: {
    type: String,
    default: ''
  }
})

const { t } = useI18n()
const effectiveHelpText = computed(() => props.helpText || t('subviews.mg.toolbar.indexHint'))

const emit = defineEmits([
  'update:selected',
  'refresh',
  'analyze',
  'clear',
  'cancel-analysis',
  'jump-to-scan',
  'load-repos'
])

// ── 下拉状态 ─────────────────────────────────────────
const dropdownOpen = ref(false)
const query = ref('')
const inputEl = ref(null)
const wrapperEl = ref(null)

const filteredRepos = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return props.repos
  return props.repos.filter(
    (r) => r.title?.toLowerCase().includes(q) || r.value?.toLowerCase().includes(q)
  )
})

const displayValue = computed(() => {
  if (dropdownOpen.value) return query.value
  return props.selected?.title || ''
})

function openDropdown() {
  emit('load-repos')
  dropdownOpen.value = true
  nextTick(() => inputEl.value?.focus())
}

function closeDropdown() {
  dropdownOpen.value = false
  query.value = ''
}

function selectRepo(repo) {
  emit('update:selected', repo)
  closeDropdown()
}

function clearSelection() {
  emit('update:selected', null)
}

function onInputBlur() {
  // 延迟关闭以便点击 item 能命中
  setTimeout(() => {
    if (!wrapperEl.value?.contains(document.activeElement)) closeDropdown()
  }, 120)
}

// 点击外部关闭
function onDocClick(e) {
  if (!wrapperEl.value?.contains(e.target)) closeDropdown()
}

watch(dropdownOpen, (open) => {
  if (open) document.addEventListener('mousedown', onDocClick)
  else document.removeEventListener('mousedown', onDocClick)
})

// ── 状态徽标 ─────────────────────────────────────────
const statusLabel = computed(() => {
  if (!props.selected) return null
  const p = props.progress
  if (p?.show) return { kind: 'running', text: `${p.completed}/${p.total}` }
  return null
})
</script>

<template>
  <div ref="wrapperEl" class="mg-toolbar">
    <!-- 上行：选择 + 状态 + 操作 -->
    <div class="mg-toolbar__row">
      <!-- 仓库下拉 -->
      <div class="mg-toolbar__dropdown" :class="{ 'is-open': dropdownOpen }">
        <button v-if="!dropdownOpen" type="button" class="mg-toolbar__select" @click="openDropdown">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M3 7l9-4 9 4M3 7v10l9 4 9-4V7M3 7l9 4 9-4M12 11v10" />
          </svg>
          <span class="mg-toolbar__select-text">{{ displayValue || $t('subviews.mg.toolbar.pickRepoFallback') }}</span>
          <svg
            class="mg-toolbar__chevron"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <input
          v-else
          ref="inputEl"
          v-model="query"
          type="text"
          class="mg-toolbar__input"
          :placeholder="$t('subviews.mg.toolbar.pathPlaceholder')"
          @blur="onInputBlur"
          @keydown.esc="closeDropdown"
        />
        <button
          v-if="selected && !dropdownOpen"
          type="button"
          class="mg-toolbar__clear"
          :title="$t('subviews.mg.toolbar.clearSelectionTitle')"
          @click.stop="clearSelection"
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
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>

        <ul v-if="dropdownOpen && filteredRepos.length" class="mg-toolbar__menu" role="listbox">
          <li
            v-for="repo in filteredRepos"
            :key="repo.value"
            class="mg-toolbar__option"
            :class="{ 'is-selected': repo.value === selected?.value }"
            role="option"
            @mousedown.prevent="selectRepo(repo)"
          >
            <span class="mg-toolbar__option-title">{{ repo.title }}</span>
            <span class="mg-toolbar__option-path">{{ repo.value }}</span>
          </li>
        </ul>
        <div
          v-else-if="dropdownOpen && !filteredRepos.length"
          class="mg-toolbar__menu mg-toolbar__menu--empty"
        >
          <span>{{ $t('subviews.mg.toolbar.noMatchingRepo') }}</span>
        </div>
      </div>

      <!-- 状态徽标 -->
      <span
        v-if="statusLabel"
        class="mg-toolbar__badge"
        :class="`mg-toolbar__badge--${statusLabel.kind}`"
      >
        <span class="mg-toolbar__badge-dot" />
        {{ statusLabel.text }}
      </span>

      <span class="mg-toolbar__spacer" />

      <!-- 操作按钮组 -->
      <button
        type="button"
        class="mg-toolbar__btn"
        :disabled="loading || !selected"
        @click="$emit('refresh')"
      >
        <svg
          width="14"
          height="14"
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
        {{ $t('subviews.mg.toolbar.refresh') }}
      </button>

      <button
        type="button"
        class="mg-toolbar__btn mg-toolbar__btn--primary"
        :disabled="updating || !selected"
        @click="$emit('analyze')"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 2l2.4 7.4H22l-6.2 4.6 2.4 7.4L12 16.8l-6.2 4.6 2.4-7.4L2 9.4h7.6z" />
        </svg>
        {{ updating ? $t('subviews.mg.toolbar.analyzing') : $t('subviews.mg.toolbar.analyze') }}
      </button>

      <button
        type="button"
        class="mg-toolbar__btn mg-toolbar__btn--danger"
        :disabled="updating || !selected"
        @click="$emit('clear')"
      >
        <svg
          width="14"
          height="14"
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
        {{ $t('subviews.mg.toolbar.clearAnalysis') }}
      </button>

      <button
        type="button"
        class="mg-toolbar__help"
        :title="effectiveHelpText"
        @click="$emit('jump-to-scan')"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      </button>
    </div>

    <!-- 下行：分析进度（仅显示中） -->
    <div v-if="progress?.show" class="mg-toolbar__progress">
      <div class="mg-toolbar__progress-bar" :style="{ '--pct': progress.percent + '%' }">
        <span class="mg-toolbar__progress-fill" />
      </div>
      <span class="mg-toolbar__progress-text">
        {{ $t('subviews.mg.toolbar.analysisProgress', { completed: progress.completed, total: progress.total }) }}
        <span
          v-if="progress.status === 'running'"
          class="mg-toolbar__progress-spin"
          aria-hidden="true"
        />
      </span>
      <button
        type="button"
        class="mg-toolbar__btn mg-toolbar__btn--ghost-danger"
        :disabled="progress.stopLoading"
        @click="$emit('cancel-analysis')"
      >
        {{ $t('subviews.mg.toolbar.stopAnalysis') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* ── 容器 ────────────────────────────────────────── */
.mg-toolbar {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-2);
  padding: var(--gh-space-3) var(--gh-space-4);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-lg);
  margin-bottom: var(--gh-space-3);
}

.mg-toolbar__row {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  min-height: 32px;
}

.mg-toolbar__spacer {
  flex: 1;
}

/* ── 仓库下拉 ────────────────────────────────────── */
.mg-toolbar__dropdown {
  position: relative;
  min-width: 320px;
  max-width: 480px;
}

.mg-toolbar__select,
.mg-toolbar__input {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  width: 100%;
  height: 32px;
  padding: 0 var(--gh-space-3);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  cursor: pointer;
  transition: border-color var(--gh-duration-fast) var(--gh-ease);
}

.mg-toolbar__input {
  cursor: text;
  outline: none;
}

.mg-toolbar__select:hover,
.mg-toolbar__input:focus {
  border-color: var(--gh-border-strong);
}

.mg-toolbar__select-text {
  flex: 1;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: v-bind('selected ? "var(--gh-text-1)" : "var(--gh-text-4)"');
}

.mg-toolbar__chevron {
  color: var(--gh-text-3);
  flex-shrink: 0;
}

.mg-toolbar__clear {
  position: absolute;
  top: 50%;
  right: 28px;
  transform: translateY(-50%);
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  color: var(--gh-text-3);
  cursor: pointer;
  border-radius: var(--gh-radius-sm);
}
.mg-toolbar__clear:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-3);
}

.mg-toolbar__menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 320px;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: var(--gh-space-1);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-md);
  z-index: var(--gh-z-dropdown);
}

.mg-toolbar__menu--empty {
  padding: var(--gh-space-3);
  text-align: center;
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
}

.mg-toolbar__option {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--gh-space-2) var(--gh-space-3);
  border-radius: var(--gh-radius-sm);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}

.mg-toolbar__option:hover {
  background: var(--gh-bg-2);
}

.mg-toolbar__option.is-selected {
  background: var(--gh-brand-subtle);
}

.mg-toolbar__option-title {
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-1);
}

.mg-toolbar__option-path {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── 状态徽标 ────────────────────────────────────── */
.mg-toolbar__badge {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  padding: 2px var(--gh-space-2);
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  border-radius: var(--gh-radius-full);
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
}

.mg-toolbar__badge--running {
  background: var(--gh-warning-subtle);
  color: var(--gh-warning);
}

.mg-toolbar__badge-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: mg-toolbar-pulse 1.4s ease-in-out infinite;
}

@keyframes mg-toolbar-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
}

/* ── 操作按钮 ────────────────────────────────────── */
.mg-toolbar__btn {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  height: 32px;
  padding: 0 var(--gh-space-3);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  cursor: pointer;
  white-space: nowrap;
  transition:
    border-color var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease),
    background var(--gh-duration-fast) var(--gh-ease);
}

.mg-toolbar__btn:hover:not(:disabled) {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

.mg-toolbar__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.mg-toolbar__btn--primary {
  border-color: var(--gh-brand);
  color: var(--gh-brand);
}

.mg-toolbar__btn--primary:hover:not(:disabled) {
  background: var(--gh-brand-subtle);
  border-color: var(--gh-brand);
}

.mg-toolbar__btn--danger {
  border-color: var(--gh-error);
  color: var(--gh-error);
}

.mg-toolbar__btn--danger:hover:not(:disabled) {
  background: var(--gh-error-subtle);
  border-color: var(--gh-error);
}

.mg-toolbar__btn--ghost-danger {
  height: 24px;
  padding: 0 var(--gh-space-2);
  font-size: var(--gh-text-xs);
  color: var(--gh-error);
  border-color: var(--gh-error-subtle);
}
.mg-toolbar__btn--ghost-danger:hover:not(:disabled) {
  background: var(--gh-error-subtle);
}

.mg-toolbar__help {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  background: none;
  border: none;
  color: var(--gh-text-4);
  cursor: pointer;
  transition: color var(--gh-duration-fast) var(--gh-ease);
}
.mg-toolbar__help:hover {
  color: var(--gh-text-2);
}

/* ── 进度行 ──────────────────────────────────────── */
.mg-toolbar__progress {
  display: flex;
  align-items: center;
  gap: var(--gh-space-3);
  padding-top: var(--gh-space-1);
  border-top: 1px solid var(--gh-border-subtle);
}

.mg-toolbar__progress-bar {
  flex: 1;
  height: 4px;
  background: var(--gh-brand-subtle);
  border-radius: var(--gh-radius-full);
  overflow: hidden;
  --pct: 0%;
}

.mg-toolbar__progress-fill {
  display: block;
  width: var(--pct);
  height: 100%;
  background: var(--gh-brand);
  transition: width var(--gh-duration-slow) var(--gh-ease);
}

.mg-toolbar__progress-text {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  white-space: nowrap;
}

.mg-toolbar__progress-spin {
  width: 10px;
  height: 10px;
  border: 1.5px solid var(--gh-brand-subtle);
  border-top-color: var(--gh-brand);
  border-radius: 50%;
  animation: mg-toolbar-spin 0.9s linear infinite;
}

@keyframes mg-toolbar-spin {
  to {
    transform: rotate(360deg);
  }
}

/* 减少动效偏好 */
@media (prefers-reduced-motion: reduce) {
  .mg-toolbar__badge-dot,
  .mg-toolbar__progress-spin {
    animation: none;
  }
  .mg-toolbar__progress-fill {
    transition: none;
  }
}
</style>
