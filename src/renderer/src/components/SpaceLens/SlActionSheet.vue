<script setup>
/**
 * SlActionSheet — 通用右侧 sheet（替代 v1 6 个 dialog/drawer）
 *
 * spec-002 v2 C6-C7 ship。
 *
 * kind 分发：
 *   palette       配色方案（C6 ship）
 *   weight        AI 权重配置（C6 ship）
 *   report        生成分析报告（C7 ship）
 *   architecture  生成架构图（C7 ship）
 *   finder        跳代码视窗（C7 ship）
 *   index         构建索引（C7 ship）
 *
 * 状态来源：useSpaceLens.activeSheet / sheetData。
 */
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

const { t } = useI18n()
import { listGraph, checkIndexApi, deleteIndexSomeApi } from '../../service/api.js'
import {
  PRESET_PALETTES,
  findPaletteById,
  getStoredPaletteId,
  setStoredPaletteId
} from '../../utils/spaceLensPalette.js'

defineOptions({ name: 'SlActionSheet' })

const store = useSpaceLens()
const router = useRouter()

const open = computed(() => !!store.activeSheet)
const kind = computed(() => store.activeSheet)

const title = computed(() => {
  const k = kind.value
  if (!k) return 'Sheet'
  try { return t(`subviews.sl.actionSheet.title.${k}`) } catch { return 'Sheet' }
})
const subtitle = computed(() => {
  const k = kind.value
  if (!k) return ''
  try { return t(`subviews.sl.actionSheet.subtitle.${k}`) } catch { return '' }
})

function close() {
  store.closeSheet()
}

// —— palette ——
const selectedPaletteId = ref(getStoredPaletteId())

watch(
  () => kind.value,
  (k) => {
    if (k === 'palette' && !store.palette) {
      // 初次进入 palette sheet，应用当前 stored palette
      applyPaletteById(selectedPaletteId.value)
    }
  }
)

function applyPaletteById(id) {
  selectedPaletteId.value = id
  const p = findPaletteById(id)
  store.applyPalette(p.colors)
  setStoredPaletteId(id)
  store.showToast(t('subviews.sl.actionSheet.paletteApplied', { name: p.name }), 'success', 1500)
}

// —— weight ——
const WEIGHT_PRESETS = computed(() => [
  { id: 'balanced',        name: t('subviews.sl.actionSheet.presetBalanced'),  desc: t('subviews.sl.actionSheet.presetBalancedDesc') },
  { id: 'structure-heavy', name: t('subviews.sl.actionSheet.presetStructure'), desc: t('subviews.sl.actionSheet.presetStructureDesc') },
  { id: 'business-heavy',  name: t('subviews.sl.actionSheet.presetBusiness'),  desc: t('subviews.sl.actionSheet.presetBusinessDesc') },
  { id: 'data-heavy',      name: t('subviews.sl.actionSheet.presetData'),      desc: t('subviews.sl.actionSheet.presetDataDesc') }
])
const selectedWeightPreset = ref('balanced')

function applyWeight(id) {
  selectedWeightPreset.value = id
  // C6 阶段先持久化偏好，C7 接 IPC 真正下发后端
  try {
    localStorage.setItem('spacelens_v2_weight_preset', id)
  } catch {
    /* ignore */
  }
}

// —— v1 同款 scope picker ——
// scope: 'current' = 当前层级（store.currentFocusPath） | 'all' = 整个仓库
const reportScope = ref('all')
const archScope = ref('all')
const indexScope = ref('current')
const indexBusy = ref(false)

watch(
  () => store.activeSheet,
  (k) => {
    if (k === 'report' || k === 'architecture') {
      // 有钻取层级时默认 current，否则 all
      const def = store.breadcrumb.length > 0 ? 'current' : 'all'
      if (k === 'report') reportScope.value = def
      if (k === 'architecture') archScope.value = def
    }
    if (k === 'index') {
      indexScope.value = store.breadcrumb.length > 0 ? 'current' : 'current'
    }
  }
)

