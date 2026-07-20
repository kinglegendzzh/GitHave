<template>
  <v-dialog v-model="visible" max-height="90vh" persistent scrollable>
    <div class="amx" :style="dialogStyle">
      <!-- Header: title + close -->
      <header class="amx__header">
        <div class="amx__title-wrap">
          <span class="amx__title-icon">
            <i :class="['mdi', headerIcon]" aria-hidden="true"></i>
          </span>
          <h3 class="amx__title">{{ headerTitle }}</h3>
          <span v-if="scopeText" class="amx__scope">{{ scopeText }}</span>
        </div>
        <button class="amx__close" type="button" :aria-label="$t('subviews.analysis.close')" @click="close">
          <i class="mdi mdi-close" aria-hidden="true"></i>
        </button>
      </header>

      <!-- Status bar -->
      <div class="amx__status" :data-state="statusState">
        <template v-if="isProcessing">
          <span class="amx__status-spinner" aria-hidden="true"></span>
          <span class="amx__status-text">
            <strong>{{ $t('subviews.analysis.generating') }}</strong>
            <span class="amx__status-hint">{{ $t('subviews.analysis.indexingHint') }}</span>
          </span>
        </template>
        <template v-else-if="success">
          <i class="mdi mdi-check-circle amx__status-icon amx__status-icon--ok" aria-hidden="true"></i>
          <span class="amx__status-text"><strong>{{ $t('subviews.analysis.done') }}</strong></span>
          <div class="amx__actions">
            <template v-if="props.api === 'deepResearch' || props.api === 'commitsResearch' || props.api === 'weeklyReport'">
              <span class="amx__hint">{{ $t('subviews.analysis.archivedHint') }}</span>
              <router-link :to="{ name: 'report' }" class="amx__btn amx__btn--primary" @click="close">
                <i class="mdi mdi-folder-open-outline" aria-hidden="true"></i>
                <span>{{ $t('subviews.analysis.fileHub') }}</span>
              </router-link>
              <button class="amx__btn amx__btn--danger" type="button" @click="deleteReport">
                <i class="mdi mdi-trash-can-outline" aria-hidden="true"></i>
                <span>{{ $t('subviews.analysis.deleteReport') }}</span>
              </button>
            </template>
            <template v-else>
              <button class="amx__btn amx__btn--ghost" type="button" @click="restartStreaming">
                <i class="mdi mdi-refresh" aria-hidden="true"></i>
                <span>{{ $t('subviews.analysis.regenerate') }}</span>
              </button>
              <button class="amx__btn amx__btn--ghost" type="button" @click="exportDiagram">
                <i class="mdi mdi-download" aria-hidden="true"></i>
                <span>{{ $t('subviews.analysis.exportPng') }}</span>
              </button>
            </template>
          </div>
        </template>
        <template v-else-if="errorMessage">
          <i class="mdi mdi-alert-circle-outline amx__status-icon amx__status-icon--err" aria-hidden="true"></i>
          <span class="amx__status-text amx__status-text--err">{{ errorMessage }}</span>
          <div class="amx__actions">
            <button class="amx__btn amx__btn--primary" type="button" @click="restartStreaming">
              <i class="mdi mdi-refresh" aria-hidden="true"></i>
              <span>{{ $t('subviews.analysis.retry') }}</span>
            </button>
            <button class="amx__btn amx__btn--ghost" type="button" @click="close">{{ $t('subviews.analysis.close') }}</button>
          </div>
        </template>
        <template v-else>
          <i class="mdi mdi-clock-outline amx__status-icon" aria-hidden="true"></i>
          <span class="amx__status-text amx__status-text--muted">{{ $t('subviews.analysis.waiting') }}</span>
        </template>
      </div>

      <!-- Content -->
      <div class="amx__body">
        <div v-if="props.api === 'deepResearch' || props.api === 'commitsResearch' || props.api === 'weeklyReport'">
          <!-- markdown: 复用文件枢纽 .fp-md 主题 -->
          <div v-html="renderedMarkdown" class="fp-md analysis-fp-md"></div>
        </div>
        <div v-else class="amx__flow">
          <div class="amx__flow-toolbar">
            <button class="amx__btn amx__btn--ghost" type="button" @click="zoomIn">
              <i class="mdi mdi-magnify-plus-outline" aria-hidden="true"></i><span>{{ $t('subviews.analysis.zoomIn') }}</span>
            </button>
            <button class="amx__btn amx__btn--ghost" type="button" @click="zoomOut">
              <i class="mdi mdi-magnify-minus-outline" aria-hidden="true"></i><span>{{ $t('subviews.analysis.zoomOut') }}</span>
            </button>
            <button class="amx__btn amx__btn--ghost" type="button" @click="resetZoom">
              <i class="mdi mdi-restore" aria-hidden="true"></i><span>{{ $t('subviews.analysis.reset') }}</span>
            </button>
            <button
              class="amx__btn amx__btn--ghost"
              type="button"
              @click="showExplainPanel = !showExplainPanel"
            >
              <i :class="['mdi', showExplainPanel ? 'mdi-chevron-up' : 'mdi-format-list-bulleted']" aria-hidden="true"></i>
              <span>{{ showExplainPanel ? $t('subviews.analysis.collapseExplain') : $t('subviews.analysis.flowChartLegend', { count: explanationLines.length }) }}</span>
            </button>
            <button
              v-if="pendingLarge"
              class="amx__btn amx__btn--primary"
              type="button"
              @click="confirmRenderLarge"
            >
              <i class="mdi mdi-graph-outline" aria-hidden="true"></i>
              <span>{{ $t('subviews.analysis.renderingLarge') }}</span>
            </button>
            <span v-if="isRenderingChart" class="amx__flow-spinner" aria-hidden="true"></span>
          </div>

          <div v-if="showExplainPanel" class="amx__flow-explain">
            <header class="amx__flow-explain-head">
              <i class="mdi mdi-text-box-outline" aria-hidden="true"></i>
              <span>{{ $t('subviews.analysis.flowChartLegendCount', { count: explanationLines.length }) }}</span>
            </header>
            <ul v-if="explanationLines.length" class="amx__flow-explain-list">
              <li v-for="(line, i) in explanationLines" :key="i">{{ line }}</li>
            </ul>
            <div v-else class="amx__flow-explain-empty">{{ $t('subviews.analysis.noLegend') }}</div>
          </div>

          <div
            ref="mermaidContainer"
            class="amx__flow-canvas mermaid-draggable"
            :style="mermaidContainerStyle"
            @mousedown="startDrag"
            @mousemove="onDrag"
            @mouseup="endDrag"
            @mouseleave="endDrag"
          ></div>
        </div>
      </div>
    </div>
    <v-snackbar
      v-model="snackbar.show"
      :color="snackbar.color"
      :timeout="3000"
      elevation="2"
    >
      {{ snackbar.message }}
    </v-snackbar>
  </v-dialog>
