<script setup>
/**
 * Markdown reader 子组件
 * spec-003 T10 实现。当前 stub。
 */
defineOptions({ name: 'FpMdReader' })

defineProps({
  file: { type: Object, default: null },
  html: { type: String, default: '' }, // 已渲染的 markdown HTML
  loading: { type: Boolean, default: false }
})

defineEmits(['toc-extracted', 'toc-active'])
</script>

<template>
  <div class="fp-md-stub">⚠ FpMdReader stub — 待 T10 实现</div>
</template>

<style scoped>
.fp-md-stub {
  padding: var(--gh-space-8);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
}
</style>
