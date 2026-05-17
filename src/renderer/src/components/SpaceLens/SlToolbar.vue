<script setup>
/**
 * 空间透镜顶部工具条
 * spec-002 T26 实现。当前 stub。
 *
 * 视觉：仓库下拉 + 全量扫描 toggle + [⚡深度扫描] 主按钮 +
 *      [索引][视窗][流程][报告] 4 ghost 次操作 + 进度条（扫描中）
 */
defineOptions({ name: 'SlToolbar' })

defineProps({
  repos: { type: Array, default: () => [] },
  selected: { type: Object, default: null },
  fullScan: { type: Boolean, default: false },
  scanning: { type: Boolean, default: false },
  progress: { type: Object, default: null }
})

defineEmits([
  'update:selected',
  'update:fullScan',
  'scan',
  'cancel-scan',
  'open-sheet' // kind: 'index' | 'finder' | 'architecture' | 'report'
])
</script>

<template>
  <div class="sl-toolbar sl-toolbar--stub">
    <span class="sl-stub-hint">⚠ SlToolbar stub — 待 T26 实现</span>
  </div>
</template>

<style scoped>
.sl-toolbar--stub {
  padding: var(--gh-space-3) var(--gh-space-4);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-md);
  margin-bottom: var(--gh-space-3);
}
.sl-stub-hint {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
}
</style>
