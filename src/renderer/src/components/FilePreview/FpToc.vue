<script setup>
/**
 * 浮动 TOC 目录面板
 * spec-003 T15 实现。
 *
 * 显示当前 markdown 文档抽出的 H1-H3 树，
 * scroll-spy 自动高亮当前章节，点击 smooth scroll。
 */
defineOptions({ name: 'FpToc' })

defineProps({
  open: { type: Boolean, default: false },
  toc: { type: Array, default: () => [] }, // [{ id, text, level }]
  activeId: { type: String, default: null }
})

const emit = defineEmits(['update:open', 'jump-to'])

function onJump(id) {
  emit('jump-to', id)
}

function onClose() {
  emit('update:open', false)
}
</script>

<template>
  <Transition name="fp-toc">
    <aside v-if="open" class="fp-toc" role="navigation" aria-label="文档目录">
      <header class="fp-toc__head">
        <span class="fp-toc__title">目录</span>
        <button type="button" class="fp-toc__close" aria-label="关闭目录" @click="onClose">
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
      </header>

      <nav class="fp-toc__list">
        <button
          v-for="item in toc"
          :key="item.id"
          type="button"
          class="fp-toc__item"
          :class="[`fp-toc__item--level-${item.level}`, { 'is-active': item.id === activeId }]"
          :title="item.text"
          @click="onJump(item.id)"
        >
          {{ item.text }}
        </button>
      </nav>
    </aside>
  </Transition>
</template>

<style scoped>
.fp-toc-enter-active,
.fp-toc-leave-active {
  transition:
    opacity var(--gh-duration-fast) var(--gh-ease),
    transform var(--gh-duration-fast) var(--gh-ease);
}
.fp-toc-enter-from,
.fp-toc-leave-to {
  opacity: 0;
  transform: translateX(8px);
}

.fp-toc {
  position: absolute;
  top: var(--gh-space-3);
  right: var(--gh-space-4);
  z-index: var(--gh-z-sticky);
  width: 240px;
  max-height: 60vh;
  display: flex;
  flex-direction: column;
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-lg);
  font-family: var(--gh-font-sans);
}

.fp-toc__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--gh-space-2) var(--gh-space-3);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}

.fp-toc__title {
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-3);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.fp-toc__close {
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-3);
  cursor: pointer;
}
.fp-toc__close:hover {
  background: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.fp-toc__list {
  flex: 1;
  overflow-y: auto;
  padding: var(--gh-space-1);
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fp-toc__item {
  display: block;
  width: 100%;
  /* 加大高度避免文字被裁切：min-height + 行高 + 上下 padding */
  min-height: 32px;
  padding: 8px var(--gh-space-3);
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  line-height: 1.4;
  color: var(--gh-text-2);
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition:
    background var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}
.fp-toc__item:hover {
  background: var(--gh-bg-2);
  color: var(--gh-text-1);
}
.fp-toc__item.is-active {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
  font-weight: var(--gh-weight-medium);
}

/* H1 / H2 / H3 缩进区分 */
.fp-toc__item--level-1 {
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-1);
}
.fp-toc__item--level-2 {
  padding-left: calc(var(--gh-space-3) + var(--gh-space-3));
}
.fp-toc__item--level-3 {
  padding-left: calc(var(--gh-space-3) + var(--gh-space-5));
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
  min-height: 28px;
}

@media (prefers-reduced-motion: reduce) {
  .fp-toc-enter-active,
  .fp-toc-leave-active,
  .fp-toc__item,
  .fp-toc__close {
    transition: none;
  }
}
</style>
