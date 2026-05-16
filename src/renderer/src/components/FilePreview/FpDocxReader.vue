<script setup>
/**
 * Docx reader：使用 docx-preview 库纯前端渲染
 * spec-003 优化轮：从「占位 + 外部打开」升级为在线预览。
 *
 * docx-preview 6.5k★ 主流方案 — renderAsync(blob/buffer, container, styleContainer, options)
 * https://github.com/VolodymyrBaydalka/docxjs
 */
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { renderAsync } from 'docx-preview'

defineOptions({ name: 'FpDocxReader' })

const props = defineProps({
  file: { type: Object, default: null },
  /** Uint8Array | ArrayBuffer | Blob — 由父组件传入 */
  buffer: { default: null },
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['open-external'])

const containerRef = ref(null)
const stylesRef = ref(null)
const renderError = ref(null)
const isRendering = ref(false)

async function renderDocx() {
  if (!containerRef.value || !props.buffer) return
  // 清空旧渲染
  containerRef.value.innerHTML = ''
  if (stylesRef.value) stylesRef.value.innerHTML = ''
  renderError.value = null
  isRendering.value = true

  try {
    // docx-preview 接受 Blob / ArrayBuffer / Uint8Array
    let input = props.buffer
    if (input instanceof Uint8Array) {
      // 用 Blob 包装，docx-preview 兼容性更好
      input = new Blob([input], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      })
    }
    await renderAsync(input, containerRef.value, stylesRef.value, {
      className: 'fp-docx-body',
      inWrapper: true,
      hideWrapperOnPrint: false,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      experimental: true,
      trimXmlDeclaration: true,
      useBase64URL: true
    })
  } catch (err) {
    console.error('[FpDocxReader] 渲染失败：', err)
    renderError.value = err?.message || '未知错误'
  } finally {
    isRendering.value = false
  }
}

watch(
  () => props.buffer,
  async () => {
    await nextTick()
    renderDocx()
  }
)

onMounted(() => {
  if (props.buffer) renderDocx()
})

onBeforeUnmount(() => {
  if (containerRef.value) containerRef.value.innerHTML = ''
  if (stylesRef.value) stylesRef.value.innerHTML = ''
})

function onOpenExternal() {
  if (props.file) emit('open-external', props.file)
}
</script>

<template>
  <div class="fp-docx">
    <!-- 顶部工具条：在外部打开 -->
    <div v-if="!loading && buffer && !renderError" class="fp-docx__bar">
      <span class="fp-docx__chip">
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
        </svg>
        Word 文档
      </span>
      <span class="fp-docx__spacer" />
      <button type="button" class="fp-docx__btn" @click="onOpenExternal">
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <path d="M15 3h6v6M10 14L21 3" />
        </svg>
        在外部打开
      </button>
    </div>

    <!-- Loading -->
    <div v-if="loading || isRendering" class="fp-docx__center">
      <div class="fp-docx__spinner" aria-hidden="true" />
      <span>{{ loading ? '加载中…' : '渲染中…' }}</span>
    </div>

    <!-- 错误 -->
    <div v-else-if="renderError" class="fp-docx__center fp-docx__error">
      <svg
        width="48"
        height="48"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
      <p>渲染失败：{{ renderError }}</p>
      <button type="button" class="fp-docx__btn" @click="onOpenExternal">在外部应用打开</button>
    </div>

    <!-- 空状态 -->
    <div v-else-if="!buffer" class="fp-docx__center">
      <span>等待文件内容…</span>
    </div>

    <!-- 渲染区 -->
    <div v-show="!loading && !isRendering && !renderError && buffer" class="fp-docx__scroll">
      <!-- docx-preview 注入的 <style> -->
      <div ref="stylesRef" class="fp-docx__styles" />
      <!-- docx-preview 渲染目标 -->
      <div ref="containerRef" class="fp-docx__content" />
    </div>
  </div>
</template>

<style scoped>
.fp-docx {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--gh-bg-0);
}

/* ── 顶部工具条 ──────────── */
.fp-docx__bar {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-2) var(--gh-space-4);
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}
.fp-docx__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px var(--gh-space-2);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
}
.fp-docx__spacer {
  flex: 1;
}
.fp-docx__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}
.fp-docx__btn:hover {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

/* ── 居中态 ──────────── */
.fp-docx__center {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--gh-space-3);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
  padding: var(--gh-space-8);
}
.fp-docx__error svg {
  color: var(--gh-error);
}

.fp-docx__spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--gh-brand-subtle);
  border-top-color: var(--gh-brand);
  border-radius: 50%;
  animation: fp-docx-spin 0.8s linear infinite;
}
@keyframes fp-docx-spin {
  to {
    transform: rotate(360deg);
  }
}

/* ── 渲染区 ──────────── */
.fp-docx__scroll {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
  background: var(--gh-bg-2); /* docx 页面外的灰底 */
  padding: var(--gh-space-6) 0;
}

.fp-docx__styles {
  display: none;
}

/* docx-preview 渲染出的 .docx-wrapper / .docx 容器样式 */
.fp-docx__content :deep(.docx-wrapper) {
  background: transparent;
  padding: 0;
}
.fp-docx__content :deep(section.docx) {
  background: var(--gh-bg-0);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-md);
  margin: 0 auto var(--gh-space-4);
  padding: 48px 56px !important;
  font-family: var(--gh-font-sans);
  color: var(--gh-text-1);
  line-height: 1.6;
}

/* 暗黑模式下让 docx 页面背景仍偏浅（保留文档可读性） */
[data-theme='dark'] .fp-docx__content :deep(section.docx),
.v-theme--dark .fp-docx__content :deep(section.docx) {
  background: oklch(96% 0.005 250);
  color: oklch(20% 0.01 250);
}

@media (prefers-reduced-motion: reduce) {
  .fp-docx__spinner {
    animation: none;
  }
}
</style>
