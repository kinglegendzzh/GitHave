<script setup>
/**
 * Reader 路由壳：按 file.type 分发到具体子 reader
 * spec-003 T09 实现。当前 stub。
 */
defineOptions({ name: 'FpReader' })

defineProps({
  tab: { type: Object, default: null }, // ReaderTab | null
  fileContent: { default: null },
  loading: { type: Boolean, default: false },
  // md 相关
  displayedMarkdown: { type: String, default: '' },
  mdLoading: { type: Boolean, default: false },
  mdSearchText: { type: String, default: '' },
  mdSearchResults: { type: Array, default: () => [] },
  mdCurrentSearchIndex: { type: Number, default: 0 },
  mdCurrentChunk: { type: Number, default: 0 },
  mdTotalChunks: { type: Number, default: 0 },
  isLargeFile: { type: Boolean, default: false },
  // csv
  csvHeaders: { type: Array, default: () => [] },
  csvData: { type: Array, default: () => [] }
})

defineEmits([
  'open-external',
  'rename',
  'remove',
  'update:mdSearchText',
  'md-search-next',
  'md-search-prev',
  'update:mdCurrentChunk',
  'toc-extracted', // 子 reader 抽出 TOC 后通知
  'toc-active' // scroll-spy 当前章节变化
])
</script>

<template>
  <div class="fp-reader fp-reader--stub">
    <span class="fp-stub-hint">⚠ FpReader stub — 待 T09 实现</span>
  </div>
</template>

<style scoped>
.fp-reader--stub {
  flex: 1;
  padding: var(--gh-space-8);
  background: var(--gh-warning-subtle);
  display: flex;
  align-items: center;
  justify-content: center;
}
.fp-stub-hint {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
}
</style>
