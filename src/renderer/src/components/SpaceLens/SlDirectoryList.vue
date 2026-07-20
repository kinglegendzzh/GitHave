<script setup>
/**
 * SlDirectoryList — 右侧目录列表
 *
 * spec-002 v2.1 polish。复刻 v1 右侧 legendItems 列表。
 *
 * 状态来源：useSpaceLens().lensData.children。
 * 行为：
 * - 点击 item → drillInto + focus 旭日图
 * - 右键 item → 上下文菜单
 * - hover item → SlSunburst 对应扇区高亮（通过 store.hoverNodePath 协同）
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { RecycleScroller } from 'vue-virtual-scroller'

const { t } = useI18n()
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css'
import { useSpaceLens } from '../../composables/useSpaceLens.js'
import { buildNodeContextMenuItems } from '../../utils/spaceLensContextMenu.js'
import { getFileTypeIcon } from '../../utils/sunburstScan.js'

defineOptions({ name: 'SlDirectoryList' })

const store = useSpaceLens()
const router = useRouter()

// v2.6: 跟随钻取 — 列表显示 currentFocusChildren（已在 composable 排好序：
// 目录优先 + size desc）
const items = computed(() => {
  return (store.currentFocusChildren || []).map((c) => ({
    name: c.name,
    path: c.fullPath || c.path || '',
    size: c.size || 0,
    count: c.count || 0,
    isDirectory: !!c.isDirectory || !!(c.children && c.children.length),
    children: c.children?.length || 0,
    icon:
      c.isDirectory || (c.children && c.children.length)
        ? 'mdi-folder-outline'
        : getFileTypeIcon((c.name?.match(/\.[^.]+$/) || [''])[0])
  }))
})

const sortedItems = computed(() => items.value)

// 头部 title 反映当前焦点
const headerLabel = computed(() => {
  if (!store.currentFocusNode || store.breadcrumb.length === 0) {
    return t('subviews.sl.directoryList.topLevel')
  }
  return store.currentFocusNode.name || t('subviews.sl.directoryList.currentLevel')
})

function sizeText(kb) {
  if (kb < 1024) return `${kb} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

function onItemHover(item) {
  store.setExternalHover(item.path)
  if (item.path) store.loadIndexStatus(item.path).catch(() => {})
}

function onItemClick(item) {
  // v2.5: 文件夹自动钻取（v1 同款行为）；文件 → 打开 NodeSheet
  if (item.isDirectory && item.path) {
    store.drillDownByPath(item.path)
  } else {
    store.openNodeSheet({
      name: item.name,
      path: item.path,
      size: item.size,
      count: item.count,
      children: item.children,
      isDirectory: item.isDirectory,
      depth: 1
    })
  }
}

function onItemContextMenu(event, item) {
  event.preventDefault()
  if (item.path) store.loadIndexStatus(item.path).catch(() => {})
  store.openContextMenu({
    x: event.clientX,
    y: event.clientY,
    node: {
      name: item.name,
      path: item.path,
      size: item.size,
      count: item.count,
      children: item.children,
      isDirectory: item.isDirectory,
      depth: 1
    },
    items: buildNodeContextMenuItems(
      {
        name: item.name,
        path: item.path,
        size: item.size,
        count: item.count,
        isDirectory: item.isDirectory
      },
      { store, router }
    )
  })
}
</script>

<template>
  <aside v-if="store.lensData" class="sl-dl">
    <header class="sl-dl__header">
      <button
        v-if="store.breadcrumb.length > 0"
        type="button"
        class="sl-dl__back"
        :title="$t('subviews.sl.directoryList.back')"
        :aria-label="$t('subviews.sl.directoryList.back')"
        @click="store.drillUp(store.breadcrumb.length - 1)"
      >
        <i class="mdi mdi-arrow-left" aria-hidden="true"></i>
      </button>
      <h3 class="sl-dl__title">
        <i class="mdi mdi-folder-multiple-outline" aria-hidden="true"></i>
        <span class="sl-dl__title-text">{{ headerLabel }}</span>
      </h3>
      <span class="sl-dl__count">{{ sortedItems.length }} {{ $t('subviews.sl.directoryList.itemsSuffix') }}</span>
    </header>
    <!-- v2.7: 用 RecycleScroller 虚拟滚动，仓库一级目录上千项也不会撑大父容器 -->
    <RecycleScroller
      v-slot="{ item }"
      class="sl-dl__list"
      :items="sortedItems"
      :item-size="48"
      key-field="path"
    >
      <div
        class="sl-dl__item"
        @click="onItemClick(item)"
        @contextmenu="onItemContextMenu($event, item)"
        @mouseenter="onItemHover(item)"
        @mouseleave="store.setExternalHover(null)"
      >
        <i :class="['mdi', item.icon, 'sl-dl__item-icon']" aria-hidden="true"></i>
        <div class="sl-dl__item-main">
          <span class="sl-dl__item-name">{{ item.name }}</span>
          <span class="sl-dl__item-meta">
            {{ sizeText(item.size) }}
            <template v-if="item.isDirectory"> · {{ item.count }} {{ $t('subviews.sl.directoryList.itemsSuffix') }}</template>
          </span>
        </div>
        <button
          type="button"
          class="sl-dl__item-more"
          :title="$t('subviews.sl.directoryList.moreActions')"
          :aria-label="$t('subviews.sl.directoryList.moreActions')"
          @click.stop="onItemContextMenu($event, item)"
        >
          <i class="mdi mdi-dots-vertical" aria-hidden="true"></i>
        </button>
      </div>
    </RecycleScroller>
  </aside>
</template>

<style scoped>
.sl-dl {
  display: flex;
  flex-direction: column;
  min-width: 240px;
  max-width: 360px;
  width: 30%;
  height: 100%; /* v2.7: 显式 fill stage 高度 */
  min-height: 0; /* 让内部 RecycleScroller flex: 1 可正确收缩 */
  border-left: 1px solid var(--gh-border-subtle);
  background-color: var(--gh-bg-1);
  overflow: hidden;
}