</template>

<script setup lang="ts">
import { ref, watch, computed, nextTick, onUnmounted } from 'vue'
import { CSSProperties } from 'vue'
import { useI18n } from 'vue-i18n'
import MarkdownIt from 'markdown-it'

const { t } = useI18n()
import { deepResearch, flowChart, deleteFile, commitsResearch, generateWeeklyReport } from '../../service/api.js'
import { useStore } from 'vuex'
import mermaid from 'mermaid'
import html2canvas from 'html2canvas'
import { normalizeMermaidCode } from '../../utils/mermaidNormalizer'
// v2.8: 复用 文件枢纽 的 markdown-reader 主题，让分析报告/流程图 modal 的
// markdown 渲染样式跟文件枢纽一致
import '../../styles/markdown-reader.css'

const mermaidContainer = ref<HTMLElement|null>(null)
const zoomLevel = ref(1)

// 窗口大小相关
const mermaidWidth = ref(0)
const mermaidHeight = ref(0)

// 拖动相关
const isDragging = ref(false)
const dragStartX = ref(0)
const dragStartY = ref(0)
const translateX = ref(0)
const translateY = ref(0)

// Tooltip 与渲染状态
let hoverTimer: number | null = null
const isRenderingChart = ref(false)
const pendingLarge = ref(false)
const userConfirmLarge = ref(false)

// 解析后的 mermaid 与说明
const mermaidCode = ref('')
const mermaidExplanation = ref('')
// 右侧说明折叠面板
const showExplainPanel = ref(false)
const explanationLines = computed(() => {
  return (mermaidExplanation.value || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => !!s)
})

// 计算样式
const dialogStyle = computed<CSSProperties>(() => ({
  width: mermaidWidth.value > 800 ? '90vw' : '66vw',
  maxWidth: mermaidWidth.value > 1200 ? '95vw' : '80vw',
  height: mermaidHeight.value > 600 ? '85vh' : 'auto',
  maxHeight: '90vh',
  margin: '0 auto',
  borderRadius: '16px',
  position: 'relative' as CSSProperties['position']
}))

const mermaidContainerStyle = computed<CSSProperties>(() => ({
  cursor: isDragging.value ? 'grabbing' : 'grab',
  overflowX: 'auto',
  overflowY: 'auto',
  textAlign: 'left',
  position: 'relative' as CSSProperties['position']
}))

function applyZoom() {
  const svg = mermaidContainer.value?.querySelector<SVGSVGElement>('svg')
  if (svg) {
    svg.style.transformOrigin = '0 0'
    svg.style.transform = `translate(${translateX.value}px, ${translateY.value}px) scale(${zoomLevel.value})`
  }
}

function zoomIn()   { zoomLevel.value += 0.1; applyZoom() }
function zoomOut()  { zoomLevel.value = Math.max(0.1, zoomLevel.value - 0.1); applyZoom() }
function resetZoom(){ 
  zoomLevel.value = 1
  translateX.value = 0
  translateY.value = 0
  applyZoom() 
}

// 拖动功能
function startDrag(event: any) {
  if (props.api !== 'flowChart') return
  isDragging.value = true
  const e = event as MouseEvent
  dragStartX.value = e.clientX - translateX.value
  dragStartY.value = e.clientY - translateY.value
  e.preventDefault()
}

function onDrag(event: any) {
  if (!isDragging.value || props.api !== 'flowChart') return
  const e = event as MouseEvent
  translateX.value = e.clientX - dragStartX.value
  translateY.value = e.clientY - dragStartY.value
  applyZoom()
  e.preventDefault()
}

function endDrag() {
  isDragging.value = false
}

// 自动调整窗口大小与宽图适配
function autoResizeDialog() {
  if (props.api !== 'flowChart') return
  nextTick(() => {
    const svg = mermaidContainer.value?.querySelector<SVGSVGElement>('svg')
    if (svg) {
      const bbox = svg.getBBox()
      mermaidWidth.value = bbox.width
      mermaidHeight.value = bbox.height
      const containerWidth = mermaidContainer.value?.clientWidth || 0
      const viewportH = window.innerHeight

      // 当宽度超过容器：以高度为基准进行自适应，最大显示高度 90vh，固定高度渲染，宽度自适应
      if (containerWidth && bbox.width > containerWidth) {
        svg.style.height = Math.min(viewportH * 0.9, bbox.height || viewportH * 0.9) + 'px'
        svg.style.width = 'auto'
        // 取消缩放变换，避免叠加
        svg.style.transform = ''
        translateX.value = 0
        translateY.value = 0
        zoomLevel.value = 1
      }
    }
  })
}

const store = useStore()
const snackbar = computed(() => store.state.snackbar)