// 共用：分析 report/flowChart 入口 — v1 同款检查 + 弹 modal
async function startAnalysis(apiType, scope) {
  const repoMeta = store.findRepoMeta()
  if (!repoMeta) {
    store.showToast?.('请先选择仓库', 'warning', 2000)
    return
  }
  if (!repoMeta.id) {
    store.showToast?.(t('subviews.sl.actionSheet.missingRepoId'), 'error', 3000)
    return
  }
  const targetPath = scope === 'current' ? store.currentFocusPath : store.repoPath
  const scopeText = scope === 'current' ? t('subviews.sl.actionSheet.scopeCurrent') : t('subviews.sl.actionSheet.scopeWhole')
  const isFile = scope === 'current' && store.activeNode && !store.activeNode.isDirectory
  // v1 同款：检查 fm_http 索引状态（如有 IPC）
  try {
    if (typeof window !== 'undefined' && window.electron?.checkMemoryFlashStatus) {
      const status = await window.electron.checkMemoryFlashStatus(store.repoPath)
      if (status?.indexing) {
        window.alert(`检测到正在对 "${targetPath}" 构建索引，请等待索引构建完成后再分析`)
        return
      }
    }
  } catch (err) {
    console.warn('[startAnalysis] checkMemoryFlashStatus failed:', err?.message || err)
  }

  // 计算 count：v1 用 fileTree.count，v2 我们用 lensData.count
  let count = 1
  if (scope === 'current' && store.activeNode) {
    count = store.activeNode.count || 1
  } else if (store.lensData) {
    count = store.lensData.count || 0
  }

  const wholeCode = isFile ? true : !!store.aiReferenceMode

  close()
  store.openAnalysisModal({
    repoID: repoMeta.id,
    targetPath,
    scopeText,
    apiType,
    wholeCode,
    count,
    config: null
  })
  store.showToast?.(
    `正在为 ${scopeText} 生成${apiType === 'flowChart' ? '流程图' : '分析报告'}…`,
    'info',
    2000
  )
}

function submitReport() {
  startAnalysis('deepResearch', reportScope.value)
}

function submitArchitecture() {
  startAnalysis('flowChart', archScope.value)
}

// —— 构建索引：v1 startBuildIndex 同款 ——
async function submitIndex() {
  const repoPath = store.repoPath
  if (!repoPath) {
    store.showToast?.('请先选择仓库', 'warning', 2000)
    return
  }

  if (indexScope.value === 'repository') {
    // v1 同款：整仓库 → 跳 /scan
    const confirmed = window.confirm(
      '若要全量构建整个仓库，请跳转至函数索引页面自行操作。是否前往？'
    )
    if (!confirmed) return
    close()
    router.push({ name: 'scan' }).catch(() => {})
    return
  }

  // 当前层级
  const targetPath = store.currentFocusPath
  if (!targetPath || targetPath === repoPath) {
    const confirmed = window.confirm(
      '当前未钻取到具体目录，将以整个仓库为目标。建议跳到函数索引页面做全量构建。是否前往？'
    )
    if (confirmed) {
      close()
      router.push({ name: 'scan' }).catch(() => {})
    }
    return
  }

  // 调用 v1 同款 checkIndexStatus4Toolbar 逻辑（简化版）
  indexBusy.value = true
  try {
    const relativePath = relativeFromRepo(targetPath, repoPath)
    const resp = await checkIndexApi(repoPath, relativePath)
    const data = resp?.data?.data || {}
    const { real_file_count = 0, total_file_count = 0, total_function_count = 0 } = data
    const unindexed = real_file_count - total_file_count

    let confirmed
    if (unindexed > 0) {
      confirmed = window.confirm(
        `检测到当前路径下有 ${unindexed} 个文件未建立索引，预计需要 ${Math.ceil(
          unindexed * 1.5
        )}-${Math.ceil(unindexed * 6)} 秒。确认继续吗？`
      )
    } else {
      confirmed = window.confirm(
        `当前路径已经构建过索引，共 ${total_file_count}/${real_file_count} 文件，${total_function_count} 函数。确定重新索引？`
      )
      if (confirmed) {
        await deleteIndexSomeApi(repoPath, relativePath)
        store.showToast?.('已清除当前层级索引，开始重建…', 'warning', 2500)
      }
    }
    if (!confirmed) {
      indexBusy.value = false
      return
    }

    close()
    store.showToast?.('开始构建索引…', 'info', 2500)
    const buildResp = await listGraph(repoPath, relativePath)
    if (buildResp?.data?.code === 0) {
      const r = await checkIndexApi(repoPath, relativePath)
      const d = r?.data?.data || {}
      store.showToast?.(
        `索引完成 · ${d.total_file_count || 0} 文件 / ${d.total_function_count || 0} 函数`,
        'success',
        4000
      )
      // 失效缓存让 hover bubble 重新拉
      store.clearIndexStatusCache()
    } else {
      store.showToast?.(`索引构建失败：${buildResp?.data?.message || '未知错误'}`, 'error', 4000)
    }
  } catch (err) {
    console.error('[submitIndex] failed:', err)
    store.showToast?.('索引构建失败', 'error', 3000)
  } finally {
    indexBusy.value = false
  }
}

