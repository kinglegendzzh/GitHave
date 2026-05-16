<script setup>
/**
 * 脉络感知快速导航浮层
 * spec-001 T13 落地。当前为 stub，仅暴露 props/emits 契约。
 */
defineOptions({ name: 'MgQuickNav' })

defineProps({
  open: { type: Boolean, default: false },
  query: { type: String, default: '' },
  results: { type: Array, default: () => [] }
})

defineEmits(['update:open', 'update:query', 'select'])
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="mg-quick-nav mg-quick-nav--stub">
      <span class="mg-quick-nav__hint">⚠ MgQuickNav stub — 待 T13 实现</span>
      <button class="mg-quick-nav__close" @click="$emit('update:open', false)">关闭</button>
    </div>
  </Teleport>
</template>

<style scoped>
.mg-quick-nav--stub {
  position: fixed;
  top: var(--gh-space-8);
  right: var(--gh-space-4);
  padding: var(--gh-space-6);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-lg);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  z-index: var(--gh-z-modal);
}
.mg-quick-nav__hint {
  font-family: var(--gh-font-mono);
  display: block;
  margin-bottom: var(--gh-space-3);
}
.mg-quick-nav__close {
  padding: var(--gh-space-1) var(--gh-space-3);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
  cursor: pointer;
}
</style>
