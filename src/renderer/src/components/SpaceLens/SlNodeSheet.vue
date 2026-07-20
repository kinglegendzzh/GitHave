<script setup>
/**
 * SlNodeSheet — 节点详情右侧 sheet
 *
 * spec-002 v2 C5 ship；v2.6 polish 加齐操作项 + 接入索引状态/函数列表 AI 摘要。
 *
 * 状态来源：useSpaceLens().activeNodeSheet（设置 = 显示）。
 *
 * 内容（分区）：
 *   - 路径 + 复制路径
 *   - 概览（大小 / 文件总数 / 直接子项）
 *   - 索引摘要（loading / 已索引 N 函数 + 函数列表 / 未索引 [一键构建]）
 *   - 操作（与右键菜单一致）：
 *     ▶ 钻取本节点（仅目录）
 *     ▶ 从代码视窗打开
 *     ▶ 在 IDE 中打开
 *     ▶ 生成代码分析报告（→ AnalysisReportModal）
 *     ▶ 解释并生成流程图（→ AnalysisReportModal）
 *     ▶ 构建索引（current path 同 v1 checkIndexStatus4Toolbar 同款）
 *     ▶ 检查/刷新索引状态
 *     ▶ 复制路径
 */
import { computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

const { t } = useI18n()

defineOptions({ name: 'SlNodeSheet' })

const router = useRouter()
const store = useSpaceLens()

const open = computed(() => !!store.activeNodeSheet)
const node = computed(() => store.activeNodeSheet)

// v2.6: 打开 sheet 时自动拉索引状态
watch(
  () => node.value?.path,
  (p) => {
    if (p) store.loadIndexStatus(p).catch(() => {})
  },
  { immediate: true }
)

const sizeText = computed(() => {
  const kb = node.value?.size || 0
  if (kb < 1024) return `${kb} KB`
  return `${(kb / 1024).toFixed(2)} MB`
})

const indexStatus = computed(() => {
  if (!node.value?.path) return null
  return store.indexStatusCache.get(node.value.path) || null
})

const indexLabel = computed(() => {
  const s = indexStatus.value
  if (!s) return t('subviews.sl.nodeSheet.loadingIndex')
  if (s.loading) return t('subviews.sl.nodeSheet.checkingIndex')
  if (s.hasIndex) return t('subviews.sl.nodeSheet.indexedStat', { fn: s.totalFunctions, file: s.totalFiles })
  return t('subviews.sl.nodeSheet.notIndexed')
})

// v2.7: AI 模块描述（来自 modules.current 或函数描述拼接）
const aiDescription = computed(() => indexStatus.value?.aiDescription || '')

const indexTone = computed(() => {
  const s = indexStatus.value
  if (!s || s.loading) return 'info'
  return s.hasIndex ? 'success' : 'warning'
})

// 函数列表（按 file 分组）— 用于 AI 摘要区
const functionGroups = computed(() => {
  const fns = indexStatus.value?.functions || []
  if (!Array.isArray(fns) || fns.length === 0) {
    // 也许是 v1 格式：functions = { 'file.go': [{name, ...}] }
    const obj = indexStatus.value?.functions
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      return Object.entries(obj)
        .slice(0, 5)
        .map(([file, list]) => ({
          file,
          items: (list || []).slice(0, 6)
        }))
    }
    return []
  }
  // 数组格式：按 file_path 分组
  const groups = new Map()
  for (const f of fns.slice(0, 30)) {
    const file = f.file_path || f.file || '(unknown)'
    if (!groups.has(file)) groups.set(file, [])
    groups.get(file).push(f)
  }
  return Array.from(groups.entries())
    .slice(0, 5)
    .map(([file, items]) => ({ file, items: items.slice(0, 6) }))
})

function close() {
  store.closeNodeSheet()
}

function drillIntoNode() {
  if (!node.value?.path) return
  store.drillDownByPath(node.value.path)
  close()
}

function jumpToFinder() {
  if (!node.value?.path) return
  router.push({ name: 'finder', params: { localPath: node.value.path } }).catch(() => {})
  close()
}

