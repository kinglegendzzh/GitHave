<script setup>
/**
 * SlHoverBubble — 旭日图 hover 提示气泡
 *
 * spec-002 v2 C3 ship；v2.7 polish 加 AI 描述 + 修 race condition。
 *
 * 由 SlSunburst emit 'hover' 触发，父组件透传给本组件。
 */
import { computed, ref, watch, onBeforeUnmount, getCurrentInstance } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

defineOptions({ name: 'SlHoverBubble' })

const { t } = useI18n()

const store = useSpaceLens()

const props = defineProps({
  visible: { type: Boolean, default: false },
  position: { type: Object, default: () => ({ x: 0, y: 0 }) },
  node: { type: Object, default: null }
})

const offsetX = 14
const offsetY = 14
const bubbleEl = ref(null)
const placement = ref({ x: 0, y: 0 })

// 防 unmount-mid-flight 引用 null instance
const instance = getCurrentInstance()
let _rafHandle = null

onBeforeUnmount(() => {
  if (_rafHandle) cancelAnimationFrame(_rafHandle)
})

// 边界感知 — 用 rAF 替代 await nextTick，避免 await 期间组件 unmount
watch(
  () => [props.visible, props.position.x, props.position.y],
  () => {
    if (!props.visible) {
      placement.value = {
        x: props.position.x + offsetX,
        y: props.position.y + offsetY
      }
      return
    }
    if (_rafHandle) cancelAnimationFrame(_rafHandle)
    _rafHandle = requestAnimationFrame(() => {
      _rafHandle = null
      if (instance?.isUnmounted) return
      if (!bubbleEl.value) {
        placement.value = {
          x: props.position.x + offsetX,
          y: props.position.y + offsetY
        }
        return
      }
      const rect = bubbleEl.value.getBoundingClientRect()
      const margin = 8
      let x = props.position.x + offsetX
      let y = props.position.y + offsetY
      if (rect.width) {
        if (x + rect.width + margin > window.innerWidth) {
          x = Math.max(margin, props.position.x - rect.width - offsetX)
        }
      }
      if (rect.height) {
        if (y + rect.height + margin > window.innerHeight) {
          y = Math.max(margin, props.position.y - rect.height - offsetY)
        }
      }
      placement.value = { x, y }
    })
  }
)

const positionStyle = computed(() => ({
  left: `${placement.value.x}px`,
  top: `${placement.value.y}px`
}))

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

const indexStatus = computed(() => {
  if (!props.node?.path) return null
  return store.indexStatusCache.get(props.node.path) || null
})

const aiDescription = computed(() => indexStatus.value?.aiDescription || '')

const topFunctions = computed(() => {
  const fns = indexStatus.value?.functions
  if (!fns) return []
  // 支持 v1 字典格式 + 数组格式
  if (Array.isArray(fns)) {
    return fns.slice(0, 3).map((f) => f.function_name || f.name || t('subviews.sl.hoverBubble.unknownFn'))
  }
  if (typeof fns === 'object') {
    const flat = []
    for (const list of Object.values(fns)) {
      if (Array.isArray(list)) flat.push(...list)
      if (flat.length >= 3) break
    }
    return flat.slice(0, 3).map((f) => f.name || f.function_name || t('subviews.sl.hoverBubble.unknownFn'))
  }
  return []
})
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
          {{ node.count }} {{ $t('subviews.sl.hoverBubble.filesSuffix') }}
        </span>
        <span class="sl-hb__chip">
          <i class="mdi mdi-database-outline" aria-hidden="true"></i>
          {{ sizeText }}
        </span>
        <span v-if="node.depth" class="sl-hb__chip sl-hb__chip--depth">
          depth {{ node.depth }}
        </span>
      </div>

      <!-- v2.7: 真 AI 模块描述（来自 checkIndexApi.modules.current[0].description） -->
      <div v-if="aiDescription" class="sl-hb__ai-desc">
        <div class="sl-hb__ai-desc-head">
          <i class="mdi mdi-creation" aria-hidden="true"></i>
          <span>{{ $t('subviews.sl.hoverBubble.aiDesc') }}</span>
        </div>
        <p class="sl-hb__ai-desc-body">{{ aiDescription }}</p>
      </div>

      <!-- 索引摘要 -->
      <div v-if="indexStatus" class="sl-hb__row sl-hb__index">
        <div v-if="indexStatus.loading" class="sl-hb__index-loading">
          <i class="mdi mdi-loading mdi-spin" aria-hidden="true"></i>
          <span>{{ $t('subviews.sl.hoverBubble.readingIndex') }}</span>
        </div>
        <template v-else-if="indexStatus.hasIndex">
          <div class="sl-hb__index-head">
            <i class="mdi mdi-database-check" aria-hidden="true"></i>
            <span>{{ $t('subviews.sl.hoverBubble.indexed') }}</span>
          </div>
          <div class="sl-hb__index-stats">
            <span>{{ $t('subviews.sl.hoverBubble.filesStats', { total: indexStatus.totalFiles, real: indexStatus.realFiles }) }}</span>
            <span>{{ $t('subviews.sl.hoverBubble.fnStats', { count: indexStatus.totalFunctions }) }}</span>
          </div>
          <div v-if="topFunctions.length" class="sl-hb__index-fns">
            <span class="sl-hb__index-fns-label">{{ $t('subviews.sl.hoverBubble.mainFns') }}</span>
            <span v-for="(fn, i) in topFunctions" :key="i" class="sl-hb__index-fn">{{ fn }}</span>
          </div>
        </template>
        <div v-else class="sl-hb__index-head sl-hb__index-head--none">
          <i class="mdi mdi-database-off-outline" aria-hidden="true"></i>
          <span>{{ $t('subviews.sl.hoverBubble.notIndexed') }}</span>
        </div>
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
  min-width: 240px;
  max-width: 360px;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-2);
  line-height: 1.5;
}

.sl-hb__row + .sl-hb__row,
.sl-hb__ai-desc {
  margin-top: 6px;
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

/* v2.7: AI 模块描述（高亮渐变背景，体现"AI" 感） */
.sl-hb__ai-desc {
  padding: 8px 10px;
  background: linear-gradient(135deg, var(--gh-brand-subtle), var(--gh-bg-2));
  border: 1px solid var(--gh-brand);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-hb__ai-desc-head {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-brand);
  margin-bottom: 4px;
}

.sl-hb__ai-desc-head .mdi {
  font-size: 13px;
}

.sl-hb__ai-desc-body {
  margin: 0;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-1);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 6;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 索引摘要 */
.sl-hb__index {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--gh-border-subtle);
  font-size: var(--gh-text-xs, 11px);
}

.sl-hb__index-loading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--gh-text-3);
}

.sl-hb__index-loading .mdi {
  font-size: 12px;
}

.sl-hb__index-head {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-success);
}

.sl-hb__index-head--none {
  color: var(--gh-text-3);
}

.sl-hb__index-head .mdi {
  font-size: 14px;
}

.sl-hb__index-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 4px;
  color: var(--gh-text-2);
}

.sl-hb__index-fns {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
  align-items: center;
}

.sl-hb__index-fns-label {
  color: var(--gh-text-3);
  margin-right: 2px;
}

.sl-hb__index-fn {
  font-family: var(--gh-font-mono, monospace);
  padding: 1px 6px;
  background-color: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm, 4px);
  color: var(--gh-text-1);
}
</style>