function relativeFromRepo(target, repo) {
  if (!target.startsWith(repo)) return target
  return target.slice(repo.length).replace(/^[/\\]/, '')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="sl-as-slide">
      <div v-if="open" class="sl-as">
        <div class="sl-as__backdrop" @click="close"></div>
        <aside class="sl-as__panel" role="dialog" :aria-label="title">
          <header class="sl-as__header">
            <div>
              <h2 class="sl-as__title">{{ title }}</h2>
              <p v-if="subtitle" class="sl-as__subtitle">{{ subtitle }}</p>
            </div>
            <button type="button" class="sl-as__close" aria-label="关闭" @click="close">
              <i class="mdi mdi-close" aria-hidden="true"></i>
            </button>
          </header>

          <div class="sl-as__body">
            <!-- palette -->
            <template v-if="kind === 'palette'">
              <div class="sl-as__grid">
                <button
                  v-for="p in PRESET_PALETTES"
                  :key="p.id"
                  type="button"
                  class="sl-as__palette-card"
                  :class="{ 'sl-as__palette-card--active': selectedPaletteId === p.id }"
                  @click="applyPaletteById(p.id)"
                >
                  <div class="sl-as__palette-strip">
                    <span
                      v-for="(c, idx) in p.colors"
                      :key="idx"
                      class="sl-as__palette-swatch"
                      :style="{ backgroundColor: c }"
                    ></span>
                  </div>
                  <div class="sl-as__palette-meta">
                    <span class="sl-as__palette-name">{{ p.name }}</span>
                    <span class="sl-as__palette-desc">{{ p.description }}</span>
                  </div>
                  <i
                    v-if="selectedPaletteId === p.id"
                    class="mdi mdi-check-circle sl-as__palette-check"
                    aria-hidden="true"
                  ></i>
                </button>
              </div>
            </template>

            <!-- weight -->
            <template v-else-if="kind === 'weight'">
              <div class="sl-as__list">
                <button
                  v-for="w in WEIGHT_PRESETS"
                  :key="w.id"
                  type="button"
                  class="sl-as__list-item"
                  :class="{ 'sl-as__list-item--active': selectedWeightPreset === w.id }"
                  @click="applyWeight(w.id)"
                >
                  <div class="sl-as__list-item-main">
                    <span class="sl-as__list-item-name">{{ w.name }}</span>
                    <span class="sl-as__list-item-desc">{{ w.desc }}</span>
                  </div>
                  <i
                    v-if="selectedWeightPreset === w.id"
                    class="mdi mdi-check"
                    aria-hidden="true"
                  ></i>
                </button>
              </div>
            </template>

            <!-- report：scope picker → AnalysisReportModal -->
            <template v-else-if="kind === 'report'">
              <div class="sl-as__form">
                <p class="sl-as__hint-inline">
                  选择分析范围。整个仓库会包含全部已索引内容；当前层级仅基于钻取后的路径。
                </p>
                <div class="sl-as__scope">
                  <label class="sl-as__scope-radio" :class="{ active: reportScope === 'current' }">
                    <input v-model="reportScope" type="radio" value="current" />
                    <i class="mdi mdi-target" aria-hidden="true"></i>
                    <span>当前层级</span>
                    <small>{{ store.currentFocusPath }}</small>
                  </label>
                  <label class="sl-as__scope-radio" :class="{ active: reportScope === 'all' }">
                    <input v-model="reportScope" type="radio" value="all" />
                    <i class="mdi mdi-database" aria-hidden="true"></i>
                    <span>整个仓库</span>
                    <small>{{ store.repoPath }}</small>
                  </label>
                </div>
                <button type="button" class="sl-as__submit" @click="submitReport">
                  <i class="mdi mdi-rocket-launch-outline" aria-hidden="true"></i>
                  生成分析报告
                </button>
              </div>
            </template>

            <!-- architecture：scope picker → AnalysisReportModal (api=flowChart) -->
            <template v-else-if="kind === 'architecture'">
              <div class="sl-as__form">
                <p class="sl-as__hint-inline">
                  选择分析范围。系统将解析目录结构 / 关键调用关系，生成 mermaid 流程图。
                </p>
                <div class="sl-as__scope">
                  <label class="sl-as__scope-radio" :class="{ active: archScope === 'current' }">
                    <input v-model="archScope" type="radio" value="current" />
                    <i class="mdi mdi-target" aria-hidden="true"></i>
                    <span>当前层级</span>
                    <small>{{ store.currentFocusPath }}</small>
                  </label>
                  <label class="sl-as__scope-radio" :class="{ active: archScope === 'all' }">
                    <input v-model="archScope" type="radio" value="all" />
                    <i class="mdi mdi-database" aria-hidden="true"></i>
                    <span>整个仓库</span>
                    <small>{{ store.repoPath }}</small>
                  </label>
                </div>
                <button type="button" class="sl-as__submit" @click="submitArchitecture">
                  <i class="mdi mdi-sitemap" aria-hidden="true"></i>
                  生成流程图
                </button>
              </div>
            </template>

            <!-- index：scope picker → 当前层级走 listGraph；整个仓库跳 /scan -->
            <template v-else-if="kind === 'index'">
              <div class="sl-as__form">
                <p class="sl-as__hint-inline">
                  选择构建范围。整个仓库建议在「函数索引」页面完成，可看更详细的进度。
                </p>
                <div class="sl-as__scope">
                  <label class="sl-as__scope-radio" :class="{ active: indexScope === 'current' }">
                    <input v-model="indexScope" type="radio" value="current" />
                    <i class="mdi mdi-target" aria-hidden="true"></i>
                    <span>当前层级</span>
                    <small>{{ store.currentFocusPath }}</small>
                  </label>
                  <label
                    class="sl-as__scope-radio"
                    :class="{ active: indexScope === 'repository' }"
                  >
                    <input v-model="indexScope" type="radio" value="repository" />
                    <i class="mdi mdi-database" aria-hidden="true"></i>
                    <span>整个仓库</span>
                    <small>跳转「函数索引」页面</small>
                  </label>
                </div>
                <button
                  type="button"
                  class="sl-as__submit"
                  :disabled="indexBusy"
                  @click="submitIndex"
                >
                  <i
                    :class="['mdi', indexBusy ? 'mdi-loading mdi-spin' : 'mdi-database-plus']"
                    aria-hidden="true"
                  ></i>
                  {{ indexBusy ? '索引构建中…' : '开始构建' }}
                </button>
              </div>
            </template>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sl-as {
  position: fixed;
  inset: 0;
  z-index: 8400;
  display: flex;
  justify-content: flex-end;
  pointer-events: none;
}

.sl-as__backdrop {
  position: absolute;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.25);
  cursor: pointer;
  pointer-events: auto;
}