// v2.7: 替代之前的"router push /ide"，改用外部 IDE 协议唤起
// shell.openExternal 接收 vscode://, idea:// 等系统协议，OS 路由到对应 app
const EXTERNAL_IDES = [
  {
    id: 'vscode',
    name: 'VS Code',
    proto: 'vscode://file/',
    bg: '#0078d4',
    fg: '#ffffff',
    glyph: 'V'
  },
  {
    id: 'cursor',
    name: 'Cursor',
    proto: 'cursor://file/',
    bg: '#000000',
    fg: '#ffffff',
    glyph: 'C'
  },
  {
    id: 'idea',
    name: 'IntelliJ IDEA',
    proto: 'idea://open?file=',
    bg: '#000000',
    fg: '#ff318c',
    glyph: 'IJ'
  },
  {
    id: 'webstorm',
    name: 'WebStorm',
    proto: 'webstorm://open?file=',
    bg: '#000000',
    fg: '#00cdd7',
    glyph: 'WS'
  },
  {
    id: 'pycharm',
    name: 'PyCharm',
    proto: 'pycharm://open?file=',
    bg: '#000000',
    fg: '#21d789',
    glyph: 'PC'
  },
  {
    id: 'goland',
    name: 'GoLand',
    proto: 'goland://open?file=',
    bg: '#000000',
    fg: '#08c8e8',
    glyph: 'GL'
  }
]

function openInExternalIDE(ide) {
  if (!node.value?.path) return
  const url = `${ide.proto}${node.value.path}`
  try {
    if (window.electron?.shell?.openExternal) {
      window.electron.shell.openExternal(url)
      store.showToast?.(t('subviews.sl.nodeSheet.openedIde', { name: ide.name }), 'info', 1500)
    } else {
      store.showToast?.(t('subviews.sl.nodeSheet.shellFail'), 'error', 2000)
    }
  } catch (err) {
    console.warn('[openInExternalIDE] failed:', err)
    store.showToast?.(t('subviews.sl.nodeSheet.ideNotInstalled', { name: ide.name }), 'warning', 2500)
  }
  close()
}

function generateReport() {
  if (!node.value) return
  close()
  store.startAnalysisAtPath('deepResearch', node.value)
}

function generateFlowChart() {
  if (!node.value) return
  close()
  store.startAnalysisAtPath('flowChart', node.value)
}

function buildIndex() {
  if (!node.value?.path) return
  store.openSheet('index', { path: node.value.path })
  // NodeSheet 与 ActionSheet 互斥，openSheet 内部已 closeNodeSheet
}

async function refreshIndex() {
  if (!node.value?.path) return
  store.indexStatusCache.delete(node.value.path)
  store.indexStatusCache = new Map(store.indexStatusCache)
  const s = await store.loadIndexStatus(node.value.path)
  if (s?.hasIndex) {
    store.showToast?.(t('subviews.sl.nodeSheet.indexedStat', { fn: s.totalFunctions, file: s.totalFiles }), 'success', 2500)
  } else {
    store.showToast?.(t('subviews.sl.nodeSheet.notIndexed'), 'warning', 2500)
  }
}

