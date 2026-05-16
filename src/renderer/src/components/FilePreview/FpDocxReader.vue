<script setup>
/**
 * Docx reader - 双模式：
 * - 快速预览（默认）：mammoth.js 转 HTML + 复用 markdown-reader.css 样式
 *   · 2-3MB 文档 < 2s 渲染完成
 *   · 标题 / 段落 / 列表 / 表格 / 图片（ObjectURL）保留
 *   · 牺牲：精确分页、字体嵌入、复杂排版（页眉页脚 / 多栏 / 文本框等）
 * - 高保真模式（按需切换）：docx-preview 完整渲染
 *   · 还原原始 Word 排版
 *   · 大文件可能卡顿（同步 DOM 链）
 *
 * 默认走快速模式，用户可一键切换高保真。
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { renderAsync } from 'docx-preview'
import mammoth from 'mammoth/mammoth.browser'
import '../../styles/markdown-reader.css'

defineOptions({ name: 'FpDocxReader' })

const props = defineProps({
  file: { type: Object, default: null },
  buffer: { default: null },
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['open-external'])

const containerRef = ref(null)
const stylesRef = ref(null)
const fastContainerRef = ref(null)
const renderError = ref(null)
const isRendering = ref(false)
const pageCount = ref(0)
const renderTimeMs = ref(0)
const fastHtml = ref('')
/** 'fast' = mammoth 快速预览（默认）｜ 'hifi' = docx-preview 高保真 */
const renderMode = ref('fast')

/** 创建的 ObjectURL，卸载时统一释放避免内存泄漏 */
const objectUrls = []

/** 高保真模式大文件阈值（仅 hifi 模式生效） */
const LARGE_FILE_THRESHOLD = 5 * 1024 * 1024

const bufferSize = computed(() => {
  if (!props.buffer) return 0
  if (props.buffer.byteLength != null) return props.buffer.byteLength
  if (props.buffer.size != null) return props.buffer.size
  return 0
})

const isLargeFile = computed(() => bufferSize.value > LARGE_FILE_THRESHOLD)
const fileSizeMb = computed(() => (bufferSize.value / 1024 / 1024).toFixed(1))
const userConfirmedLarge = ref(false)

/** 把 props.buffer 转 ArrayBuffer（mammoth 与 docx-preview 都接受 ArrayBuffer） */
function toArrayBuffer() {
  const b = props.buffer
  if (!b) return null
  if (b instanceof ArrayBuffer) return b
  if (b instanceof Uint8Array) {
    // 关键：mammoth 严格要求纯 ArrayBuffer（不接 Uint8Array），复制 buffer 切片
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
  }
  if (b instanceof Blob) {
    // 同步无法转 Blob → ArrayBuffer，调用方需 await blob.arrayBuffer()
    return null
  }
  return null
}

function clearObjectUrls() {
  while (objectUrls.length) {
    try {
      URL.revokeObjectURL(objectUrls.pop())
    } catch {
      /* ignore */
    }
  }
}

// ─────────────────────────────────────────────────
// 快速模式：mammoth.js
// ─────────────────────────────────────────────────
async function renderFast() {
  if (!props.buffer) return
  clearObjectUrls()
  renderError.value = null
  fastHtml.value = ''
  isRendering.value = true
  pageCount.value = 0
  const t0 = performance.now()

  try {
    let arrayBuffer = toArrayBuffer()
    if (!arrayBuffer && props.buffer instanceof Blob) {
      arrayBuffer = await props.buffer.arrayBuffer()
    }
    if (!arrayBuffer) throw new Error('无法解析文件内容为 ArrayBuffer')

    const result = await mammoth.convertToHtml(
      { arrayBuffer },
      {
        // 图片用 ObjectURL，比 base64 快且占内存小
        convertImage: mammoth.images.imgElement(async (image) => {
          const buf = await image.read()
          const blob = new Blob([buf], { type: image.contentType })
          const url = URL.createObjectURL(blob)
          objectUrls.push(url)
          return { src: url }
        }),
        styleMap: [
          "p[style-name='Title'] => h1.fp-md-title:fresh",
          "p[style-name='Subtitle'] => h2.fp-md-subtitle:fresh",
          "p[style-name='Heading 1'] => h1:fresh",
          "p[style-name='Heading 2'] => h2:fresh",
          "p[style-name='Heading 3'] => h3:fresh",
          "p[style-name='Heading 4'] => h4:fresh",
          "p[style-name='Quote'] => blockquote:fresh",
          "p[style-name='Code'] => pre:fresh"
        ]
      }
    )

    fastHtml.value = result.value
    // 估算 "页数" = HTML 长度 / 3000 字符（粗略约一页）
    pageCount.value = Math.max(1, Math.round(result.value.length / 3000))
  } catch (err) {
    console.error('[FpDocxReader fast] 渲染失败：', err)
    renderError.value = err?.message || '未知错误'
  } finally {
    renderTimeMs.value = Math.round(performance.now() - t0)
    isRendering.value = false
  }
}

