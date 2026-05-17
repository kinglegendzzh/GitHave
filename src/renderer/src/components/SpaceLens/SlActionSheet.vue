<script setup>
/**
 * 通用 Action Sheet（替代原 6 个 dialog/drawer）
 * spec-002 T38 实现。当前 stub。
 *
 * kind 路由分发到 6 个 section：
 *  - palette          配色方案选择
 *  - weight           AI 分析场景权重配置
 *  - report           生成代码分析报告参数
 *  - architecture     生成架构图参数
 *  - finder           跳转代码视窗参数
 *  - index            构建索引参数
 */
import { computed, onMounted, onBeforeUnmount } from 'vue'
import { useTheme } from 'vuetify'

defineOptions({ name: 'SlActionSheet' })

const props = defineProps({
  kind: { type: String, default: null }, // 6 种 kind 之一 | null
  data: { type: Object, default: () => ({}) }
})

const open = defineModel('open', { type: Boolean, default: false })
defineEmits(['apply'])

const vTheme = useTheme()
const themeClass = computed(() =>
  vTheme.global.current.value.dark ? 'v-theme--dark' : 'v-theme--light'
)

function onKeydown(e) {
  if (e.key === 'Escape' && open.value) open.value = false
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

const titleMap = {
  palette: '配色方案',
  weight: 'AI 权重配置',
  report: '生成代码分析报告',
  architecture: '生成架构图',
  finder: '跳转代码视窗',
  index: '构建索引'
}
const currentTitle = computed(() => titleMap[props.kind] || 'Action Sheet')
</script>

<template>
  <Teleport to="body">
    <div v-if="open" :class="['sl-as sl-as--stub', themeClass]" @click="open = false">
      <div class="sl-as__panel" @click.stop>
        <span class="sl-stub-hint">⚠ SlActionSheet stub ({{ currentTitle }}) — T38-T42</span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.sl-as--stub {
  position: fixed;
  inset: 0;
  background: var(--gh-overlay);
  z-index: var(--gh-z-modal);
  display: flex;
  justify-content: flex-end;
}
.sl-as__panel {
  width: 480px;
  background: var(--gh-warning-subtle);
  border-left: 1px dashed var(--gh-warning);
  padding: var(--gh-space-8);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
}
</style>