const props = defineProps<{
  modelValue: boolean
  repoID: string
  targetPath: string
  scopeText: string
  wholeCode: boolean
  api: string
  count: number
  commitRecord?: any
  startTime?: string
  endTime?: string
  config?: any
}>()
const emit = defineEmits(['update:modelValue'])

const visible = computed({
  get: () => props.modelValue,
  set: (val: boolean) => emit('update:modelValue', val),
})

// v2.9: 标题图标 / 文字 / 状态机 (用于新 chrome)
const headerIcon = computed(() => {
  switch (props.api) {
    case 'deepResearch': return 'mdi-file-document-multiple-outline'
    case 'commitsResearch': return 'mdi-source-commit'
    case 'weeklyReport': return 'mdi-newspaper-variant-outline'
    default: return 'mdi-sitemap-outline'
  }
})
const headerTitle = computed(() => {
  switch (props.api) {
    case 'deepResearch': return t('subviews.analysis.titleDeepResearch')
    case 'commitsResearch': return t('subviews.analysis.titleCommitsResearch')
    case 'weeklyReport': return t('subviews.analysis.titleWeeklyReport')
    default: return t('subviews.analysis.titleFlowChart')
  }
})
const statusState = computed(() => {
  if (isProcessing.value) return 'processing'
  if (success.value) return 'success'
  if (errorMessage.value) return 'error'
  return 'idle'
})

const markdownContent = ref('')
const isProcessing = ref(false)
const success = ref(false)
const scopeText = ref('')
let fileIds: number[] = []

// v2.7 resilience: 上游 LLM 退化检测（greedy decoding 死循环 → 重复 token）
//   - 连续 40 次相同 chunk → 判定退化，主动 cancel reader
//   - markdownContent 超过 256KB → 异常体量，提前断流
//   - 任何捕获到的错误都写入 errorMessage，UI 显示重试卡片
const errorMessage = ref('')
const MAX_CONTENT_BYTES = 256 * 1024

// —— 1. 初始化 Mermaid ——
mermaid.initialize({ startOnLoad: false, theme: 'default' })

// —— 2. 配置 MarkdownIt ——
const md = new MarkdownIt({ html: true, linkify: false })
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  const info = token.info.trim()
  if (info === 'mermaid') {
    const code = token.content.trim()
    return `<div class=\"mermaid\">${code}</div>`
  }
  return self.renderToken(tokens, idx, options, env)
}
const renderedMarkdown = computed(() => md.render(markdownContent.value))

// —— 辅助：去抖与定点渲染 ——
const lastRenderedMermaid = ref('')
let renderTimer: number | null = null
let streamingClosedFence = false

// normalizeMermaidCode 已下沉到 utils/mermaidNormalizer，测试见 tests/unit/mermaidNormalizer.test.mjs

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function extractMermaidCodeFromMarkdown(mdAll: string): { code: string; explanation: string } {
  const m = mdAll.match(/```mermaid\s*([\s\S]*?)```/)
  if (!m) return { code: '', explanation: '' }
  const code = (m[1] || '').trim()
  const explanation = mdAll.slice((m.index ?? 0) + m[0].length).trim()
  return { code, explanation }
}

function scheduleRenderMermaid() {
  if (renderTimer) {
    window.clearTimeout(renderTimer)
    renderTimer = null
  }
  isRenderingChart.value = true
  renderTimer = window.setTimeout(async () => {
    await renderMermaidOnce()
  }, 200)
}

