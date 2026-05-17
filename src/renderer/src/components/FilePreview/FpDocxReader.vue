<script setup>
/**
 * Docx reader - 单引擎极简版（mammoth.js）
 * spec-003 优化轮：
 * - 移除 docx-preview 高保真模式（同步 DOM 链卡死主线程）
 * - 仅保留 mammoth.js 快速渲染：2-3MB 文档 < 2s
 * - 输出标准 HTML，复用 markdown-reader.css 排版
 * - 需要精确格式时点「在外部打开」走系统默认应用（WPS / Word / 等）
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import mammoth from 'mammoth/mammoth.browser'
import '../../styles/markdown-reader.css'

defineOptions({ name: 'FpDocxReader' })

const props = defineProps({
  file: { type: Object, default: null },
  buffer: { default: null },
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['open-external'])

const renderError = ref(null)
const isRendering = ref(false)
const renderTimeMs = ref(0)
const fastHtml = ref('')
const wordCount = ref(0)

/** ObjectURL 池，卸载时统一释放 */
const objectUrls = []

const bufferSize = computed(() => {
  if (!props.buffer) return 0
  if (props.buffer.byteLength != null) return props.buffer.byteLength
  if (props.buffer.size != null) return props.buffer.size
  return 0
})

const fileSizeMb = computed(() => (bufferSize.value / 1024 / 1024).toFixed(2))

/** 把 props.buffer（Uint8Array / ArrayBuffer / Blob）规范化为 ArrayBuffer */
function toArrayBuffer() {
  const b = props.buffer
  if (!b) return null
  if (b instanceof ArrayBuffer) return b
  if (b instanceof Uint8Array) {
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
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

async function renderDocx() {
  if (!props.buffer) return
  clearObjectUrls()
  renderError.value = null
  fastHtml.value = ''
  wordCount.value = 0
  isRendering.value = true
  const t0 = performance.now()

  try {
    let arrayBuffer = toArrayBuffer()
    if (!arrayBuffer && props.buffer instanceof Blob) {
      arrayBuffer = await props.buffer.arrayBuffer()
    }
    if (!arrayBuffer) throw new Error('无法解析文件内容')

    const result = await mammoth.convertToHtml(
      { arrayBuffer },
      {
        // 图片用 ObjectURL（比 Base64 快且内存友好）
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
    // 粗略字数估计：去标签后按字符算
    const plain = result.value.replace(/<[^>]+>/g, '')
    wordCount.value = plain.length
  } catch (err) {
    console.error('[FpDocxReader] 渲染失败：', err)
    renderError.value = err?.message || '未知错误'
  } finally {
    renderTimeMs.value = Math.round(performance.now() - t0)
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
      <span v-if="wordCount" class="fp-docx__chip">~{{ wordCount.toLocaleString() }} 字</span>
      <span v-if="bufferSize" class="fp-docx__chip">{{ fileSizeMb }} MB</span>
      <span v-if="renderTimeMs" class="fp-docx__chip fp-docx__chip--muted">
        {{ renderTimeMs }}ms
      </span>
      <span class="fp-docx__hint-inline"> 简化排版 · 完整格式请点 </span>
      <span class="fp-docx__spacer" />
      <button type="button" class="fp-docx__btn fp-docx__btn--primary" @click="onOpenExternal">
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
        在外部应用打开
      </button>
    </div>

    <!-- 渲染中 -->
    <div v-if="loading || isRendering" class="fp-docx__center">
      <div class="fp-docx__spinner" aria-hidden="true" />
      <span>{{ loading ? '加载中…' : '渲染中…' }}</span>
      <span v-if="bufferSize" class="fp-docx__hint">{{ fileSizeMb }} MB · 通常 1-2 秒</span>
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
      <button type="button" class="fp-docx__btn fp-docx__btn--primary" @click="onOpenExternal">
        在外部应用打开
      </button>
    </div>

    <!-- 空状态 -->
    <div v-else-if="!buffer" class="fp-docx__center">
      <span>等待文件内容…</span>
    </div>

    <!-- 渲染区 -->
    <div
      v-show="!loading && !isRendering && !renderError && buffer && fastHtml"
      class="fp-docx__scroll"
    >
      <div class="fp-md fp-docx-body" v-html="fastHtml" />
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
.fp-docx__hint-inline {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-4);
  white-space: nowrap;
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
.fp-docx__hint {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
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
  background: var(--gh-bg-0);
}

/* mammoth 输出 HTML 复用 .fp-md 全部排版 */
.fp-docx-body :deep(img) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: var(--gh-space-4) auto;
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-sm);
}

@media (prefers-reduced-motion: reduce) {
  .fp-docx__spinner {
    animation: none;
  }
  .fp-docx__btn {
    transition: none;
  }
}
</style>