function copyPath() {
  if (!node.value?.path) return
  if (navigator?.clipboard?.writeText) {
    navigator.clipboard
      .writeText(node.value.path)
      .then(() => store.showToast?.(t('subviews.sl.nodeSheet.copyPathOk'), 'success', 1500))
      .catch(() => store.showToast?.(t('subviews.sl.nodeSheet.copyPathFail'), 'error', 1500))
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="sl-ns-slide">
      <div v-if="open" class="sl-ns">
        <div class="sl-ns__backdrop" @click="close"></div>
        <aside class="sl-ns__panel" role="dialog" :aria-label="$t('subviews.sl.nodeSheet.panelAria')">
          <header class="sl-ns__header">
            <div class="sl-ns__header-icon">
              <i
                :class="[
                  'mdi',
                  node?.isDirectory ? 'mdi-folder-open-outline' : 'mdi-file-document-outline'
                ]"
                aria-hidden="true"
              ></i>
            </div>
            <div class="sl-ns__header-text">
              <h2 class="sl-ns__title">{{ node?.name || $t('subviews.sl.nodeSheet.unnamed') }}</h2>
              <p class="sl-ns__subtitle">
                {{ node?.isDirectory ? $t('subviews.sl.nodeSheet.typeDir') : $t('subviews.sl.nodeSheet.typeFile') }} · {{ $t('subviews.sl.nodeSheet.depth') }} {{ node?.depth || 0 }}
              </p>
            </div>
            <button type="button" class="sl-ns__close" :aria-label="$t('subviews.sl.nodeSheet.close')" @click="close">
              <i class="mdi mdi-close" aria-hidden="true"></i>
            </button>
          </header>

          <div class="sl-ns__body">
            <!-- 位置 -->
            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">{{ $t('subviews.sl.nodeSheet.secLocation') }}</h3>
              <div class="sl-ns__path-row">
                <code class="sl-ns__path">{{ node?.path || $t('subviews.sl.nodeSheet.rootPath') }}</code>
                <button type="button" class="sl-ns__icon-btn" :title="$t('subviews.sl.nodeSheet.copyPath')" @click="copyPath">
                  <i class="mdi mdi-content-copy" aria-hidden="true"></i>
                </button>
              </div>
            </section>

            <!-- 概览 -->
            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">{{ $t('subviews.sl.nodeSheet.secOverview') }}</h3>
              <div class="sl-ns__stats">
                <div class="sl-ns__stat">
                  <span class="sl-ns__stat-label">{{ $t('subviews.sl.nodeSheet.size') }}</span>
                  <span class="sl-ns__stat-value">{{ sizeText }}</span>
                </div>
                <div v-if="node?.isDirectory" class="sl-ns__stat">
                  <span class="sl-ns__stat-label">文件总数</span>
                  <span class="sl-ns__stat-value">{{ node?.count || 0 }}</span>
                </div>
                <div v-if="node?.isDirectory" class="sl-ns__stat">
                  <span class="sl-ns__stat-label">直接子项</span>
                  <span class="sl-ns__stat-value">{{ node?.children || 0 }}</span>
                </div>
              </div>
            </section>

            <!-- 索引摘要（含函数列表） -->
            <section class="sl-ns__section">
              <div class="sl-ns__section-title-row">
                <h3 class="sl-ns__section-title">AI 索引摘要</h3>
                <span class="sl-ns__chip" :data-tone="indexTone">{{ indexLabel }}</span>
              </div>

              <div v-if="!indexStatus || indexStatus.loading" class="sl-ns__hint">
                <i class="mdi mdi-loading mdi-spin" aria-hidden="true"></i>
                正在读取索引状态…
              </div>

              <div v-else-if="!indexStatus.hasIndex" class="sl-ns__hint sl-ns__hint--warn">
                <i class="mdi mdi-database-off-outline" aria-hidden="true"></i>
                <span>此路径未建立索引。点击下方"构建索引"即可生成。</span>
              </div>

              <div v-else>
                <!-- v2.7: AI 模块描述（高亮卡片，作为主体内容） -->
                <div v-if="aiDescription" class="sl-ns__ai-card">
                  <div class="sl-ns__ai-head">
                    <i class="mdi mdi-creation" aria-hidden="true"></i>
                    <span>AI 模块描述</span>
                  </div>
                  <p class="sl-ns__ai-body">{{ aiDescription }}</p>
                </div>

                <div class="sl-ns__index-meta">
                  <div class="sl-ns__index-cell">
                    <span class="sl-ns__index-num">{{ indexStatus.totalFunctions }}</span>
                    <span class="sl-ns__index-tag">函数</span>
                  </div>
                  <div class="sl-ns__index-cell">
                    <span class="sl-ns__index-num"
                      >{{ indexStatus.totalFiles
                      }}<span class="sl-ns__index-num-sub">/{{ indexStatus.realFiles }}</span></span
                    >
                    <span class="sl-ns__index-tag">文件已索引</span>
                  </div>
                </div>

                <div v-if="functionGroups.length" class="sl-ns__fn-groups">
                  <div v-for="g in functionGroups" :key="g.file" class="sl-ns__fn-group">
                    <div class="sl-ns__fn-file">
                      <i class="mdi mdi-file-code-outline" aria-hidden="true"></i>
                      <code>{{ g.file }}</code>
                    </div>
                    <ul class="sl-ns__fn-list">
                      <li v-for="(fn, i) in g.items" :key="i" class="sl-ns__fn-item">
                        <i class="mdi mdi-function" aria-hidden="true"></i>
                        <span class="sl-ns__fn-name">{{
                          fn.function_name || fn.name || 'fn'
                        }}</span>
                        <span v-if="fn.start_line" class="sl-ns__fn-line"
                          >L{{ fn.start_line }}–{{ fn.end_line }}</span
                        >
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </section>

            <!-- 操作 -->
            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">操作</h3>
              <div class="sl-ns__action-grid">
                <button
                  v-if="node?.isDirectory"
                  type="button"
                  class="sl-ns__action sl-ns__action--primary"
                  @click="drillIntoNode"
                >
                  <i class="mdi mdi-magnify-plus-outline" aria-hidden="true"></i>
                  <span>钻取本节点</span>
                </button>
                <button type="button" class="sl-ns__action" @click="generateReport">
                  <i class="mdi mdi-file-document-outline" aria-hidden="true"></i>
                  <span>生成代码分析报告</span>
                </button>
                <button type="button" class="sl-ns__action" @click="generateFlowChart">
                  <i class="mdi mdi-sitemap" aria-hidden="true"></i>
                  <span>解释并生成流程图</span>
                </button>
                <button type="button" class="sl-ns__action" @click="buildIndex">
                  <i class="mdi mdi-database-plus" aria-hidden="true"></i>
                  <span>构建索引</span>
                </button>
                <button type="button" class="sl-ns__action" @click="refreshIndex">
                  <i class="mdi mdi-database-refresh" aria-hidden="true"></i>
                  <span>刷新索引状态</span>
                </button>
                <button type="button" class="sl-ns__action" @click="jumpToFinder">
                  <i class="mdi mdi-folder-multiple-outline" aria-hidden="true"></i>
                  <span>从代码视窗打开</span>
                </button>
                <button type="button" class="sl-ns__action" @click="copyPath">
                  <i class="mdi mdi-content-copy" aria-hidden="true"></i>
                  <span>复制路径</span>
                </button>
              </div>
            </section>

            <!-- v2.7: 外部 IDE 一键唤起 -->
            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">用外部 IDE 打开</h3>
              <div class="sl-ns__ides">
                <button
                  v-for="ide in EXTERNAL_IDES"
                  :key="ide.id"
                  type="button"
                  class="sl-ns__ide-btn"
                  :title="ide.name"
                  :aria-label="`用 ${ide.name} 打开`"
                  @click="openInExternalIDE(ide)"
                >
                  <span class="sl-ns__ide-icon" :style="{ backgroundColor: ide.bg, color: ide.fg }">
                    {{ ide.glyph }}
                  </span>
                  <span class="sl-ns__ide-name">{{ ide.name }}</span>
                </button>
              </div>
              <p class="sl-ns__ide-hint">
                <i class="mdi mdi-information-outline" aria-hidden="true"></i>
                需对应 IDE 已安装并注册了系统协议（macOS / Windows / Linux 通用）。
              </p>
            </section>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sl-ns {
  position: fixed;
  inset: 0;
  z-index: 8500;
  display: flex;
  justify-content: flex-end;
  pointer-events: none;
}

.sl-ns__backdrop {
  position: absolute;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.2);
  cursor: pointer;
  pointer-events: auto;
}