async function renderMermaidOnce() {
  if (props.api !== 'flowChart') { isRenderingChart.value = false; return }
  // 以增量解析得到的 code 为准
  const rawCode = mermaidCode.value || extractMermaidCodeFromMarkdown(markdownContent.value).code
  const code = normalizeMermaidCode(rawCode)
  if (!code) { isRenderingChart.value = false; return }
  if (!streamingClosedFence) { isRenderingChart.value = false; return }
  if (code === lastRenderedMermaid.value) { isRenderingChart.value = false; return }

  // 大图懒加载策略
  const estimatedNodes = (code.match(/\w+\s*\[/g) || []).length
  const isLarge = code.length > 8000 || estimatedNodes > 120
  if (isLarge && !userConfirmLarge.value) {
    pendingLarge.value = true
    isRenderingChart.value = false
    return
  }
  pendingLarge.value = false

  try {
    mermaid.parse(code)
    const { svg } = await mermaid.render('mmd-' + Date.now(), code)
    if (mermaidContainer.value) {
      mermaidContainer.value.innerHTML = svg
      await nextTick()
        autoResizeDialog()
        applyZoom()
      // 记录已渲染代码，避免重复渲染
      lastRenderedMermaid.value = code
    }
  if (rawCode !== code) {
    console.warn('Mermaid 代码已规范化后渲染', {
      rawLength: rawCode.length,
      normalizedLength: code.length
    })
  }
  } catch (e) {
    const errMessage = (e as Error)?.message || String(e)
    console.error('Mermaid 解析失败:', e)
    console.error('Mermaid 代码片段:', code.split('\n').slice(0, 12).join('\n'))
    store.dispatch('snackbar/showSnackbar', {
      message: t('subviews.analysis.mermaidParseFail'),
      color: 'error'
    })
    if (mermaidContainer.value) {
      const safeMessage = escapeHtml(errMessage)
      const safeCode = escapeHtml(code)
      // 用 CSS class 替代写死颜色，dark mode 由 scoped <style> 的 @media 接管
      mermaidContainer.value.innerHTML = `
        <div class="mermaid-error">
          <div class="mermaid-error__title">${t('subviews.analysis.mermaidParseTitle')}</div>
          <div class="mermaid-error__reason">${t('subviews.analysis.mermaidParseReason', { message: safeMessage })}</div>
          <div class="mermaid-error__title">${t('subviews.analysis.mermaidSource')}</div>
          <pre class="mermaid-error__code">${safeCode}</pre>
        </div>
      `
    }
  } finally {
    isRenderingChart.value = false
  }
}

// —— 3. Mermaid 渲染观察 ——
watch(renderedMarkdown, async () => {
  if (props.api !== 'flowChart') return
  scheduleRenderMermaid()
})

watch(visible, (val) => {
  if (val) startStreaming()
  else reset()
})

async function exportDiagram() {
  if (!mermaidContainer.value) return
  
  // 查找包含完整内容的容器（flow-area包含mermaid图表和解释面板）
  const flowArea = mermaidContainer.value.closest('.flow-area')
  const targetElement = flowArea || mermaidContainer.value
  
  // 临时保存原始样式
  const originalStyles = new Map()
  const elementsToRestore = []
  
  // 处理可能的滚动容器，确保完整内容可见
  const scrollContainers = []
  let element = targetElement
  while (element && element !== document.body) {
    if (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth) {
      scrollContainers.push({
        element: element,
        scrollTop: element.scrollTop,
        scrollLeft: element.scrollLeft,
        overflow: element.style.overflow,
        maxHeight: element.style.maxHeight,
        maxWidth: element.style.maxWidth
      })
    }
    element = element.parentElement
  }
  
  try {
    console.log('导出前目标元素尺寸:', {
      clientWidth: targetElement.clientWidth,
      clientHeight: targetElement.clientHeight,
      scrollWidth: targetElement.scrollWidth,
      scrollHeight: targetElement.scrollHeight
    })
    
    // 临时移除滚动限制，让内容完全展开
    scrollContainers.forEach(container => {
      container.element.style.overflow = 'visible'
      container.element.style.maxHeight = 'none'
      container.element.style.maxWidth = 'none'
      container.element.style.minWidth = 'max-content'
      container.element.style.width = 'max-content'
      container.element.scrollTop = 0
      container.element.scrollLeft = 0
    })
    
    // 处理目标元素本身的宽度限制
    const targetOriginalStyles = {
      width: targetElement.style.width,
      maxWidth: targetElement.style.maxWidth,
      minWidth: targetElement.style.minWidth,
      overflow: targetElement.style.overflow,
      whiteSpace: targetElement.style.whiteSpace
    }
    
    targetElement.style.width = 'max-content'
    targetElement.style.maxWidth = 'none'
    targetElement.style.minWidth = 'max-content'
    targetElement.style.overflow = 'visible'
    targetElement.style.whiteSpace = 'nowrap'
    
    // 确保解释面板展开（如果存在）
    const explainPanel = targetElement.querySelector('.explain-panel')
    if (explainPanel) {
      originalStyles.set(explainPanel, {
        maxHeight: explainPanel.style.maxHeight,
        maxWidth: explainPanel.style.maxWidth,
        width: explainPanel.style.width,
        overflow: explainPanel.style.overflow
      })
      explainPanel.style.maxHeight = 'none'
      explainPanel.style.maxWidth = 'none'
      explainPanel.style.width = 'max-content'
      explainPanel.style.overflow = 'visible'
      elementsToRestore.push(explainPanel)
    }
    
    // 处理mermaid容器的宽度
    if (mermaidContainer.value) {
      originalStyles.set(mermaidContainer.value, {
        width: mermaidContainer.value.style.width,
        maxWidth: mermaidContainer.value.style.maxWidth,
        minWidth: mermaidContainer.value.style.minWidth
      })
      mermaidContainer.value.style.width = 'max-content'
      mermaidContainer.value.style.maxWidth = 'none'
      mermaidContainer.value.style.minWidth = 'max-content'
      elementsToRestore.push(mermaidContainer.value)
    }
    
    // 等待一小段时间让布局稳定
    await new Promise(resolve => setTimeout(resolve, 200))
    
    console.log('导出时目标元素尺寸:', {
      clientWidth: targetElement.clientWidth,
      clientHeight: targetElement.clientHeight,
      scrollWidth: targetElement.scrollWidth,
      scrollHeight: targetElement.scrollHeight
    })
    
    const canvas = await html2canvas(targetElement, {
      scale: 2,
      backgroundColor: 'white',
      useCORS: true,
      allowTaint: true,
      scrollX: 0,
      scrollY: 0,
      width: targetElement.scrollWidth,
      height: targetElement.scrollHeight,
      windowWidth: targetElement.scrollWidth,
      windowHeight: targetElement.scrollHeight
    })
    
    // 恢复目标元素样式
    Object.assign(targetElement.style, targetOriginalStyles)
    
    canvas.toBlob(blob => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = scopeText.value + '.png'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    })
    
  } finally {
    // 恢复原始样式
    scrollContainers.forEach(container => {
      container.element.style.overflow = container.overflow
      container.element.style.maxHeight = container.maxHeight
      container.element.style.maxWidth = container.maxWidth
      container.element.style.minWidth = ''
      container.element.style.width = ''
      container.element.scrollTop = container.scrollTop
      container.element.scrollLeft = container.scrollLeft
    })
    
    elementsToRestore.forEach(element => {
      const styles = originalStyles.get(element)
      if (styles) {
        element.style.maxHeight = styles.maxHeight || ''
        element.style.maxWidth = styles.maxWidth || ''
        element.style.width = styles.width || ''
        element.style.overflow = styles.overflow || ''
      }
    })
  }
}

function confirmRenderLarge() {
  userConfirmLarge.value = true
  scheduleRenderMermaid()
}

const reset = () => {
  scopeText.value = ''
  markdownContent.value = ''
  isProcessing.value = false
  success.value = false
  lastRenderedMermaid.value = ''
  if (renderTimer) {
    window.clearTimeout(renderTimer)
    renderTimer = null
  }
  streamingClosedFence = false
  fileIds = []
  mermaidCode.value = ''
  mermaidExplanation.value = ''
  pendingLarge.value = false
  userConfirmLarge.value = false
  errorMessage.value = ''
  if (hoverTimer) { window.clearTimeout(hoverTimer); hoverTimer = null }
}