// ─────────────────────────────────────────────────
// 高保真模式：docx-preview
// ─────────────────────────────────────────────────
async function renderHiFi() {
  if (!containerRef.value || !props.buffer) return
  if (isLargeFile.value && !userConfirmedLarge.value) {
    return // 等待用户确认
  }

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
    await renderAsync(input, containerRef.value, stylesRef.value, {
      className: 'fp-docx-body',
      inWrapper: true,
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
    const pages = containerRef.value.querySelectorAll('section.docx')
    pageCount.value = pages.length
    // content-visibility 让浏览器跳过不可见页 layout/paint
    pages.forEach((p) => {
      p.style.contentVisibility = 'auto'
      p.style.containIntrinsicSize = '900px 1200px'
    })
  } catch (err) {
    console.error('[FpDocxReader hifi] 渲染失败：', err)
    renderError.value = err?.message || '未知错误'
  } finally {
    renderTimeMs.value = Math.round(performance.now() - t0)
    isRendering.value = false
  }
}

async function renderCurrent() {
  if (renderMode.value === 'fast') await renderFast()
  else await renderHiFi()
}

function onSwitchMode(mode) {
  if (renderMode.value === mode) return
  renderMode.value = mode
  if (mode === 'hifi') userConfirmedLarge.value = false
  nextTick(() => renderCurrent())
}

function onConfirmLarge() {
  userConfirmedLarge.value = true
  nextTick(() => renderHiFi())
}

watch(
  () => props.buffer,
  async () => {
    userConfirmedLarge.value = false
    await nextTick()
    renderCurrent()
  }
)

onMounted(() => {
  if (props.buffer) renderCurrent()
})

onBeforeUnmount(() => {
  if (containerRef.value) containerRef.value.innerHTML = ''
  if (stylesRef.value) stylesRef.value.innerHTML = ''
  clearObjectUrls()
})

function onOpenExternal() {
  if (props.file) emit('open-external', props.file)
}
</script>

<template>
  <div class="fp-docx">
    <!-- 顶部工具条 -->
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
      <span v-if="pageCount" class="fp-docx__chip">~{{ pageCount }} 页</span>
      <span v-if="bufferSize" class="fp-docx__chip">{{ fileSizeMb }} MB</span>
      <span v-if="renderTimeMs" class="fp-docx__chip fp-docx__chip--muted">
        {{ renderTimeMs }}ms
      </span>

      <!-- 模式切换 segmented -->
      <div class="fp-docx__mode">
        <button
          type="button"
          class="fp-docx__mode-btn"
          :class="{ 'is-active': renderMode === 'fast' }"
          title="快速预览模式（mammoth.js）"
          @click="onSwitchMode('fast')"
        >
          <svg
            width="11"
            height="11"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
          </svg>
          快速
        </button>
        <button
          type="button"
          class="fp-docx__mode-btn"
          :class="{ 'is-active': renderMode === 'hifi' }"
          title="高保真渲染（docx-preview，可能卡顿）"
          @click="onSwitchMode('hifi')"
        >
          <svg
            width="11"
            height="11"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 6v6l4 2" />
          </svg>
          高保真
        </button>
      </div>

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

    <!-- 高保真模式 + 大文件警告 -->
    <div
      v-if="
        !loading &&
        buffer &&
        renderMode === 'hifi' &&
        isLargeFile &&
        !userConfirmedLarge &&
        !isRendering
      "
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
      <h3 class="fp-docx__warn-title">大文件高保真渲染（{{ fileSizeMb }} MB）</h3>
      <p class="fp-docx__warn-desc">
        高保真模式对大文档可能卡几分钟。<br />
        建议优先使用「快速」模式或外部 Word。
      </p>
      <div class="fp-docx__warn-actions">
        <button
          type="button"
          class="fp-docx__btn fp-docx__btn--primary"
          @click="onSwitchMode('fast')"
        >
          切到快速模式（推荐）
        </button>
        <button type="button" class="fp-docx__btn" @click="onOpenExternal">在外部打开</button>
        <button type="button" class="fp-docx__btn" @click="onConfirmLarge">继续高保真渲染</button>
      </div>
    </div>

    <!-- 渲染中 -->
    <div v-else-if="loading || isRendering" class="fp-docx__center">
      <div class="fp-docx__spinner" aria-hidden="true" />
      <span>
        {{ loading ? '加载中…' : renderMode === 'fast' ? '快速渲染中…' : '高保真渲染中，请稍候…' }}
      </span>
      <span v-if="bufferSize" class="fp-docx__hint">
        {{ fileSizeMb }} MB ·
        {{ renderMode === 'fast' ? '通常 1-2 秒' : '主线程占用中，UI 暂时无响应' }}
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
      <p>{{ renderMode === 'fast' ? '快速' : '高保真' }}渲染失败：{{ renderError }}</p>
      <div class="fp-docx__warn-actions">
        <button
          v-if="renderMode === 'hifi'"
          type="button"
          class="fp-docx__btn fp-docx__btn--primary"
          @click="onSwitchMode('fast')"
        >
          尝试快速模式
        </button>
        <button type="button" class="fp-docx__btn" @click="onOpenExternal">在外部打开</button>
      </div>
    </div>

    <!-- 空状态 -->
    <div v-else-if="!buffer" class="fp-docx__center">
      <span>等待文件内容…</span>
    </div>

    <!-- 快速模式渲染区 -->
    <div
      v-show="
        !loading && !isRendering && !renderError && buffer && renderMode === 'fast' && fastHtml
      "
      class="fp-docx__scroll fp-docx__scroll--fast"
    >
      <div ref="fastContainerRef" class="fp-md fp-docx-fast" v-html="fastHtml" />
    </div>

    <!-- 高保真模式渲染区 -->
    <div
      v-show="!loading && !isRendering && !renderError && buffer && renderMode === 'hifi'"
      class="fp-docx__scroll"
    >
      <div ref="stylesRef" class="fp-docx__styles" />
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

/* ── 模式切换 segmented ──────────── */
.fp-docx__mode {
  display: inline-flex;
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
  overflow: hidden;
  background: var(--gh-bg-2);
}
.fp-docx__mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px var(--gh-space-2);
  background: transparent;
  border: 0;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    background var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}