.sl-as__panel {
  position: relative;
  width: 460px;
  max-width: 92vw;
  height: 100vh;
  background-color: var(--gh-bg-0);
  border-left: 1px solid var(--gh-border);
  box-shadow: -12px 0 32px rgba(0, 0, 0, 0.1);
  display: flex;
  flex-direction: column;
  pointer-events: auto;
}

.sl-as__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--gh-space-3, 12px);
  padding: var(--gh-space-5, 20px) var(--gh-space-5, 20px) var(--gh-space-4, 16px);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.sl-as__title {
  margin: 0;
  font-size: var(--gh-text-lg, 18px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  letter-spacing: -0.01em;
}

.sl-as__subtitle {
  margin: 4px 0 0;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
}

.sl-as__close {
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

.sl-as__close:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.sl-as__close .mdi {
  font-size: 16px;
}

.sl-as__body {
  flex: 1;
  overflow-y: auto;
  padding: var(--gh-space-4, 16px) var(--gh-space-5, 20px) var(--gh-space-6, 24px);
}

/* palette grid */
.sl-as__grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 10px;
}

.sl-as__palette-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  cursor: pointer;
  text-align: left;
  transition:
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-as__palette-card:hover {
  border-color: var(--gh-border-strong);
  background-color: var(--gh-bg-2);
}

.sl-as__palette-card--active {
  border-color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
}

.sl-as__palette-strip {
  display: flex;
  gap: 0;
  height: 24px;
  border-radius: 4px;
  overflow: hidden;
}

.sl-as__palette-swatch {
  flex: 1;
  height: 100%;
}

.sl-as__palette-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sl-as__palette-name {
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
}

.sl-as__palette-desc {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-as__palette-check {
  position: absolute;
  top: 10px;
  right: 12px;
  font-size: 20px;
  color: var(--gh-brand);
}

/* list */
.sl-as__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sl-as__list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  cursor: pointer;
  text-align: left;
}

.sl-as__list-item:hover {
  border-color: var(--gh-border-strong);
  background-color: var(--gh-bg-2);
}

.sl-as__list-item--active {
  border-color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
}

.sl-as__list-item-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sl-as__list-item-name {
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
}

.sl-as__list-item-desc {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-as__list-item .mdi {
  color: var(--gh-brand);
  font-size: 18px;
}

/* form */
.sl-as__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.sl-as__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sl-as__label {
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.sl-as__input {
  height: 36px;
  padding: 0 12px;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  appearance: none;
}

.sl-as__input:focus {
  outline: none;
  border-color: var(--gh-brand);
  box-shadow: 0 0 0 3px var(--gh-brand-subtle);
}

.sl-as__checkbox-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  cursor: pointer;
}

.sl-as__hint-inline {
  margin: 0;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  padding: 10px;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
}

/* v2.5: scope picker for report/architecture/index sheets */
.sl-as__scope {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sl-as__scope-radio {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-as__scope-radio:hover {
  border-color: var(--gh-border-strong);
}

.sl-as__scope-radio.active {
  border-color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
}

.sl-as__scope-radio input[type='radio'] {
  margin: 0;
  accent-color: var(--gh-brand);
}

.sl-as__scope-radio .mdi {
  font-size: 16px;
  color: var(--gh-text-3);
}

.sl-as__scope-radio.active .mdi {
  color: var(--gh-brand);
}

.sl-as__scope-radio > span {
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-1);
}

.sl-as__scope-radio > small {
  flex: 1 0 100%;
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  margin-left: 24px;
  word-break: break-all;
}

.sl-as__submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 40px;
  padding: 0 16px;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
  color: #fff;
  background-color: var(--gh-brand);
  border: 1px solid var(--gh-brand);
  border-radius: var(--gh-radius-md, 8px);
  cursor: pointer;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-as__submit:hover {
  background-color: var(--gh-brand-hover);
}

.sl-as__submit:active {
  transform: translateY(1px);
}

/* 转场 */
.sl-as-slide-enter-active,
.sl-as-slide-leave-active {
  transition: opacity 200ms var(--gh-ease, ease);
}
.sl-as-slide-enter-active .sl-as__panel,
.sl-as-slide-leave-active .sl-as__panel {
  transition: transform 240ms var(--gh-ease-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}
.sl-as-slide-enter-from,
.sl-as-slide-leave-to {
  opacity: 0;
}
.sl-as-slide-enter-from .sl-as__panel,
.sl-as-slide-leave-to .sl-as__panel {
  transform: translateX(100%);
}
</style>
