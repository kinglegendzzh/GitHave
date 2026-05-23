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
import { useSpaceLens } from '../../composables/useSpaceLens.js'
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

const TITLE_MAP = {
  palette: '配色方案',
  weight: 'AI 权重配置',
  report: '生成代码分析报告',
  architecture: '解释并生成流程图',
  finder: '跳转代码视窗',
  index: '构建索引'
}
const SUBTITLE_MAP = {
  palette: '即点即用 — 旭日图实时换色',
  weight: '调整不同维度的权重',
  report: '配置参数后由 AI 生成报告',
  architecture: '基于当前焦点目录生成架构图',
  finder: '在浏览器层查看代码',
  index: '为当前仓库构建全量索引'
}

const title = computed(() => TITLE_MAP[kind.value] || 'Sheet')
const subtitle = computed(() => SUBTITLE_MAP[kind.value] || '')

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
  store.showToast(`已应用色卡：${p.name}`, 'success', 1500)
}

// —— weight ——
const WEIGHT_PRESETS = [
  { id: 'balanced', name: '均衡', desc: '结构 / 数据 / 业务 各占 33%' },
  { id: 'structure-heavy', name: '偏架构', desc: '结构 60% · 业务 30% · 数据 10%' },
  { id: 'business-heavy', name: '偏业务', desc: '业务 60% · 结构 25% · 数据 15%' },
  { id: 'data-heavy', name: '偏数据', desc: '数据 55% · 业务 30% · 结构 15%' }
]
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

// —— C7: report / architecture / index / finder ——
const reportPath = ref('')
const reportScope = ref('all')
const archPath = ref('')
const indexFullScan = ref(false)
const finderPath = ref('')

watch(
  () => store.repoPath,
  (p) => {
    if (!reportPath.value) reportPath.value = p
    if (!archPath.value) archPath.value = p
    if (!finderPath.value) finderPath.value = p
  },
  { immediate: true }
)

function submitReport() {
  close()
  store.showToast('正在打开报告生成页…', 'info', 2000)
  router
    .push({ name: 'report', query: { repo: reportPath.value, scope: reportScope.value } })
    .catch(() => {})
}

function submitArchitecture() {
  close()
  store.showToast('正在生成架构图…', 'info', 2000)
  router
    .push({ name: 'report', query: { repo: archPath.value, mode: 'architecture' } })
    .catch(() => {})
}

function submitFinder() {
  if (!finderPath.value) return
  close()
  store.showToast('跳转到代码视窗…', 'info', 1500)
  router
    .push({ name: 'finder', params: { localPath: encodeURIComponent(finderPath.value) } })
    .catch(() => {})
}

function submitIndex() {
  close()
  store.fullScan = indexFullScan.value
  store.showToast(indexFullScan.value ? '开始全量扫描…' : '开始扫描…', 'info', 2000)
  store.triggerScan({ fullScan: indexFullScan.value })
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

            <!-- report -->
            <template v-else-if="kind === 'report'">
              <div class="sl-as__form">
                <label class="sl-as__field">
                  <span class="sl-as__label">目标路径</span>
                  <input v-model="reportPath" type="text" class="sl-as__input" />
                </label>
                <label class="sl-as__field">
                  <span class="sl-as__label">AI 参考范围</span>
                  <select v-model="reportScope" class="sl-as__input">
                    <option value="all">整个仓库</option>
                    <option value="focus">当前焦点目录</option>
                  </select>
                </label>
                <button type="button" class="sl-as__submit" @click="submitReport">
                  <i class="mdi mdi-rocket-launch-outline" aria-hidden="true"></i>
                  生成报告
                </button>
              </div>
            </template>

            <!-- architecture -->
            <template v-else-if="kind === 'architecture'">
              <div class="sl-as__form">
                <label class="sl-as__field">
                  <span class="sl-as__label">目标路径</span>
                  <input v-model="archPath" type="text" class="sl-as__input" />
                </label>
                <button type="button" class="sl-as__submit" @click="submitArchitecture">
                  <i class="mdi mdi-sitemap" aria-hidden="true"></i>
                  生成流程图
                </button>
              </div>
            </template>

            <!-- finder -->
            <template v-else-if="kind === 'finder'">
              <div class="sl-as__form">
                <label class="sl-as__field">
                  <span class="sl-as__label">仓库路径</span>
                  <input v-model="finderPath" type="text" class="sl-as__input" />
                </label>
                <button type="button" class="sl-as__submit" @click="submitFinder">
                  <i class="mdi mdi-folder-multiple-outline" aria-hidden="true"></i>
                  打开代码视窗
                </button>
              </div>
            </template>

            <!-- index -->
            <template v-else-if="kind === 'index'">
              <div class="sl-as__form">
                <label class="sl-as__checkbox-row">
                  <input v-model="indexFullScan" type="checkbox" />
                  <span>全量扫描（更全面，耗时较长）</span>
                </label>
                <p class="sl-as__hint-inline">
                  构建索引会读取仓库目录树，并把文件结构入库供后续 AI 查询使用。
                </p>
                <button type="button" class="sl-as__submit" @click="submitIndex">
                  <i class="mdi mdi-database-plus" aria-hidden="true"></i>
                  开始构建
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