async function restartStreaming() {
  reset()
  await startStreaming()
}

async function deleteReport() {
  if (!confirm(t('subviews.analysis.confirmDelete'))) return
  for (let fileIdsKey in fileIds) {
    console.log('delete ', fileIds[fileIdsKey])
    await deleteFile(fileIds[fileIdsKey]).then(
      () => { store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.deleteOk'), color: 'success' }) },
      () => { store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.deleteFail'), color: 'error' }) }
    )
  }
  close()
  reset()
  store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.reportDeleted'), color: 'info' })
}

async function renderingMermaid() {
  if (props.api !== 'flowChart') return
  streamingClosedFence = true
  await renderMermaidOnce()
}

async function startStreaming() {
  // v2.7 fix: 幂等保护。SpaceLensV2 共享 modal 时，watch(visible) 在某些
  // 场景下可能因 v-dialog 过渡中 modelValue 短暂抖动而二次触发，造成
  // 并行 SSE 写到同一个 markdownContent，最终渲染破裂（解释计数为 0）。
  if (isProcessing.value) {
    console.warn('[AnalysisReportModal] 拒绝并发 startStreaming（已有流式任务进行中）')
    return
  }
  isProcessing.value = true
  success.value = false
  try {
    const repoID = parseInt(props.repoID)
    const without_code = !props.wholeCode
    let response
    if (props.api  === 'deepResearch') {
      store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.asyncCodeReport', { scope: scopeText.value }), color: 'info' })
      response = await deepResearch(repoID, props.targetPath, without_code, true, props.config)
    } else if (props.api === 'commitsResearch') {
      store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.asyncCommitReport', { scope: scopeText.value }), color: 'info' })
      response = await commitsResearch(repoID, props.commitRecord, true)
    } else if (props.api === 'weeklyReport') {
      store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.asyncGeneric', { scope: scopeText.value }), color: 'info' })
      response = await generateWeeklyReport(repoID, props.startTime ?? '', props.endTime ?? '', true)
    } else {
      store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.asyncFlowChart', { scope: scopeText.value }), color: 'info' })
      response = await flowChart(repoID, props.targetPath, without_code, true, props.config)
    }
    if (!response.body) throw new Error('Streaming not supported')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    // v2.7 resilience: 退化检测局部状态
    //   单 chunk 维度太细（"量化"/"模型"/" --> " 轮转），用累计 buffer 的行级 + 边级滑窗
    let aborted = false
    let lastDetectAt = 0  // 节流：每 N 字节才检一次

    const abortWithReason = async (reason: string) => {
      if (aborted) return
      aborted = true
      errorMessage.value = reason
      try { await reader.cancel() } catch { /* ignore */ }
    }

    // 在累计 markdown 上检测退化模式
    //   1. 最后 30 个非空 trimmed 行高度同质（unique ≤ 2）→ 行级死循环
    //   2. 最近 1KB 内 mermaid 自环边 (X --> X 形式) 出现 ≥ 15 次 → 边级死循环
    const detectDegeneration = (): string | null => {
      const md = markdownContent.value
      // 1) 行级
      const lines = md.split('\n').map((l) => l.trim()).filter(Boolean)
      if (lines.length >= 30) {
        const tail = lines.slice(-30)
        const uniq = new Set(tail)
        if (uniq.size <= 2) {
          const sample = [...uniq][0] || ''
          return `检测到模型生成进入行级重复循环（最近 30 行只有 ${uniq.size} 种形式，例："${sample.slice(0, 40)}"），已主动中断。建议换模型或调高 frequency_penalty。`
        }
      }
      // 2) 自环边：A --> A 形式
      const tailChunk = md.slice(-2048)
      const edgeRe = /([^\s\->|()\[\]{}]+)\s*-->\s*([^\s\->|()\[\]{}\n]+)/g
      let m: RegExpExecArray | null
      let selfLoop = 0
      let sampleEdge = ''
      while ((m = edgeRe.exec(tailChunk)) !== null) {
        if (m[1] === m[2]) {
          selfLoop += 1
          if (!sampleEdge) sampleEdge = `${m[1]} --> ${m[2]}`
        }
      }
      if (selfLoop >= 15) {
        return `检测到 Mermaid 自环边重复（"${sampleEdge}" × ${selfLoop}），模型已陷入退化循环，主动中断。`
      }
      return null
    }

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const events = buffer.split('\n\n')
      buffer = events.pop() || ''
      for (const evt of events) {
        const raw = evt.split('\n').filter(line => line.startsWith('data:'))
          .map(line => line.slice(5)).join('')
        if (!raw) continue
        const data = JSON.parse(raw)
        if (data.title) { scopeText.value += data.title }
        if (data.error || data.err || data.errorMessage) {
          await abortWithReason(String(data.error || data.err || data.errorMessage))
          break
        }
        if (data.answer) {
          markdownContent.value += data.answer
          // buffer 上限保护
          if (markdownContent.value.length > MAX_CONTENT_BYTES) {
            await abortWithReason(
              `生成内容超过 ${Math.round(MAX_CONTENT_BYTES / 1024)} KB，疑似上游异常输出，已主动中断。`
            )
            break
          }
          // 退化检测：节流（每新增 512 字节才扫一次，避免每 token 跑正则）
          if (markdownContent.value.length - lastDetectAt >= 512) {
            lastDetectAt = markdownContent.value.length
            const reason = detectDegeneration()
            if (reason) { await abortWithReason(reason); break }
          }
          if (props.api === 'flowChart') {
            const { code, explanation } = extractMermaidCodeFromMarkdown(markdownContent.value)
            mermaidCode.value = code
            mermaidExplanation.value = explanation
            const fenceCount = (markdownContent.value.match(/```mermaid|```/g) || []).length
            streamingClosedFence = fenceCount >= 2 && fenceCount % 2 === 0
            if (streamingClosedFence) scheduleRenderMermaid()
          }
        }
        if (data.status === 200) {
          await renderingMermaid()
          if (data.data && data.data.md_file_id !== 0) { fileIds.push(data.data.md_file_id) }
          if (data.data && data.data.doc_file_id !== 0) { fileIds.push(data.data.doc_file_id) }
          success.value = true
          isProcessing.value = false
          reader.cancel()
          break
        }
      }
      if (aborted || !isProcessing.value) break
    }

    if (buffer.trim()) {
      // 后端可能在最后追加非 SSE 协议的错误文本（如 "流式生成失败: ..."），
      // 不能 strict JSON.parse；先尝试 parse，失败则当成错误文本提取
      const tail = buffer.trim()
      try {
        const data = JSON.parse(tail)
        if (data.answer) markdownContent.value += data.answer
        if (data.status === 200) success.value = true
      } catch {
        // 从尾部抓取后端错误文本（关键标志：失败 / failed / error）
        const m = tail.match(/(流式生成失败[^\n]*|failed[^\n]*|error[^\n]*)/i)
        if (m && !errorMessage.value) {
          errorMessage.value = t('subviews.analysis.backendErrorPrefix', { message: m[1] })
        }
      }
    }

    // 关键修复：流正常 done 但没收到 status=200 → 上游连接被掐
    //   这种情况下 catch 不会触发，errorMessage 不设置就会掉进 "等待生成…" 死分支
    if (!success.value && !aborted && !errorMessage.value) {
      errorMessage.value = t('subviews.analysis.upstreamCutoff')
    }
  } catch (error) {
    console.error('流式解析失败:', error)
    if (!errorMessage.value) {
      const msg = (error as Error)?.message || String(error)
      errorMessage.value = t('subviews.analysis.streamException', { message: msg })
    }
  } finally {
    isProcessing.value = false
    store.dispatch('snackbar/showSnackbar', {
      message: success.value
        ? (props.api === 'deepResearch' ? t('subviews.analysis.successDeepResearch') :
           props.api === 'commitsResearch' ? t('subviews.analysis.successCommitsResearch') :
           props.api === 'weeklyReport' ? t('subviews.analysis.successWeekly') : t('subviews.analysis.successFlow'))
        : (props.api === 'deepResearch' ? t('subviews.analysis.failDeepResearch') :
           props.api === 'commitsResearch' ? t('subviews.analysis.failCommitsResearch') :
           props.api === 'weeklyReport' ? t('subviews.analysis.failWeekly') : t('subviews.analysis.failFlow')),
      color: success.value ? 'success' : 'error'
    })
  }
}

function close() {
  if (isProcessing.value == true && props.api!== 'flowChart') {
    store.dispatch('snackbar/showSnackbar', { message: t('subviews.analysis.waitCurrent'), color: 'error' })
    return
  }
  visible.value = false
}

onUnmounted(() => {
  if (renderTimer) window.clearTimeout(renderTimer)
  if (hoverTimer) window.clearTimeout(hoverTimer)
})
</script>

<style scoped>
/* ============================================================
 * v2.9: AnalysisReportModal 整体翻新（spec-002 P-final）
 * 命名空间 .amx — 全部走 gh-* token，自动跟随主题
 * ============================================================ */
.amx {
  display: flex;
  flex-direction: column;
  background-color: var(--gh-bg-0);
  color: var(--gh-text-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-lg, 8px);
  box-shadow: var(--gh-shadow-xl);
  font-family: var(--gh-font-sans);
  overflow: hidden;
}

/* Header */
.amx__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: var(--gh-space-4, 16px) var(--gh-space-5, 20px);
  background-color: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.amx__title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.amx__title-icon {
  width: 36px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background-color: var(--gh-brand-subtle);
  color: var(--gh-brand);
  border-radius: var(--gh-radius-md, 6px);
  flex-shrink: 0;
}
.amx__title-icon .mdi {
  font-size: 20px;
}

.amx__title {
  margin: 0;
  font-size: var(--gh-text-lg, 18px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.amx__scope {
  font-size: var(--gh-text-xs, 11px);
  font-family: var(--gh-font-mono, monospace);
  color: var(--gh-text-3);
  padding: 2px 8px;
  background-color: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm, 4px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 360px;
}

.amx__close {
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--gh-radius-sm, 4px);
  color: var(--gh-text-3);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}
.amx__close:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
  border-color: var(--gh-border);
}
.amx__close .mdi {
  font-size: 18px;
}

/* Status bar */
.amx__status {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--gh-space-3, 12px) var(--gh-space-5, 20px);
  border-bottom: 1px solid var(--gh-border-subtle);
  font-size: var(--gh-text-sm, 13px);
  background-color: var(--gh-bg-1);
}
.amx__status[data-state='processing'] {
  background-color: var(--gh-info-subtle);
}
.amx__status[data-state='success'] {
  background-color: var(--gh-success-subtle);
}
.amx__status[data-state='error'] {
  background-color: var(--gh-error-subtle);
}

