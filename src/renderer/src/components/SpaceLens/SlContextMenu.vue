<script setup>
/**
 * SlContextMenu — 通用右键菜单
 *
 * spec-002 v2.1 polish。
 *
 * 状态来源：useSpaceLens().contextMenu = { x, y, node, items } | null
 * SlSunburst + SlDirectoryList 触发右键时调 store.openContextMenu(...)
 */
import { computed, onMounted, onBeforeUnmount, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useSpaceLens } from '../../composables/useSpaceLens.js'
import { buildNodeContextMenuItems } from '../../utils/spaceLensContextMenu.js'

defineOptions({ name: 'SlContextMenu' })

const store = useSpaceLens()
const router = useRouter()

const menuEl = ref(null)
const pos = computed(() => store.contextMenu?.position || { x: 0, y: 0 })

// v2.5: items reactive — 当 indexStatusCache 变化时重新构造，
// 实现"打开菜单后状态到达自动刷新 title"
const items = computed(() => {
  if (!store.contextMenu) return []
  const node = store.contextMenu.node
  if (!node) return store.contextMenu.items || []
  // 读 indexStatusCache (依赖) 触发 reactivity
  // eslint-disable-next-line no-unused-vars
  const _bump = store.indexStatusCache?.size
  return buildNodeContextMenuItems(node, { store, router })
})
const visible = computed(() => !!store.contextMenu)
const adjustedPos = ref({ x: 0, y: 0 })

watch(visible, async (v) => {
  if (!v) return
  await nextTick()
  // 边界修正：菜单不要溢出窗口
  const rect = menuEl.value?.getBoundingClientRect()
  if (!rect) {
    adjustedPos.value = pos.value
    return
  }
  const margin = 8
  let x = pos.value.x
  let y = pos.value.y
  if (x + rect.width + margin > window.innerWidth) x = window.innerWidth - rect.width - margin
  if (y + rect.height + margin > window.innerHeight) y = window.innerHeight - rect.height - margin
  if (x < margin) x = margin
  if (y < margin) y = margin
  adjustedPos.value = { x, y }
})

function close() {
  store.closeContextMenu()
}

function handleItem(item) {
  if (item.disabled) return
  const node = store.contextMenu?.node
  close()
  try {
    item.action?.(node)
  } catch (err) {
    console.error('[SlContextMenu] action failed:', err)
  }
}

function onWindowClick(e) {
  if (!visible.value) return
  if (menuEl.value?.contains(e.target)) return
  close()
}

function onWindowKey(e) {
  if (e.key === 'Escape' && visible.value) {
    close()
  }
}

onMounted(() => {
  window.addEventListener('click', onWindowClick, true)
  window.addEventListener('keydown', onWindowKey)
})

onBeforeUnmount(() => {
  window.removeEventListener('click', onWindowClick, true)
  window.removeEventListener('keydown', onWindowKey)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="sl-cm-fade">
      <div
        v-if="visible"
        ref="menuEl"
        class="sl-cm"
        role="menu"
        :style="{ left: `${adjustedPos.x}px`, top: `${adjustedPos.y}px` }"
      >
        <template v-for="(item, idx) in items" :key="idx">
          <div v-if="item.divider" class="sl-cm__divider"></div>
          <button
            v-else
            type="button"
            class="sl-cm__item"
            :class="{
              'sl-cm__item--disabled': item.disabled,
              [`sl-cm__item--${item.tone || ''}`]: item.tone
            }"
            role="menuitem"
            :disabled="item.disabled"
            @click="handleItem(item)"
          >
            <i v-if="item.icon" :class="['mdi', item.icon]" aria-hidden="true"></i>
            <span class="sl-cm__item-title">{{ item.title }}</span>
            <span v-if="item.shortcut" class="sl-cm__item-shortcut">{{ item.shortcut }}</span>
          </button>
        </template>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sl-cm {
  position: fixed;
  z-index: 9200;
  min-width: 220px;
  padding: 4px;
  background-color: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
  user-select: none;
}

.sl-cm__item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 10px;
  background: none;
  border: none;
  border-radius: var(--gh-radius-sm, 4px);
  color: var(--gh-text-1);
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-cm__item:hover:not(:disabled) {
  background-color: var(--gh-brand-subtle);
  color: var(--gh-brand);
}

.sl-cm__item--disabled {
  color: var(--gh-text-4);
  cursor: not-allowed;
}

.sl-cm__item--danger {
  color: var(--gh-error);
}

.sl-cm__item--danger:hover:not(:disabled) {
  background-color: var(--gh-error-subtle);
  color: var(--gh-error);
}

.sl-cm__item .mdi {
  font-size: 16px;
  color: var(--gh-text-3);
  width: 16px;
  flex-shrink: 0;
}

.sl-cm__item:hover:not(:disabled) .mdi {
  color: var(--gh-brand);
}

.sl-cm__item--danger .mdi {
  color: var(--gh-error);
}

.sl-cm__item-title {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-cm__item-shortcut {
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-4);
}

.sl-cm__divider {
  height: 1px;
  margin: 4px 4px;
  background-color: var(--gh-border-subtle);
}

.sl-cm-fade-enter-active,
.sl-cm-fade-leave-active {
  transition:
    opacity 120ms ease,
    transform 120ms ease;
  transform-origin: top left;
}

.sl-cm-fade-enter-from,
.sl-cm-fade-leave-to {
  opacity: 0;
  transform: scale(0.95);
}
</style>
