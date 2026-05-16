<script setup>
/**
 * 浮动 TOC 面板
 * spec-003 T15 实现。当前 stub。
 */
defineOptions({ name: 'FpToc' })

defineProps({
  open: { type: Boolean, default: false },
  toc: { type: Array, default: () => [] }, // [{ id, text, level }]
  activeId: { type: String, default: null }
})

defineEmits(['update:open', 'jump-to'])
</script>

<template>
  <div v-if="open" class="fp-toc-stub">⚠ FpToc stub — 待 T15 实现</div>
</template>

<style scoped>
.fp-toc-stub {
  position: absolute;
  top: var(--gh-space-12);
  right: var(--gh-space-4);
  width: 240px;
  padding: var(--gh-space-4);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  z-index: var(--gh-z-sticky);
}
</style>
