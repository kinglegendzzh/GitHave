<script setup>
/**
 * 文件枢纽左栏：搜索 + 6 类 accordion
 * spec-003 T06 实现。当前 stub。
 */
defineOptions({ name: 'FpSidebar' })

defineProps({
  categorizedFiles: { type: Object, default: () => ({}) },
  expandedCategories: { type: Array, default: () => [] },
  activeFile: { type: Object, default: null },
  searchQuery: { type: String, default: '' },
  loading: { type: Object, default: () => ({}) },
  selectedFileTypes: { type: Array, default: () => [] },
  availableFileTypes: { type: Array, default: () => [] }
})

defineEmits([
  'update:searchQuery',
  'update:selectedFileTypes',
  'category-toggle',
  'preview-file',
  'pin-file',
  'rename-file',
  'remove-file',
  'open-external',
  'refresh'
])
</script>

<template>
  <aside class="fp-sidebar fp-sidebar--stub">
    <span class="fp-stub-hint">⚠ FpSidebar stub — 待 T06 实现</span>
  </aside>
</template>

<style scoped>
.fp-sidebar--stub {
  width: 320px;
  flex-shrink: 0;
  padding: var(--gh-space-4);
  background: var(--gh-warning-subtle);
  border-right: 1px dashed var(--gh-warning);
}
.fp-stub-hint {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
}
</style>
