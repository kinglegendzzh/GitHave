<script setup>
/**
 * 图片放大浮层（lightbox）
 * spec-003 T14 实现。当前 stub。
 */
defineOptions({ name: 'FpLightbox' })

defineProps({
  open: { type: Boolean, default: false },
  src: { type: String, default: '' },
  alt: { type: String, default: '' }
})

defineEmits(['close'])
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fp-lb-stub" @click="$emit('close')">
      ⚠ FpLightbox stub — 待 T14 实现
    </div>
  </Teleport>
</template>

<style scoped>
.fp-lb-stub {
  position: fixed;
  inset: 0;
  background: var(--gh-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  color: white;
  z-index: var(--gh-z-modal);
  cursor: pointer;
}
</style>
