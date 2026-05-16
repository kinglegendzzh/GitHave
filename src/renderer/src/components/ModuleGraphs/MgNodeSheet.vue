<script setup>
/**
 * 脉络感知节点详情右侧 sheet
 * spec-001 T11 落地。当前为 stub，仅暴露 props/emits 契约。
 */
defineOptions({ name: 'MgNodeSheet' })

defineProps({
  node: { type: Object, default: null }, // null 时不显示
  childrenList: { type: Array, default: () => [] },
  modules: { type: Array, default: () => [] },
  functions: { type: Array, default: () => [] },
  markdown: { type: String, default: '' },
  loading: { type: Boolean, default: false }
})

defineEmits(['close', 'jump-to-finder'])
</script>

<template>
  <Teleport to="body">
    <div v-if="node" class="mg-node-sheet mg-node-sheet--stub">
      <span class="mg-node-sheet__hint">⚠ MgNodeSheet stub — 待 T11 实现</span>
      <button class="mg-node-sheet__close" @click="$emit('close')">关闭</button>
    </div>
  </Teleport>
</template>

<style scoped>
.mg-node-sheet--stub {
  position: fixed;
  top: 50%;
  right: var(--gh-space-4);
  transform: translateY(-50%);
  padding: var(--gh-space-8);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-lg);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  z-index: var(--gh-z-drawer);
}
.mg-node-sheet__hint {
  font-family: var(--gh-font-mono);
  display: block;
  margin-bottom: var(--gh-space-3);
}
.mg-node-sheet__close {
  padding: var(--gh-space-1) var(--gh-space-3);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
  cursor: pointer;
}
</style>
