<script setup>
/**
 * Markdown reader 子组件
 * spec-003 T10 实现。
 *
 * 渲染 html（已由父组件 markdown-it 处理），自动：
 * 1. 引入 markdown-reader.css 主题
 * 2. mounted 后注入代码块复制按钮
 * 3. 抽取 TOC 树 emit 给父
 * 4. scroll-spy 检测当前章节 emit toc-active
 */
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { extractToc } from '../../utils/markdownTocExtractor'
import { attachCopyButtons } from '../../utils/copyCodeBlock'
import '../../styles/markdown-reader.css'

defineOptions({ name: 'FpMdReader' })

const props = defineProps({
  file: { type: Object, default: null },
  html: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  mdSearchText: { type: String, default: '' },
  mdSearchResults: { type: Array, default: () => [] },
  mdCurrentSearchIndex: { type: Number, default: 0 },
  mdCurrentChunk: { type: Number, default: 0 },
  mdTotalChunks: { type: Number, default: 0 },
  isLargeFile: { type: Boolean, default: false }
})

const emit = defineEmits([
  'update:mdSearchText',
  'md-search-next',
  'md-search-prev',
  'update:mdCurrentChunk',
  'toc-extracted',
  'toc-active'
])

const mdContainer = ref(null)
const scrollContainer = ref(null)

let observer = null
let copyCleanup = null

/** 处理 html 变化：清旧 → 注入 copy 按钮 → 抽 toc → 设置 scroll-spy */
async function rehydrate() {
  if (!mdContainer.value) return

  // 1. 清旧的 copy 按钮 + 观察器
  if (copyCleanup) {
    copyCleanup()
    copyCleanup = null
  }
  if (observer) {
    observer.disconnect()
    observer = null
  }

  await nextTick()

  // 2. 注入代码块复制按钮
  copyCleanup = attachCopyButtons(mdContainer.value)

  // 3. 抽 TOC + emit
  const toc = extractToc(mdContainer.value)
  emit('toc-extracted', toc)

  // 4. scroll-spy（IntersectionObserver）
  if (toc.length && scrollContainer.value) {
    observer = new IntersectionObserver(
      (entries) => {
        // 取最上方可见标题
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort(
            (a, b) => a.target.getBoundingClientRect().top - b.target.getBoundingClientRect().top
          )
        if (visible[0]) {
          emit('toc-active', visible[0].target.id)
        }
      },
      {
        root: scrollContainer.value,
        rootMargin: '-80px 0px -50% 0px',
        threshold: 0
      }
    )
    toc.forEach((h) => {
      const el = mdContainer.value.querySelector(`#${CSS.escape(h.id)}`)
      if (el) observer.observe(el)
    })
  }
}

watch(() => props.html, rehydrate, { flush: 'post' })

onMounted(() => rehydrate())

onBeforeUnmount(() => {
  if (copyCleanup) copyCleanup()
  if (observer) observer.disconnect()
})

// 搜索栏逻辑
function onSearchInput(e) {
  emit('update:mdSearchText', e.target.value)
}

function onSearchKeydown(e) {
  if (e.key === 'Enter') {
    if (e.shiftKey) emit('md-search-prev')
    else emit('md-search-next')
  }
}
</script>

<template>
  <div class="fp-md-wrapper">
    <!-- 顶部工具条：搜索 + 大文件分块 -->
    <div v-if="!loading && html" class="fp-md-toolbar">
      <div class="fp-md-toolbar__search">
        <svg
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
          type="text"
          class="fp-md-toolbar__input"
          :value="mdSearchText"
          placeholder="搜索文档（Enter 下一个，Shift+Enter 上一个）"
          @input="onSearchInput"
          @keydown="onSearchKeydown"
        />
        <span v-if="mdSearchText && mdSearchResults.length" class="fp-md-toolbar__counter">
          {{ mdCurrentSearchIndex + 1 }} / {{ mdSearchResults.length }}
        </span>
        <span v-else-if="mdSearchText" class="fp-md-toolbar__counter fp-md-toolbar__counter--empty">
          无结果
        </span>
      </div>

      <div v-if="isLargeFile && mdTotalChunks > 1" class="fp-md-toolbar__chunks">
        <button
          type="button"
          class="fp-md-toolbar__chunk-btn"
          :disabled="mdCurrentChunk === 0"
          title="上一块"
          @click="emit('update:mdCurrentChunk', mdCurrentChunk - 1)"
        >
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
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <span class="fp-md-toolbar__chunk-label">
          块 {{ mdCurrentChunk + 1 }} / {{ mdTotalChunks }}
        </span>
        <button
          type="button"
          class="fp-md-toolbar__chunk-btn"
          :disabled="mdCurrentChunk >= mdTotalChunks - 1"
          title="下一块"
          @click="emit('update:mdCurrentChunk', mdCurrentChunk + 1)"
        >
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
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>
    </div>

    <!-- 主滚动容器 -->
    <div ref="scrollContainer" class="fp-md-scroll">
      <div v-if="loading" class="fp-md-loading">
        <div class="fp-md-spinner" aria-hidden="true" />
        <span>加载中…</span>
      </div>
      <div v-else ref="mdContainer" class="fp-md" v-html="html" />
    </div>
  </div>
</template>

<style scoped>
.fp-md-wrapper {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--gh-bg-0);
}

/* ── 顶部工具条 ─────────────────────────────── */
.fp-md-toolbar {
  display: flex;
  align-items: center;
  gap: var(--gh-space-3);
  padding: var(--gh-space-2) var(--gh-space-4);
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}

.fp-md-toolbar__search {
  flex: 1;
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 var(--gh-space-3);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
  color: var(--gh-text-3);
}
.fp-md-toolbar__search:focus-within {
  border-color: var(--gh-border-strong);
}
.fp-md-toolbar__input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: 0;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  margin-left: var(--gh-space-2);
}
.fp-md-toolbar__input::placeholder {
  color: var(--gh-text-4);
}
.fp-md-toolbar__counter {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  white-space: nowrap;
}
.fp-md-toolbar__counter--empty {
  color: var(--gh-text-4);
}

.fp-md-toolbar__chunks {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  padding: 0 var(--gh-space-2);
  height: 26px;
  background: var(--gh-bg-2);
  border-radius: var(--gh-radius-md);
}
.fp-md-toolbar__chunk-btn {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-2);
  cursor: pointer;
}
.fp-md-toolbar__chunk-btn:hover:not(:disabled) {
  background: var(--gh-bg-3);
  color: var(--gh-text-1);
}
.fp-md-toolbar__chunk-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.fp-md-toolbar__chunk-label {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  white-space: nowrap;
}

/* ── 主滚动容器 ─────────────────────────────── */
.fp-md-scroll {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
}

/* ── 加载态 ─────────────────────────────────── */
.fp-md-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--gh-space-3);
  height: 100%;
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
}
.fp-md-spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--gh-brand-subtle);
  border-top-color: var(--gh-brand);
  border-radius: 50%;
  animation: fp-md-spin 0.8s linear infinite;
}
@keyframes fp-md-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .fp-md-spinner {
    animation: none;
  }
}
</style>
