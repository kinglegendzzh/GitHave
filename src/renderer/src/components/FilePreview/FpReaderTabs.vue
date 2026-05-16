<script setup>
/**
 * Reader 顶部 tab 条 + 右侧工具按钮（全屏 / TOC）
 * spec-003 T08 实现。VS Code 风格。
 */
import { computed } from 'vue'

defineOptions({ name: 'FpReaderTabs' })

const props = defineProps({
  tabs: { type: Array, default: () => [] },
  activeTabId: { type: String, default: null },
  isFullscreen: { type: Boolean, default: false },
  hasToc: { type: Boolean, default: false },
  tocOpen: { type: Boolean, default: false }
})

const emit = defineEmits([
  'update:activeTabId',
  'close-tab',
  'pin-tab',
  'toggle-fullscreen',
  'toggle-toc'
])

function fileIconPath(type) {
  if (['png', 'jpg', 'jpeg'].includes(type)) {
    return 'M3 16l5-5 2 2 5-5 6 6M21 8a3 3 0 1 0-6 0 3 3 0 0 0 6 0z'
  }
  if (type === 'csv') return 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18'
  return 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6'
}

function onTabClick(id) {
  emit('update:activeTabId', id)
}

function onTabDblClick(id) {
  emit('pin-tab', id)
}

function onTabClose(id, e) {
  e.stopPropagation()
  emit('close-tab', id)
}

const hasTabs = computed(() => props.tabs.length > 0)
</script>

<template>
  <div class="fp-tabs">
    <!-- tab 列表（横向滚动） -->
    <div class="fp-tabs__list" role="tablist">
      <div
        v-for="tab in tabs"
        :key="tab.id"
        class="fp-tab"
        :class="{
          'is-active': tab.id === activeTabId,
          'is-preview': tab.isPreview
        }"
        role="tab"
        :aria-selected="tab.id === activeTabId"
        :title="tab.file?.path"
        @click="onTabClick(tab.id)"
        @dblclick="onTabDblClick(tab.id)"
      >
        <svg
          class="fp-tab__icon"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path :d="fileIconPath(tab.file?.type)" />
        </svg>
        <span class="fp-tab__name">{{ tab.file?.name || '未命名' }}</span>
        <button
          type="button"
          class="fp-tab__close"
          aria-label="关闭 tab"
          @click="onTabClose(tab.id, $event)"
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

    <!-- 右侧工具按钮组 -->
    <div class="fp-tabs__tools">
      <button
        v-if="hasToc"
        type="button"
        class="fp-tabs__tool-btn"
        :class="{ 'is-active': tocOpen }"
        :title="'TOC 目录'"
        @click="emit('toggle-toc')"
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
          <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
        </svg>
        TOC
      </button>
      <button
        v-if="hasTabs"
        type="button"
        class="fp-tabs__tool-btn"
        :class="{ 'is-active': isFullscreen }"
        :title="isFullscreen ? '退出全屏 (Esc)' : '全屏 (Cmd/Ctrl+\\)'"
        @click="emit('toggle-fullscreen')"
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
    </div>
  </div>
</template>

<style scoped>
.fp-tabs {
  display: flex;
  align-items: center;
  height: 36px;
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}

.fp-tabs__list {
  flex: 1;
  display: flex;
  align-items: stretch;
  overflow-x: auto;
  overflow-y: hidden;
  height: 100%;
  scrollbar-width: thin;
}
.fp-tabs__list::-webkit-scrollbar {
  height: 4px;
}
.fp-tabs__list::-webkit-scrollbar-thumb {
  background: var(--gh-border);
  border-radius: 2px;
}

/* ── Tab ────────────────────────── */
.fp-tab {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  height: 100%;
  padding: 0 var(--gh-space-3);
  max-width: 200px;
  min-width: 0;
  background: var(--gh-bg-1);
  color: var(--gh-text-3);
  cursor: pointer;
  border-right: 1px solid var(--gh-border-subtle);
  transition:
    background var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}
.fp-tab:hover {
  background: var(--gh-bg-2);
  color: var(--gh-text-2);
}
.fp-tab.is-active {
  background: var(--gh-bg-0);
  color: var(--gh-text-1);
}
.fp-tab.is-active::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--gh-brand);
}

.fp-tab__icon {
  color: var(--gh-text-3);
  flex-shrink: 0;
}
.fp-tab.is-active .fp-tab__icon {
  color: var(--gh-brand);
}

.fp-tab__name {
  flex: 1;
  font-size: var(--gh-text-xs);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fp-tab.is-preview .fp-tab__name {
  font-style: italic;
}

.fp-tab__close {
  width: 18px;
  height: 18px;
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
.fp-tab:hover .fp-tab__close,
.fp-tab.is-active .fp-tab__close {
  opacity: 1;
}
.fp-tab__close:hover {
  background: var(--gh-bg-3);
  color: var(--gh-text-1);
}

/* ── 右侧工具 ──────────────────── */
.fp-tabs__tools {
  display: flex;
  align-items: center;
  gap: var(--gh-space-1);
  padding: 0 var(--gh-space-3);
  flex-shrink: 0;
  border-left: 1px solid var(--gh-border-subtle);
}

.fp-tabs__tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 var(--gh-space-2);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    color var(--gh-duration-fast) var(--gh-ease),
    background var(--gh-duration-fast) var(--gh-ease),
    border-color var(--gh-duration-fast) var(--gh-ease);
}
.fp-tabs__tool-btn:hover {
  background: var(--gh-bg-2);
  color: var(--gh-text-1);
}
.fp-tabs__tool-btn.is-active {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
}

@media (prefers-reduced-motion: reduce) {
  .fp-tab,
  .fp-tab__close,
  .fp-tabs__tool-btn {
    transition: none;
  }
}
</style>