.amx__status-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid var(--gh-border);
  border-top-color: var(--gh-brand);
  border-radius: 50%;
  animation: amx-spin 0.8s linear infinite;
  flex-shrink: 0;
}
@keyframes amx-spin {
  to { transform: rotate(360deg); }
}

.amx__status-icon {
  font-size: 18px;
  color: var(--gh-text-3);
}
.amx__status-icon--ok {
  color: var(--gh-success);
}
.amx__status-icon--err {
  color: var(--gh-error);
}

.amx__status-text {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  color: var(--gh-text-1);
  min-width: 0;
  flex: 1;
}
.amx__status-text strong {
  font-weight: var(--gh-weight-semibold, 600);
}
.amx__status-text--muted {
  color: var(--gh-text-3);
}
.amx__status-text--err {
  color: var(--gh-error);
  white-space: normal;
  word-break: break-word;
}
.amx__status-hint {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.amx__actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.amx__hint {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

/* Buttons */
.amx__btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm, 4px);
  background-color: transparent;
  color: var(--gh-text-2);
  cursor: pointer;
  text-decoration: none;
  transition:
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}
.amx__btn:hover {
  color: var(--gh-text-1);
  border-color: var(--gh-border-strong);
  background-color: var(--gh-bg-2);
}
.amx__btn .mdi {
  font-size: 14px;
}
.amx__btn--ghost {
  /* default already ghost */
}
.amx__btn--primary {
  background-color: var(--gh-brand);
  color: #fff;
  border-color: var(--gh-brand);
}
.amx__btn--primary:hover {
  background-color: var(--gh-brand-hover);
  color: #fff;
  border-color: var(--gh-brand-hover);
}
.amx__btn--danger {
  color: var(--gh-error);
  border-color: var(--gh-error);
}
.amx__btn--danger:hover {
  background-color: var(--gh-error-subtle);
  color: var(--gh-error);
}

