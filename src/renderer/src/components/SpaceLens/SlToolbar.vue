<script setup>
/**
 * SlToolbar — 空间透镜 v2 顶部工具条
 *
 * spec-002 v2 C2 ship。
 *
 * 视觉布局：
 * ┌────────────────────────────────────────────────────────────────────┐
 * │ [🔍 仓库 ▾]  [☐ 全量扫描]   [⚡深度扫描]                            │
 * │                                  [索引] [视窗] [流程] [报告]       │
 * │ ━━━━━━━━━━━━━━ 扫描中 src/core...  [取消]                          │ ← 仅扫描时
 * └────────────────────────────────────────────────────────────────────┘
 *
 * 状态来源：唯一从 useSpaceLens() composable。组件不持有业务 state，
 * 不接受 props 描述业务（铁律 2）。
 */
import { computed } from 'vue'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

defineOptions({ name: 'SlToolbar' })

const emit = defineEmits([
  'open-sheet' // kind: 'index' | 'finder' | 'architecture' | 'report'
])

const store = useSpaceLens()

const progressPercent = computed(() => store.progress?.percent ?? 0)
const progressMessage = computed(() => store.progress?.message ?? '')

function onScan() {
  if (store.isScanning) return
  store.triggerScan({ fullScan: store.fullScan })
}

function onCancel() {
  store.cancelScan()
}

function onRepoChange(e) {
  store.repoPath = e.target.value
}

function onFullScanToggle(e) {
  store.fullScan = !!e.target.checked
}

function openKind(kind) {
  emit('open-sheet', kind)
  store.openSheet(kind)
}
</script>

<template>
  <div class="sl-toolbar">
    <div class="sl-toolbar__row sl-toolbar__row--main">
      <!-- 仓库选择 -->
      <div class="sl-toolbar__field sl-toolbar__field--repo">
        <i class="mdi mdi-folder-search-outline sl-toolbar__field-icon" aria-hidden="true"></i>
        <select
          v-model="store.repoPath"
          class="sl-toolbar__select"
          aria-label="选择代码仓库"
          @change="onRepoChange"
        >
          <option value="" disabled>选择代码仓库...</option>
          <option v-for="r in store.repos" :key="r.value" :value="r.value">
            {{ r.title }} <template v-if="r.title !== r.value">— {{ r.value }}</template>
          </option>
        </select>
      </div>

      <!-- 全量扫描 toggle -->
      <label class="sl-toolbar__toggle" :title="'勾选获取全量文件类型分布（耗时较长）'">
        <input
          type="checkbox"
          :checked="store.fullScan"
          :disabled="store.isScanning"
          @change="onFullScanToggle"
        />
        <span class="sl-toolbar__toggle-track">
          <span class="sl-toolbar__toggle-thumb"></span>
        </span>
        <span class="sl-toolbar__toggle-label">全量扫描</span>
      </label>

      <!-- 主操作 -->
      <button
        type="button"
        class="sl-btn sl-btn--primary"
        :disabled="!store.canScan"
        @click="onScan"
      >
        <i class="mdi mdi-line-scan" aria-hidden="true"></i>
        <span>{{ store.isScanning ? '扫描中…' : '深度扫描' }}</span>
      </button>

      <!-- 次操作组 -->
      <div class="sl-toolbar__secondary">
        <button type="button" class="sl-btn sl-btn--ghost" @click="openKind('index')">
          <i class="mdi mdi-database-plus" aria-hidden="true"></i><span>构建索引</span>
        </button>
        <button type="button" class="sl-btn sl-btn--ghost" @click="openKind('finder')">
          <i class="mdi mdi-code-braces" aria-hidden="true"></i><span>代码视窗</span>
        </button>
        <button type="button" class="sl-btn sl-btn--ghost" @click="openKind('architecture')">
          <i class="mdi mdi-sitemap" aria-hidden="true"></i><span>流程图</span>
        </button>
        <button type="button" class="sl-btn sl-btn--ghost" @click="openKind('report')">
          <i class="mdi mdi-file-document-outline" aria-hidden="true"></i><span>分析报告</span>
        </button>
      </div>
    </div>

    <!-- 进度条 -->
    <div v-if="store.isScanning || store.progress" class="sl-toolbar__progress">
      <div class="sl-toolbar__progress-bar" :style="{ width: `${progressPercent}%` }"></div>
      <div class="sl-toolbar__progress-row">
        <span class="sl-toolbar__progress-msg">{{ progressMessage }}</span>
        <button
          v-if="store.isScanning"
          type="button"
          class="sl-toolbar__progress-cancel"
          @click="onCancel"
        >
          取消
        </button>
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
  flex: 1 1 320px;
  max-width: 480px;
}

.sl-toolbar__field-icon {
  position: absolute;
  left: 10px;
  color: var(--gh-text-3);
  font-size: 16px;
  pointer-events: none;
}

.sl-toolbar__select {
  width: 100%;
  height: 36px;
  padding: 0 12px 0 32px;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  background-color: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  appearance: none;
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-toolbar__select:hover {
  border-color: var(--gh-border-strong);
  background-color: var(--gh-bg-1);
}

.sl-toolbar__select:focus {
  outline: none;
  border-color: var(--gh-brand);
  box-shadow: 0 0 0 3px var(--gh-brand-subtle);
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
  transition: width var(--gh-duration-normal, 200ms) var(--gh-ease, ease);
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
