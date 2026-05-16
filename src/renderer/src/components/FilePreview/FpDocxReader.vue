<script setup>
/**
 * Docx reader：使用 docx-preview 库纯前端渲染
 * spec-003 优化轮：从「占位 + 外部打开」升级为在线预览。
 *
 * docx-preview 6.5k★ 主流方案 — renderAsync(blob/buffer, container, styleContainer, options)
 * https://github.com/VolodymyrBaydalka/docxjs
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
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
const pageCount = ref(0)
const renderTimeMs = ref(0)

/** 大文件阈值（字节）：> 1.5MB 显示警告
 *
 * docx-preview 的 renderAsync 是同步 DOM 构建链，2-3MB 复杂文档
 * 实测会阻塞主线程几分钟（包含字体嵌入 / 图片解码 / 表格分页）。
 * 阈值定在 1.5MB 是经验值：以下基本顺滑，以上风险高，留给用户选择。
 */
const LARGE_FILE_THRESHOLD = 1.5 * 1024 * 1024

const bufferSize = computed(() => {
  if (!props.buffer) return 0
  if (props.buffer.byteLength != null) return props.buffer.byteLength
  if (props.buffer.size != null) return props.buffer.size
  return 0
})

const isLargeFile = computed(() => bufferSize.value > LARGE_FILE_THRESHOLD)
const fileSizeMb = computed(() => (bufferSize.value / 1024 / 1024).toFixed(1))

/** 用户主动确认渲染大文件后的标志位 */
const userConfirmedLarge = ref(false)

async function renderDocx() {
  if (!containerRef.value || !props.buffer) return
  // 大文件等用户确认才渲染
  if (isLargeFile.value && !userConfirmedLarge.value) {
    return
  }

  // 清空旧渲染
  containerRef.value.innerHTML = ''
  if (stylesRef.value) stylesRef.value.innerHTML = ''
  renderError.value = null
  isRendering.value = true
  pageCount.value = 0

  const t0 = performance.now()

  try {
    let input = props.buffer
    if (input instanceof Uint8Array) {
      input = new Blob([input], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      })
    }
    // ── docx-preview 性能优化配置 ──
    // ignoreFonts: 不嵌入文档字体（系统字体替代，大幅降低 JS 时间）
    // useBase64URL: false 改用 ObjectURL，避免大图 Base64 编码阻塞
    // renderHeaders/Footers/Footnotes/Endnotes: 阅读场景默认关，减少 60-80% 节点
    await renderAsync(input, containerRef.value, stylesRef.value, {
      className: 'fp-docx-body',
      inWrapper: true,
      hideWrapperOnPrint: false,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: true,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      experimental: true,
      trimXmlDeclaration: true,
      useBase64URL: false,
      renderHeaders: false,
      renderFooters: false,
      renderFootnotes: true,
      renderEndnotes: true,
      debug: false
    })

    // 统计页数（每个 section.docx 是一页）
    const pages = containerRef.value.querySelectorAll('section.docx')
    pageCount.value = pages.length

    // 给每页加上 content-visibility，让浏览器跳过不可见页的 layout/paint
    // 这是大文档滚动流畅的关键
    pages.forEach((p) => {
      p.style.contentVisibility = 'auto'
      // 占位高度（按 A4 默认估算），避免 content-visibility:hidden 时滚动条跳变
      p.style.containIntrinsicSize = '900px 1200px'
    })
  } catch (err) {
    console.error('[FpDocxReader] 渲染失败：', err)
    renderError.value = err?.message || '未知错误'
  } finally {
    renderTimeMs.value = Math.round(performance.now() - t0)
    isRendering.value = false
  }
}

function onConfirmLarge() {
  userConfirmedLarge.value = true
  nextTick(() => renderDocx())
}

watch(
  () => props.buffer,
  async () => {
    // 每次新 buffer 重置确认态（大文件每次都要重新确认）
    userConfirmedLarge.value = false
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
    <!-- 顶部工具条：在外部打开 + 页数 + 渲染耗时 -->
    <div v-if="!loading && buffer && !renderError && !isRendering" class="fp-docx__bar">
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
      <span v-if="pageCount" class="fp-docx__chip">{{ pageCount }} 页</span>
      <span v-if="bufferSize" class="fp-docx__chip">{{ fileSizeMb }} MB</span>
      <span v-if="renderTimeMs" class="fp-docx__chip fp-docx__chip--muted">
        {{ renderTimeMs }}ms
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

    <!-- 大文件警告（>5MB 且未确认时） -->
    <div
      v-if="!loading && buffer && isLargeFile && !userConfirmedLarge && !isRendering"
      class="fp-docx__center fp-docx__warn"
    >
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
        <path
          d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"
        />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
      <h3 class="fp-docx__warn-title">大文件（{{ fileSizeMb }} MB）</h3>
      <p class="fp-docx__warn-desc">
        在线渲染大文档需要较长时间且可能短暂卡顿。<br />
        建议优先使用外部 Word 打开；如需在线快速浏览，可点继续。
      </p>
      <div class="fp-docx__warn-actions">
        <button type="button" class="fp-docx__btn fp-docx__btn--primary" @click="onOpenExternal">
          在外部打开（推荐）
        </button>
        <button type="button" class="fp-docx__btn" @click="onConfirmLarge">继续在线渲染</button>
      </div>
    </div>

    <!-- 渲染中 -->
    <div v-else-if="loading || isRendering" class="fp-docx__center">
      <div class="fp-docx__spinner" aria-hidden="true" />
      <span>{{ loading ? '加载中…' : '正在渲染文档，大文件请稍候…' }}</span>
      <span v-if="bufferSize" class="fp-docx__hint">
        {{ fileSizeMb }} MB · 主线程占用中，UI 暂时无响应是正常的
      </span>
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
  white-space: nowrap;
}
.fp-docx__chip--muted {
  color: var(--gh-text-4);
  background: transparent;
  border-color: transparent;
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
.fp-docx__btn--primary {
  background: var(--gh-brand);
  color: var(--gh-text-inverse, white);
  border-color: var(--gh-brand);
}
.fp-docx__btn--primary:hover {
  background: var(--gh-brand-hover);
  border-color: var(--gh-brand-hover);
  color: var(--gh-text-inverse, white);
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

.fp-docx__warn {
  max-width: 480px;
  margin: 0 auto;
}
.fp-docx__warn svg {
  color: var(--gh-warning);
}
.fp-docx__warn-title {
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0;
  letter-spacing: -0.01em;
}
.fp-docx__warn-desc {
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
  line-height: var(--gh-leading-normal);
  margin: 0;
  text-align: center;
}
.fp-docx__warn-actions {
  display: flex;
  gap: var(--gh-space-2);
  margin-top: var(--gh-space-2);
}

.fp-docx__hint {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
  margin-top: var(--gh-space-2);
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