/* Body */
.amx__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: var(--gh-space-4, 16px) var(--gh-space-5, 20px) var(--gh-space-6, 24px);
  max-height: 70vh;
  background-color: var(--gh-bg-0);
}

/* Flowchart */
.amx__flow {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-3, 12px);
}
.amx__flow-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: var(--gh-space-2, 8px);
  border-bottom: 1px dashed var(--gh-border-subtle);
  flex-wrap: wrap;
}
.amx__flow-spinner {
  display: inline-block;
  width: 14px;
  height: 14px;
  margin-left: 4px;
  border: 2px solid var(--gh-border);
  border-top-color: var(--gh-brand);
  border-radius: 50%;
  animation: amx-spin 0.8s linear infinite;
}

.amx__flow-explain {
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 6px);
  max-height: 40vh;
  overflow: auto;
}
.amx__flow-explain-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  background-color: var(--gh-bg-2);
  border-bottom: 1px solid var(--gh-border-subtle);
}
.amx__flow-explain-head .mdi {
  font-size: 14px;
  color: var(--gh-brand);
}
.amx__flow-explain-list {
  list-style: disc;
  padding: 12px 16px 12px 32px;
  margin: 0;
  color: var(--gh-text-2);
  font-size: var(--gh-text-sm, 13px);
  line-height: 1.65;
}
.amx__flow-explain-empty {
  padding: 16px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs, 11px);
  font-style: italic;
}

.amx__flow-canvas {
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 6px);
  padding: 16px;
  min-height: 360px;
  overflow: auto;
  position: relative;
  text-align: left;
}

/* === amx: mermaid 解析失败错误盒子（innerHTML 注入） === */
.amx :deep(.mermaid-error) {
  padding: 12px;
  border: 1px solid var(--gh-error);
  background-color: var(--gh-error-subtle);
  color: var(--gh-text-1);
  border-radius: var(--gh-radius-md, 6px);
}
.amx :deep(.mermaid-error__title) {
  font-weight: 600;
  margin-bottom: 6px;
  color: var(--gh-error);
}
.amx :deep(.mermaid-error__reason) {
  margin-bottom: 8px;
  color: var(--gh-text-2);
}
.amx :deep(.mermaid-error__code) {
  white-space: pre-wrap;
  background-color: var(--gh-md-code-block-bg, var(--gh-bg-1));
  padding: 10px;
  border-radius: var(--gh-radius-sm, 4px);
  border: 1px solid var(--gh-border);
  color: var(--gh-text-1);
  max-height: 280px;
  overflow: auto;
  font-family: var(--gh-font-mono, monospace);
  font-size: 12px;
}

/* fp-md 在 .amx 下放宽 */
.amx :deep(.analysis-fp-md) {
  max-width: none;
  margin: 0;
  padding: 8px 4px 24px;
}

