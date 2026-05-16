<script setup>
/**
 * 图片 reader 子组件 + lightbox 触发
 * spec-003 T13 实现。当前 stub。
 */
defineOptions({ name: 'FpImageReader' })

defineProps({
  file: { type: Object, default: null },
  src: { type: String, default: '' },
  loading: { type: Boolean, default: false }
})

defineEmits(['open-external'])
</script>

<template>
  <div class="fp-img-stub">⚠ FpImageReader stub — 待 T13 实现</div>
</template>

<style scoped>
.fp-img-stub {
  padding: var(--gh-space-8);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
}
</style>