.sl-ns__panel {
  position: relative;
  width: 520px;
  max-width: 92vw;
  height: 100vh;
  background-color: var(--gh-bg-0);
  border-left: 1px solid var(--gh-border);
  box-shadow: -12px 0 32px rgba(0, 0, 0, 0.1);
  display: flex;
  flex-direction: column;
  pointer-events: auto;
}

.sl-ns__header {
  display: flex;
  align-items: flex-start;
  gap: var(--gh-space-3, 12px);
  padding: var(--gh-space-5, 20px) var(--gh-space-5, 20px) var(--gh-space-4, 16px);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.sl-ns__header-icon {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--gh-brand-subtle);
  color: var(--gh-brand);
  border-radius: var(--gh-radius-md, 8px);
  flex-shrink: 0;
}

.sl-ns__header-icon .mdi {
  font-size: 22px;
}

.sl-ns__header-text {
  flex: 1;
  min-width: 0;
}

.sl-ns__title {
  margin: 0;
  font-size: var(--gh-text-lg, 18px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-ns__subtitle {
  margin: 4px 0 0;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono, monospace);
}

.sl-ns__close {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: 50%;
  color: var(--gh-text-3);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-ns__close:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.sl-ns__close .mdi {
  font-size: 16px;
}

.sl-ns__body {
  flex: 1;
  overflow-y: auto;
  padding: var(--gh-space-4, 16px) var(--gh-space-5, 20px) var(--gh-space-6, 24px);
}

.sl-ns__section + .sl-ns__section {
  margin-top: var(--gh-space-5, 20px);
}

.sl-ns__section-title {
  margin: 0 0 var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.sl-ns__section-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--gh-space-2, 8px);
}

.sl-ns__section-title-row .sl-ns__section-title {
  margin: 0;
}

.sl-ns__chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-medium, 500);
  border-radius: var(--gh-radius-full, 999px);
  border: 1px solid;
}

.sl-ns__chip[data-tone='success'] {
  color: var(--gh-success);
  background-color: var(--gh-success-subtle);
  border-color: var(--gh-success);
}

.sl-ns__chip[data-tone='warning'] {
  color: var(--gh-warning);
  background-color: var(--gh-warning-subtle);
  border-color: var(--gh-warning);
}

.sl-ns__chip[data-tone='info'] {
  color: var(--gh-info);
  background-color: var(--gh-info-subtle);
  border-color: var(--gh-info);
}

.sl-ns__path-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background-color: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-ns__path {
  flex: 1;
  min-width: 0;
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-1);
  word-break: break-all;
  background: none;
}

