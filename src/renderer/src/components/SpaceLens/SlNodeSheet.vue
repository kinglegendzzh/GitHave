<script setup>
/**
 * 节点详情右侧 sheet（复用 MgNodeSheet 样式与转场）
 * spec-002 T36 实现。当前 stub。
 *
 * Teleport to body + 280ms ease-out-quint translate + ESC 关闭。
 * 借鉴 spec-001 已建立的 sheet 模式。
 */
import { computed, onMounted, onBeforeUnmount } from 'vue'
import { useTheme } from 'vuetify'

defineOptions({ name: 'SlNodeSheet' })

const props = defineProps({
  node: { type: Object, default: null },
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'jump-to-finder'])

const vTheme = useTheme()
const themeClass = computed(() =>
  vTheme.global.current.value.dark ? 'v-theme--dark' : 'v-theme--light'
)
const open = computed(() => !!props.node)

function onKeydown(e) {
  if (e.key === 'Escape' && open.value) emit('close')
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div v-if="open" :class="['sl-ns sl-ns--stub', themeClass]" @click="emit('close')">
      <span class="sl-stub-hint">⚠ SlNodeSheet stub — T36（复用 MgNodeSheet 样式与转场）</span>
    </div>
  </Teleport>
</template>

<style scoped>
.sl-ns--stub {
  position: fixed;
  top: 50%;
  right: var(--gh-space-4);
  transform: translateY(-50%);
  width: 480px;
  padding: var(--gh-space-8);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-lg);
  z-index: var(--gh-z-modal);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  cursor: pointer;
}
</style>
