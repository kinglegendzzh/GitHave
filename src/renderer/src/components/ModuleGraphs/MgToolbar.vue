<script setup>
/**
 * 脉络感知顶部工具条
 * spec-001 T06 落地。当前为 stub，仅暴露 props/emits 契约。
 */
defineOptions({ name: 'MgToolbar' })

defineProps({
  repos: { type: Array, default: () => [] },
  selected: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  updating: { type: Boolean, default: false },
  progress: { type: Object, default: null }
})

defineEmits(['update:selected', 'refresh', 'analyze', 'clear', 'cancel-analysis', 'open-quick-nav'])
</script>

<template>
  <div class="mg-toolbar mg-toolbar--stub">
    <span class="mg-toolbar__hint">⚠ MgToolbar stub — 待 T06 实现</span>
  </div>
</template>

<style scoped>
.mg-toolbar--stub {
  padding: var(--gh-space-3) var(--gh-space-4);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-md);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
}
.mg-toolbar__hint {
  font-family: var(--gh-font-mono);
}
</style>
