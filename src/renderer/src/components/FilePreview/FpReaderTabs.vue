<script setup>
/**
 * Reader 顶部 tab 条（VS Code 风格）
 * spec-003 T08 实现。当前 stub。
 */
defineOptions({ name: 'FpReaderTabs' })

defineProps({
  tabs: { type: Array, default: () => [] },
  activeTabId: { type: String, default: null },
  isFullscreen: { type: Boolean, default: false },
  hasToc: { type: Boolean, default: false },
  tocOpen: { type: Boolean, default: false }
})

defineEmits(['update:activeTabId', 'close-tab', 'pin-tab', 'toggle-fullscreen', 'toggle-toc'])
</script>

<template>
  <div class="fp-tabs fp-tabs--stub">
    <span class="fp-stub-hint">⚠ FpReaderTabs stub — 待 T08 实现</span>
  </div>
</template>

<style scoped>
.fp-tabs--stub {
  height: 32px;
  padding: 0 var(--gh-space-3);
  background: var(--gh-warning-subtle);
  border-bottom: 1px dashed var(--gh-warning);
  display: flex;
  align-items: center;
}
.fp-stub-hint {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
}
</style>