.sl-dl__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: var(--gh-space-3, 12px) var(--gh-space-4, 16px);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.sl-dl__back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  background: none;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm, 4px);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-dl__back:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-brand);
  border-color: var(--gh-brand);
}

.sl-dl__back .mdi {
  font-size: 14px;
}

.sl-dl__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  flex: 1;
  min-width: 0;
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
}

.sl-dl__title-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-dl__title .mdi {
  color: var(--gh-brand);
  font-size: 16px;
}

.sl-dl__count {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-dl__list {
  flex: 1;
  min-height: 0; /* 关键：让 RecycleScroller 内部高度收敛 */
  padding: 4px;
  overflow-y: auto;
}

.sl-dl__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--gh-radius-md, 8px);
  cursor: pointer;
  transition: background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-dl__item:hover {
  background-color: var(--gh-bg-2);
}

.sl-dl__item-icon {
  font-size: 18px;
  color: var(--gh-text-3);
  flex-shrink: 0;
}

.sl-dl__item:hover .sl-dl__item-icon {
  color: var(--gh-brand);
}

.sl-dl__item-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sl-dl__item-name {
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-dl__item-meta {
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-dl__item-more {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  background: none;
  border: none;
  border-radius: var(--gh-radius-sm, 4px);
  color: var(--gh-text-3);
  cursor: pointer;
  opacity: 0;
  transition:
    opacity var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-dl__item:hover .sl-dl__item-more {
  opacity: 1;
}

.sl-dl__item-more:hover {
  background-color: var(--gh-bg-3);
  color: var(--gh-text-1);
}

.sl-dl__item-more .mdi {
  font-size: 14px;
}
</style>
