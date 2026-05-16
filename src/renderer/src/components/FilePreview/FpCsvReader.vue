<script setup>
/**
 * CSV reader 子组件
 * spec-003 T12 实现。当前 stub。
 */
defineOptions({ name: 'FpCsvReader' })

defineProps({
  file: { type: Object, default: null },
  headers: { type: Array, default: () => [] },
  rows: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false }
})
</script>

<template>
  <div class="fp-csv-stub">⚠ FpCsvReader stub — 待 T12 实现</div>
</template>

<style scoped>
.fp-csv-stub {
  padding: var(--gh-space-8);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
}
</style>
