<script setup>
/**
 * 旭日图 hover 提示气泡
 * spec-002 T34 实现。当前 stub。
 */
defineOptions({ name: 'SlHoverBubble' })

defineProps({
  visible: { type: Boolean, default: false },
  position: { type: Object, default: () => ({ x: 0, y: 0 }) },
  data: { type: Object, default: null }
})
</script>

<template>
  <div
    v-if="visible"
    class="sl-hb sl-hb--stub"
    :style="{ left: position.x + 'px', top: position.y + 'px' }"
  >
    <span class="sl-stub-hint">⚠ SlHoverBubble stub — T34</span>
  </div>
</template>

<style scoped>
.sl-hb--stub {
  position: fixed;
  pointer-events: none;
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-bg-1);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-md);
  z-index: var(--gh-z-tooltip);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
}
</style>
