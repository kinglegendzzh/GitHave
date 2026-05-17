<script setup>
/**
 * 文件类型分布条（紧凑 + 展开同一组件）
 * spec-002 T28 实现。当前 stub。
 *
 * 紧凑模式：单条比例条 + 5 chip 图例
 * 展开模式：D3 饼图 + 详细列表
 * 用 grid-template-rows 过渡，无 DOM 重建。
 */
defineOptions({ name: 'SlFileTypeBar' })

defineProps({
  fileTypeStats: { type: Array, default: () => [] },
  show: { type: Boolean, default: true }
})

defineModel('expanded', { type: Boolean, default: false })
</script>

<template>
  <div v-if="show" class="sl-ftb sl-ftb--stub">
    <span class="sl-stub-hint">⚠ SlFileTypeBar stub — 待 T28 实现（紧凑 / 展开 切换）</span>
  </div>
</template>

<style scoped>
.sl-ftb--stub {
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-md);
  margin-bottom: var(--gh-space-2);
}
.sl-stub-hint {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
}
</style>
