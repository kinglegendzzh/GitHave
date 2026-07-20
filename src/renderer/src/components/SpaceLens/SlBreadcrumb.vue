<script setup>
/**
 * SlBreadcrumb — 自定义面包屑导航
 *
 * spec-002 v2 C3 ship。
 *
 * 状态来源：useSpaceLens().breadcrumb。
 * 5+ 项中间折叠为 `…`；分隔符用 `›`。
 * 点击中间项 → drillUp(depth)；点击根 → drillUp(0)。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

const { t } = useI18n()

defineOptions({ name: 'SlBreadcrumb' })

const store = useSpaceLens()

const COLLAPSE_THRESHOLD = 6

// 展示项：根 + breadcrumb；超过阈值折叠中间
const displayItems = computed(() => {
  const items = [{ name: '/', path: '', depth: 0 }, ...store.breadcrumb]
  if (items.length <= COLLAPSE_THRESHOLD) return items
  // 折叠：保留首 + ... + 最后 3 项
  const head = items[0]
  const tail = items.slice(-3)
  return [head, { name: t('subviews.sl.breadcrumb.ellipsis'), depth: -1, isCollapsed: true }, ...tail]
})

function onClick(item) {
  if (item.isCollapsed) {
    // 点折叠点 → 暂时直接展开（更复杂的交互可在 polish 加）
    store.drillUp(Math.max(0, store.breadcrumb.length - 3))
    return
  }
  store.drillUp(item.depth)
}
</script>

<template>
  <nav v-if="store.lensData" class="sl-bc" :aria-label="$t('subviews.sl.breadcrumb.ariaLabel')">
    <template v-for="(item, idx) in displayItems" :key="idx">
      <button
        type="button"
        class="sl-bc__item"
        :class="{
          'sl-bc__item--root': item.depth === 0,
          'sl-bc__item--current': idx === displayItems.length - 1,
          'sl-bc__item--collapsed': item.isCollapsed
        }"
        :disabled="item.isCollapsed && store.breadcrumb.length <= 3"
        @click="onClick(item)"
      >
        <i v-if="item.depth === 0" class="mdi mdi-home-outline" aria-hidden="true"></i>
        <span>{{ item.name }}</span>
      </button>
      <span v-if="idx < displayItems.length - 1" class="sl-bc__sep" aria-hidden="true">›</span>
    </template>
  </nav>
</template>

<style scoped>
.sl-bc {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  padding: var(--gh-space-2, 8px) var(--gh-space-4, 16px);
  background-color: color-mix(in oklch, var(--gh-bg-0) 80%, transparent);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-full, 999px);
  font-size: var(--gh-text-sm, 13px);
}

.sl-bc__item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: none;
  border: none;
  border-radius: var(--gh-radius-sm, 4px);
  color: var(--gh-text-3);
  font-family: inherit;
  font-size: inherit;
  cursor: pointer;
  transition:
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-bc__item:disabled {
  cursor: default;
  opacity: 0.6;
}

.sl-bc__item:not(:disabled):hover {
  color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
}

.sl-bc__item--current {
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-medium, 500);
}

.sl-bc__item--root .mdi {
  font-size: 14px;
}

.sl-bc__item--collapsed {
  font-family: var(--gh-font-mono, monospace);
  letter-spacing: 2px;
}

.sl-bc__sep {
  color: var(--gh-text-4);
  font-size: 14px;
  padding: 0 2px;
  user-select: none;
}
</style>
