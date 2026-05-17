<script setup>
/**
 * 空间透镜主舞台（D3 旭日图容器）
 * spec-002 T33 实现。当前 stub。
 *
 * 右上角浮动 icon 组：🎨 配色 / ⚙ 权重 / 🧠 AI 参考
 * 节点点击 → emit 'select-node'
 * D3 渲染容器 #sunburst-svg-container 保留 id 不变
 */
defineOptions({ name: 'SlSunburst' })

defineProps({
  data: { type: Object, default: null },
  palette: { type: Array, default: () => [] },
  colorMode: { type: String, default: 'horizontal' },
  loading: { type: Boolean, default: false }
})

defineEmits([
  'select-node',
  'open-sheet', // 'palette' | 'weight' | 'ai-ref'
  'breadcrumb-change'
])
</script>

<template>
  <div class="sl-sb sl-sb--stub">
    <span class="sl-stub-hint">⚠ SlSunburst stub — 待 T33 实现（D3 旭日图 + 浮动 icon 组）</span>
    <!-- 保留 D3 容器 id，让现有渲染代码不需要改 -->
    <div id="sunburst-svg-container" class="sl-sb__d3-container" />
  </div>
</template>

<style scoped>
.sl-sb--stub {
  flex: 1;
  padding: var(--gh-space-8);
  background: var(--gh-warning-subtle);
  border: 1px dashed var(--gh-warning);
  border-radius: var(--gh-radius-md);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.sl-stub-hint {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  margin-bottom: var(--gh-space-4);
}
.sl-sb__d3-container {
  width: 100%;
  height: 360px;
}
</style>
