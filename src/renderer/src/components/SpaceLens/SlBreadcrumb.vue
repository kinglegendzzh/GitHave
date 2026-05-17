<script setup>
/**
 * 面包屑导航
 * spec-002 T30 实现。当前 stub。
 *
 * 自写实现，禁用 v-breadcrumbs；
 * 5+ 项折叠中间用 …；分隔符用 ›
 */
defineOptions({ name: 'SlBreadcrumb' })

defineProps({
  items: { type: Array, default: () => [] } // [{ text, value }]
})

defineEmits(['navigate'])
</script>

<template>
  <nav class="sl-bc sl-bc--stub">
    <span class="sl-stub-hint">⚠ SlBreadcrumb stub — 待 T30 实现</span>
  </nav>
</template>

<style scoped>
.sl-bc--stub {
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-sm);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
}
</style>