.sl-ns__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  background: none;
  border: none;
  color: var(--gh-text-3);
  cursor: pointer;
  border-radius: var(--gh-radius-sm, 4px);
}

.sl-ns__icon-btn:hover {
  color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
}

.sl-ns__stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
}

.sl-ns__stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-ns__stat-label {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-ns__stat-value {
  font-size: var(--gh-text-base, 14px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  font-variant-numeric: tabular-nums;
}

/* 索引摘要区 */
.sl-ns__hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 12px;
  background-color: var(--gh-bg-1);
  border: 1px dashed var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
  width: 100%;
}

.sl-ns__hint--warn {
  border-color: var(--gh-warning);
  background-color: var(--gh-warning-subtle);
  color: var(--gh-text-1);
}

.sl-ns__hint .mdi {
  color: var(--gh-warning);
  font-size: 18px;
}

/* v2.7: AI 模块描述卡片（高亮渐变） */
.sl-ns__ai-card {
  margin-bottom: 12px;
  padding: 12px 14px;
  background: linear-gradient(135deg, var(--gh-brand-subtle), var(--gh-bg-1));
  border: 1px solid var(--gh-brand);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-ns__ai-head {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-brand);
  margin-bottom: 6px;
}

.sl-ns__ai-head .mdi {
  font-size: 14px;
}

.sl-ns__ai-body {
  margin: 0;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.sl-ns__index-meta {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 12px;
}

.sl-ns__index-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px;
  background: linear-gradient(135deg, var(--gh-brand-subtle), var(--gh-bg-1));
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-ns__index-num {
  font-size: 22px;
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-brand);
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}

.sl-ns__index-num-sub {
  font-size: 14px;
  color: var(--gh-text-3);
  font-weight: var(--gh-weight-normal, 400);
}

.sl-ns__index-tag {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-ns__fn-groups {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}

.sl-ns__fn-group {
  padding: 8px 10px;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-ns__fn-file {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 6px;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
}

.sl-ns__fn-file .mdi {
  font-size: 14px;
  color: var(--gh-text-3);
}

.sl-ns__fn-file code {
  font-family: var(--gh-font-mono, monospace);
  font-weight: var(--gh-weight-medium, 500);
  background: none;
}

.sl-ns__fn-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sl-ns__fn-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border-radius: var(--gh-radius-sm, 4px);
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-1);
}

.sl-ns__fn-item:hover {
  background-color: var(--gh-bg-2);
}

.sl-ns__fn-item .mdi {
  font-size: 12px;
  color: var(--gh-brand);
}

.sl-ns__fn-name {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-ns__fn-line {
  color: var(--gh-text-3);
  font-size: 10px;
}

/* 操作 */
.sl-ns__action-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.sl-ns__action {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  color: var(--gh-text-1);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  text-align: left;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-ns__action:hover {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

.sl-ns__action--primary {
  background-color: var(--gh-brand-subtle);
  border-color: var(--gh-brand);
  color: var(--gh-brand);
  grid-column: 1 / -1;
}

.sl-ns__action--primary:hover {
  background-color: var(--gh-brand);
  color: #ffffff;
}

.sl-ns__action .mdi {
  color: var(--gh-brand);
  font-size: 18px;
  flex-shrink: 0;
}

.sl-ns__action--primary .mdi {
  color: inherit;
}

/* v2.7: 外部 IDE 按钮组 */
.sl-ns__ides {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.sl-ns__ide-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  color: var(--gh-text-1);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--gh-text-xs, 11px);
  text-align: left;
  min-width: 0;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-ns__ide-btn:hover {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

.sl-ns__ide-btn:active {
  transform: translateY(1px);
}

.sl-ns__ide-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  font-family: var(--gh-font-mono, monospace);
  font-weight: var(--gh-weight-semibold, 600);
  font-size: 12px;
  letter-spacing: -0.02em;
  flex-shrink: 0;
}

.sl-ns__ide-name {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-ns__ide-hint {
  margin: 8px 0 0;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.sl-ns__ide-hint .mdi {
  font-size: 13px;
}

/* 转场 */
.sl-ns-slide-enter-active,
.sl-ns-slide-leave-active {
  transition: opacity 220ms var(--gh-ease, ease);
}
.sl-ns-slide-enter-active .sl-ns__panel,
.sl-ns-slide-leave-active .sl-ns__panel {
  transition: transform 240ms var(--gh-ease-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}
.sl-ns-slide-enter-from,
.sl-ns-slide-leave-to {
  opacity: 0;
}
.sl-ns-slide-enter-from .sl-ns__panel,
.sl-ns-slide-leave-to .sl-ns__panel {
  transform: translateX(100%);
}
</style>