.fp-docx__mode-btn:hover {
  color: var(--gh-text-1);
}
.fp-docx__mode-btn.is-active {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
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
  flex-wrap: wrap;
  justify-content: center;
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

/* ── 滚动渲染区 ──────────── */
.fp-docx__scroll {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
  background: var(--gh-bg-2);
  padding: var(--gh-space-6) 0;
}
.fp-docx__scroll--fast {
  background: var(--gh-bg-0);
  padding: 0;
}

.fp-docx__styles {
  display: none;
}

/* docx-preview 渲染出的 .docx-wrapper / section.docx */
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
[data-theme='dark'] .fp-docx__content :deep(section.docx),
.v-theme--dark .fp-docx__content :deep(section.docx) {
  background: oklch(96% 0.005 250);
  color: oklch(20% 0.01 250);
}

/* ── 快速模式样式（mammoth 输出 HTML 复用 .fp-md） ──────────── */
.fp-docx-fast :deep(img) {
  /* mammoth 输出的图片：居中 + 阴影 */
  display: block;
  max-width: 100%;
  height: auto;
  margin: var(--gh-space-4) auto;
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-sm);
}
.fp-docx-fast :deep(table) {
  /* mammoth 表格：复用 .fp-md table 样式即可，这里强化 width */
  width: 100%;
}

@media (prefers-reduced-motion: reduce) {
  .fp-docx__spinner {
    animation: none;
  }
  .fp-docx__mode-btn,
  .fp-docx__btn {
    transition: none;
  }
}
</style>
