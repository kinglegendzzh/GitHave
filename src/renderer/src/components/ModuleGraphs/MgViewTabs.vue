<script setup>
/**
 * 脉络感知 4 视图切换容器
 * spec-001 T08-T10 落地。当前为 stub，仅暴露 props/emits 契约。
 */
defineOptions({ name: 'MgViewTabs' })

defineProps({
  active: { type: String, default: 'network' }, // network | flat | hierarchical | sunburst
  graphData: { type: Object, default: () => ({}) },
  flatData: { type: Array, default: () => [] },
  nodeThreshold: { type: Number, default: 3000 },
  maxNodes: { type: Number, default: 3000 },
  loading: { type: Boolean, default: false }
})

defineEmits(['update:active', 'update:nodeThreshold', 'select-node', 'open-quick-nav'])
</script>

<template>
  <div class="mg-view-tabs mg-view-tabs--stub">
    <span class="mg-view-tabs__hint">⚠ MgViewTabs stub — 待 T08-T10 实现</span>
  </div>
</template>

<style scoped>
.mg-view-tabs--stub {
  padding: var(--gh-space-8);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-md);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  text-align: center;
}
.mg-view-tabs__hint {
  font-family: var(--gh-font-mono);
}
</style>
