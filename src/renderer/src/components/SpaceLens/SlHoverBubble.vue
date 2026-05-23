<script setup>
/**
 * SlHoverBubble — 旭日图 hover 提示气泡
 *
 * spec-002 v2 C3 ship。跟随鼠标的浮动卡，显示节点路径 / 大小 / 子项数。
 * 由 SlSunburst emit 'hover' 触发，父组件透传给本组件。
 */
import { computed, ref, watch, nextTick } from 'vue'

defineOptions({ name: 'SlHoverBubble' })

const props = defineProps({
  visible: { type: Boolean, default: false },
  position: { type: Object, default: () => ({ x: 0, y: 0 }) },
  node: { type: Object, default: null }
})

const offsetX = 14
const offsetY = 14
const bubbleEl = ref(null)
const placement = ref({ x: 0, y: 0 })

// 边界感知：鼠标靠近右/下边时翻到左/上
watch(
  () => [props.visible, props.position.x, props.position.y],
  async () => {
    if (!props.visible) return
    await nextTick()
    const rect = bubbleEl.value?.getBoundingClientRect()
    const margin = 8
    let x = props.position.x + offsetX
    let y = props.position.y + offsetY
    if (rect) {
      // 右边溢出 → 翻到鼠标左侧
      if (x + rect.width + margin > window.innerWidth) {
        x = Math.max(margin, props.position.x - rect.width - offsetX)
      }
      // 下边溢出 → 翻到鼠标上方
      if (y + rect.height + margin > window.innerHeight) {
        y = Math.max(margin, props.position.y - rect.height - offsetY)
      }
    }
    placement.value = { x, y }
  },
  { immediate: true }
)

const positionStyle = computed(() => {
  if (!props.visible) return { display: 'none' }
  return {
    left: `${placement.value.x}px`,
    top: `${placement.value.y}px`
  }
})

const sizeText = computed(() => {
  if (!props.node) return ''
  const kb = props.node.size || 0
  if (kb < 1024) return `${kb} KB`
  return `${(kb / 1024).toFixed(1)} MB`
})

function getRelPath(p) {
  if (!p) return ''
  return p.length > 64 ? '…' + p.slice(-60) : p
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible && node" ref="bubbleEl" class="sl-hb" :style="positionStyle">
      <div class="sl-hb__row sl-hb__row--name">
        <i
          :class="['mdi', node.isDirectory ? 'mdi-folder-outline' : 'mdi-file-outline']"
          aria-hidden="true"
        ></i>
        <span class="sl-hb__name">{{ node.name }}</span>
      </div>
      <div v-if="node.path" class="sl-hb__row sl-hb__row--path">
        {{ getRelPath(node.path) }}
      </div>
      <div class="sl-hb__row sl-hb__row--meta">
        <span v-if="node.isDirectory" class="sl-hb__chip">
          <i class="mdi mdi-file-tree" aria-hidden="true"></i>
          {{ node.count }} 文件
        </span>
        <span class="sl-hb__chip">
          <i class="mdi mdi-database-outline" aria-hidden="true"></i>
          {{ sizeText }}
        </span>
        <span v-if="node.depth" class="sl-hb__chip sl-hb__chip--depth">
          depth {{ node.depth }}
        </span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.sl-hb {
  position: fixed;
  pointer-events: none;
  padding: var(--gh-space-3, 12px) var(--gh-space-4, 16px);
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  z-index: 9000;
  min-width: 220px;
  max-width: 320px;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-2);
  line-height: 1.5;
}

.sl-hb__row + .sl-hb__row {
  margin-top: 4px;
}

.sl-hb__row--name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
}

.sl-hb__row--name .mdi {
  font-size: 16px;
  color: var(--gh-brand);
}

.sl-hb__name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-hb__row--path {
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  word-break: break-all;
}

.sl-hb__row--meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.sl-hb__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
  background-color: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm, 4px);
}

.sl-hb__chip .mdi {
  font-size: 12px;
  color: var(--gh-text-3);
}

.sl-hb__chip--depth {
  font-family: var(--gh-font-mono, monospace);
  color: var(--gh-text-3);
}
</style>