/* === legacy: analysis-modal__shell 兼容（保留以防旧 path） === */
.analysis-modal__shell {
  background-color: var(--gh-bg-0, #ffffff);
  color: var(--gh-text-1, #1f2328);
  border: 1px solid var(--gh-border-subtle, transparent);
}

/* fp-md 默认 max-width 70ch + 居中 padding 32/24/96 是给文件枢纽全屏 reader 用的；
   modal 里需要撑满可用宽度并收紧 padding */
.analysis-modal__shell :deep(.analysis-fp-md) {
  max-width: none;
  margin: 0;
  padding: 8px 16px 24px;
}

/* Header & status bar bottom borders (override tailwind's hardcoded gray-200) */
.analysis-modal__shell :deep(.border-b) {
  border-bottom-color: var(--gh-border-subtle) !important;
}

/* Title color */
.analysis-modal__shell :deep(h3) {
  color: var(--gh-text-1);
}

/* Status text in waiting / processing / error states should adapt */
.analysis-modal__shell :deep(.text-gray-500),
.analysis-modal__shell :deep(.text-gray-600),
.analysis-modal__shell :deep(.text-grey-lighten-1) {
  color: var(--gh-text-3) !important;
}

/* Close button icon */
.analysis-modal__shell :deep(.text-gray-500.hover\:text-gray-800:hover) {
  color: var(--gh-text-1) !important;
}

/* === Mermaid 解析失败错误框 (innerHTML 注入，需要全局选择器) === */
.analysis-modal__shell :deep(.mermaid-error) {
  padding: 12px;
  border: 1px solid var(--gh-error);
  background-color: var(--gh-error-subtle);
  color: var(--gh-text-1);
  border-radius: var(--gh-radius-md, 8px);
}
.analysis-modal__shell :deep(.mermaid-error__title) {
  font-weight: 600;
  margin-bottom: 6px;
  color: var(--gh-error);
}
.analysis-modal__shell :deep(.mermaid-error__reason) {
  margin-bottom: 8px;
  color: var(--gh-text-2);
}
.analysis-modal__shell :deep(.mermaid-error__code) {
  white-space: pre-wrap;
  background-color: var(--gh-md-code-block-bg, var(--gh-bg-1));
  padding: 10px;
  border-radius: var(--gh-radius-sm, 4px);
  border: 1px solid var(--gh-border);
  color: var(--gh-text-1);
  max-height: 280px;
  overflow: auto;
  font-family: var(--gh-font-mono, monospace);
  font-size: 12px;
}

/* === 流程图解释 a-card / a-button (Ant Design) 暗色适配 === */
.analysis-modal__shell :deep(.ant-card),
.analysis-modal__shell :deep(.ant-card-head),
.analysis-modal__shell :deep(.ant-card-body) {
  background-color: var(--gh-bg-1) !important;
  color: var(--gh-text-1) !important;
  border-color: var(--gh-border) !important;
}
.analysis-modal__shell :deep(.ant-card-head-title) {
  color: var(--gh-text-1) !important;
}
.analysis-modal__shell :deep(.ant-btn) {
  background-color: transparent;
  color: var(--gh-text-2);
  border-color: var(--gh-border);
}
.analysis-modal__shell :deep(.ant-btn:hover) {
  color: var(--gh-brand);
  border-color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
}
.analysis-modal__shell :deep(.ant-btn.ant-btn-text) {
  border-color: transparent;
  background-color: transparent;
  color: var(--gh-text-2);
}
.analysis-modal__shell :deep(.ant-btn.ant-btn-text:hover) {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.mermaid-draggable {
  user-select: none;
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none;
}

.mermaid-draggable svg {
  transition: transform 0.1s ease-out;
}

.mermaid-draggable:active {
  cursor: grabbing !important;
}

/* Tooltip 已移除 */


/* Markdown内容样式 */
.markdown-content {
  padding: 10px;
  background-color: #f9f9f9;
  border-radius: 4px;
  line-height: 1.6;
}

.markdown-content :deep(h1),
.markdown-content :deep(h2),
.markdown-content :deep(h3),
.markdown-content :deep(h4),
.markdown-content :deep(h5),
.markdown-content :deep(h6) {
  margin-top: 16px;
  margin-bottom: 8px;
  font-weight: 600;
}

.markdown-content :deep(p) {
  margin-bottom: 12px;
}

.markdown-content :deep(ul),
.markdown-content :deep(ol) {
  padding-left: 24px;
  margin-bottom: 12px;
}

.markdown-content :deep(code) {
  background-color: #eee;
  padding: 2px 4px;
  border-radius: 3px;
  font-family: monospace;
}

.markdown-content :deep(pre) {
  background-color: #f0f0f0;
  padding: 12px;
  border-radius: 4px;
  overflow-x: auto;
  margin-bottom: 16px;
}

.markdown-content :deep(blockquote) {
  border-left: 4px solid #ddd;
  padding-left: 16px;
  color: #666;
  margin: 12px 0;
}

.markdown-content :deep(a) {
  color: #0366d6;
  text-decoration: none;
}

.markdown-content :deep(a:hover) {
  text-decoration: underline;
}

.markdown-content :deep(table) {
  border-collapse: collapse;
  width: 100%;
  margin-bottom: 16px;
}

.markdown-content :deep(th),
.markdown-content :deep(td) {
  border: 1px solid #ddd;
  padding: 8px;
  text-align: left;
}

.markdown-content :deep(th) {
  background-color: #f2f2f2;
}

@media (prefers-color-scheme: dark) {
  /* 模块基本信息卡片夜间模式 */
  .detail-section .v-card.mb-4.pa-3 {
    background-color: #23272e !important;
    color: #e6e6e6 !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
    border: 1px solid #2d333b;
  }
  .detail-section .v-card.mb-4.pa-3 h3 {
    color: #fff !important;
  }
  .detail-section .v-card.mb-4.pa-3 p,
  .detail-section .v-card.mb-4.pa-3 strong {
    color: #e6e6e6 !important;
  }
  .detail-section .v-card.mb-4.pa-3 .v-icon {
    filter: brightness(1.1);
  }
}

@media (prefers-color-scheme: dark) {
  .markdown-content {
    background-color: #23272e;
    color: #e6e6e6;
  }

  .markdown-content :deep(h1),
  .markdown-content :deep(h2),
  .markdown-content :deep(h3),
  .markdown-content :deep(h4),
  .markdown-content :deep(h5),
  .markdown-content :deep(h6) {
    color: #fff;
  }

  .markdown-content :deep(p) {
    color: #e6e6e6;
  }

  .markdown-content :deep(ul),
  .markdown-content :deep(ol) {
    color: #e6e6e6;
  }

  .markdown-content :deep(code) {
    background-color: #2d333b;
    color: #ffea70;
  }

  .markdown-content :deep(pre) {
    background-color: #23272e;
    color: #e6e6e6;
  }

  .markdown-content :deep(blockquote) {
    border-left: 4px solid #444c56;
    color: #b3bac5;
    background: rgba(255, 255, 255, 0.02);
  }

  .markdown-content :deep(a) {
    color: #58a6ff;
  }

  .markdown-content :deep(a:hover) {
    color: #91caff;
  }

  .markdown-content :deep(table) {
    background-color: #23272e;
    color: #e6e6e6;
  }

  .markdown-content :deep(th),
  .markdown-content :deep(td) {
    border: 1px solid #444c56;
    background-color: #23272e;
    color: #e6e6e6;
  }

  .markdown-content :deep(th) {
    background-color: #2d333b;
    color: #fff;
  }
}

</style>
