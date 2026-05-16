<script setup>
/**
 * 脉络感知快速导航浮层
 * spec-001 T13 实现。
 *
 * 原 nav-dialog-backdrop + nav-dialog-sidebar 自写浮层 token 化版本。
 * 去掉 backdrop-filter（GPU 优化），改用半透明 + shadow。
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useTheme } from 'vuetify'

defineOptions({ name: 'MgQuickNav' })

// 同 MgNodeSheet：Teleport to body 后手动挂主题 class
const vTheme = useTheme()
const themeClass = computed(() =>
  vTheme.global.current.value.dark ? 'v-theme--dark' : 'v-theme--light'
)

const props = defineProps({
  open: { type: Boolean, default: false },
  query: { type: String, default: '' },
  results: { type: Array, default: () => [] } // [{ id, name }]
})

const emit = defineEmits(['update:open', 'update:query', 'select'])

const inputEl = ref(null)

function onInput(e) {
  emit('update:query', e.target.value)
}

function close() {
  emit('update:open', false)
}

function selectItem(item) {
  emit('select', item)
}

function onKeydown(e) {
  if (e.key === 'Escape' && props.open) close()
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

// 打开时聚焦输入框
watch(
  () => props.open,
  async (v) => {
    if (v) {
      await nextTick()
      inputEl.value?.focus()
    }
  }
)

// 取节点名（fallback：从 path 末段截取）
function nodeLabel(item) {
  return item.name || (item.id || '').split('/').pop() || item.id
}
</script>

<template>
  <Teleport to="body">
    <Transition name="mg-qn-fade">
      <div v-if="open" :class="['mg-qn__backdrop', themeClass]" @click="close" />
    </Transition>
    <Transition name="mg-qn-slide">
      <aside
        v-if="open"
        :class="['mg-qn', themeClass]"
        role="dialog"
        aria-modal="true"
        aria-label="快速导航搜索"
        @click.stop
      >
        <div class="mg-qn__head">
          <svg
            class="mg-qn__search-icon"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            ref="inputEl"
            type="text"
            class="mg-qn__input"
            placeholder="搜索节点（路径 / 名称）"
            :value="query"
            @input="onInput"
            @keydown.esc="close"
          />
          <button type="button" class="mg-qn__close" aria-label="关闭" @click="close">
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div class="mg-qn__body">
          <ul v-if="results.length" class="mg-qn__list">
            <li
              v-for="item in results"
              :key="item.id"
              class="mg-qn__item"
              @click="selectItem(item)"
            >
              <span class="mg-qn__item-name">{{ nodeLabel(item) }}</span>
              <span class="mg-qn__item-path">{{ item.id }}</span>
            </li>
          </ul>
          <div v-else-if="query" class="mg-qn__empty">未找到匹配的节点</div>
          <div v-else class="mg-qn__hint">
            <span class="mg-qn__hint-kbd">⏎</span> 输入关键词搜索网络图节点
          </div>
        </div>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ── 转场 ────────────────────────────────── */
.mg-qn-fade-enter-active,
.mg-qn-fade-leave-active {
  transition: opacity var(--gh-duration-normal) var(--gh-ease);
}
.mg-qn-fade-enter-from,
.mg-qn-fade-leave-to {
  opacity: 0;
}

.mg-qn-slide-enter-active,
.mg-qn-slide-leave-active {
  transition: transform 250ms var(--gh-ease-snappy);
}
.mg-qn-slide-enter-from,
.mg-qn-slide-leave-to {
  transform: translateX(100%);
}

/* ── Backdrop ──────────────────────────── */
.mg-qn__backdrop {
  position: fixed;
  inset: 0;
  background: var(--gh-overlay);
  z-index: var(--gh-z-modal-backdrop);
}

/* ── Panel ─────────────────────────────── */
.mg-qn {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 360px;
  max-width: 100vw;
  background: var(--gh-bg-1);
  border-left: 1px solid var(--gh-border);
  display: flex;
  flex-direction: column;
  z-index: var(--gh-z-modal);
  box-shadow: var(--gh-shadow-xl);
  font-family: var(--gh-font-sans);
}

/* ── Head（搜索框） ────────────────────── */
.mg-qn__head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-3) var(--gh-space-3);
  background: var(--gh-bg-2);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}

.mg-qn__search-icon {
  color: var(--gh-text-3);
  flex-shrink: 0;
}

.mg-qn__input {
  flex: 1;
  height: 28px;
  background: transparent;
  border: none;
  outline: none;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
}

.mg-qn__input::placeholder {
  color: var(--gh-text-4);
}

.mg-qn__close {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    color var(--gh-duration-fast) var(--gh-ease),
    background var(--gh-duration-fast) var(--gh-ease);
}
.mg-qn__close:hover {
  background: var(--gh-bg-3);
  color: var(--gh-text-1);
}

/* ── Body（结果） ─────────────────────── */
.mg-qn__body {
  flex: 1;
  overflow-y: auto;
}

.mg-qn__list {
  margin: 0;
  padding: var(--gh-space-1);
  list-style: none;
}

.mg-qn__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--gh-space-2) var(--gh-space-3);
  border-radius: var(--gh-radius-sm);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.mg-qn__item:hover {
  background: var(--gh-bg-2);
}

.mg-qn__item-name {
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-1);
}

.mg-qn__item-path {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mg-qn__empty,
.mg-qn__hint {
  padding: var(--gh-space-8) var(--gh-space-4);
  text-align: center;
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
}

.mg-qn__hint-kbd {
  display: inline-block;
  padding: 1px 6px;
  margin-right: var(--gh-space-1);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-2);
}

@media (prefers-reduced-motion: reduce) {
  .mg-qn-fade-enter-active,
  .mg-qn-fade-leave-active,
  .mg-qn-slide-enter-active,
  .mg-qn-slide-leave-active {
    transition: none;
  }
}
</style>
