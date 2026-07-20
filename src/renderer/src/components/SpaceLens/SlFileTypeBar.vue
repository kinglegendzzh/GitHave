<script setup>
/**
 * SlFileTypeBar — 文件类型分布条
 *
 * spec-002 v2 C3 ship。
 *
 * 紧凑模式：单条堆叠比例条 + 前 5 个图例
 * 展开模式：详细列表（百分比条 + 文件数 + 大小）
 * 用 data-state + grid-template-rows 过渡，**不重建 DOM**。
 *
 * 状态来源：useSpaceLens().fileTypeStats（C2 已填充）。
 */
import { ref, computed } from 'vue'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

defineOptions({ name: 'SlFileTypeBar' })

const store = useSpaceLens()
const expanded = ref(false)

// 给每个类型分配一个稳定的色（按 index）
const PALETTE = [
  'var(--gh-brand)',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f97316',
  '#6366f1'
]

const enriched = computed(() => {
  return (store.fileTypeStats || []).map((t, i) => ({
    ...t,
    _color: PALETTE[i % PALETTE.length]
  }))
})

const topFive = computed(() => enriched.value.slice(0, 5))

const hasOthers = computed(() => enriched.value.length > 5)

const othersPct = computed(() => {
  if (!hasOthers.value) return 0
  return enriched.value
    .slice(5)
    .reduce((sum, t) => sum + Number(t.percentage || 0), 0)
    .toFixed(1)
})

function toggle() {
  expanded.value = !expanded.value
}

function sizeText(kb) {
  if (kb < 1024) return `${kb} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}
</script>

<template>
  <div v-if="enriched.length > 0" class="sl-ftb" :data-state="expanded ? 'expanded' : 'compact'">
    <!-- 永远显示的紧凑头 -->
    <button type="button" class="sl-ftb__header" @click="toggle">
      <span class="sl-ftb__title">
        <i class="mdi mdi-chart-pie" aria-hidden="true"></i>
        {{ $t('subviews.sl.fileTypeBar.title') }}
        <span class="sl-ftb__count">{{ $t('subviews.sl.fileTypeBar.kindCount', { count: enriched.length }) }}</span>
      </span>
      <span class="sl-ftb__toggle">
        {{ expanded ? $t('subviews.sl.fileTypeBar.collapse') : $t('subviews.sl.fileTypeBar.expand') }}
        <i
          :class="['mdi', expanded ? 'mdi-chevron-up' : 'mdi-chevron-down']"
          aria-hidden="true"
        ></i>
      </span>
    </button>

    <!-- 单条比例条（永远显示） -->
    <div class="sl-ftb__bar" :aria-label="$t('subviews.sl.fileTypeBar.ariaLabel')">
      <div
        v-for="t in topFive"
        :key="t.extension"
        class="sl-ftb__bar-seg"
        :style="{ width: `${t.percentage}%`, backgroundColor: t._color }"
        :title="`${t.extension} ${t.percentage}%`"
      ></div>
      <div
        v-if="hasOthers"
        class="sl-ftb__bar-seg sl-ftb__bar-seg--others"
        :style="{ width: `${othersPct}%` }"
        :title="$t('subviews.sl.fileTypeBar.othersTitle', { pct: othersPct })"
      ></div>
    </div>

    <!-- 图例 chip -->
    <div class="sl-ftb__legend">
      <span v-for="t in topFive" :key="t.extension" class="sl-ftb__chip">
        <span class="sl-ftb__chip-dot" :style="{ backgroundColor: t._color }"></span>
        <span class="sl-ftb__chip-ext">{{ t.extension }}</span>
        <span class="sl-ftb__chip-pct">{{ t.percentage }}%</span>
      </span>
      <span v-if="hasOthers" class="sl-ftb__chip sl-ftb__chip--others">
        <span class="sl-ftb__chip-dot sl-ftb__chip-dot--others"></span>
        {{ $t('subviews.sl.fileTypeBar.othersLabel', { pct: othersPct }) }}
      </span>
    </div>

    <!-- 展开区（grid-row 过渡，无 DOM 重建） -->
    <div class="sl-ftb__detail-wrap">
      <div class="sl-ftb__detail-inner">
        <div class="sl-ftb__detail-grid">
          <div v-for="t in enriched" :key="`row-${t.extension}`" class="sl-ftb__row">
            <span class="sl-ftb__row-ext">
              <i :class="['mdi', t.icon || 'mdi-file-outline']" aria-hidden="true"></i>
              {{ t.extension }}
            </span>
            <span class="sl-ftb__row-count">{{ t.count }} {{ $t('subviews.sl.fileTypeBar.itemsSuffix') }}</span>
            <span class="sl-ftb__row-size">{{ sizeText(t.size) }}</span>
            <div class="sl-ftb__row-bar">
              <div
                class="sl-ftb__row-bar-fill"
                :style="{ width: `${t.percentage}%`, backgroundColor: t._color }"
              ></div>
            </div>
            <span class="sl-ftb__row-pct">{{ t.percentage }}%</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sl-ftb {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: var(--gh-space-3, 12px) var(--gh-space-4, 16px);
  background-color: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.sl-ftb__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  color: var(--gh-text-1);
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
}

.sl-ftb__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.sl-ftb__title .mdi {
  color: var(--gh-brand);
  font-size: 16px;
}

.sl-ftb__count {
  color: var(--gh-text-3);
  font-weight: var(--gh-weight-normal, 400);
  margin-left: 4px;
}

.sl-ftb__toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-normal, 400);
}

.sl-ftb__toggle .mdi {
  font-size: 16px;
}

.sl-ftb__bar {
  display: flex;
  height: 8px;
  background-color: var(--gh-bg-3);
  border-radius: 4px;
  overflow: hidden;
}

.sl-ftb__bar-seg {
  height: 100%;
  transition: width var(--gh-duration-normal, 200ms) var(--gh-ease, ease);
}

.sl-ftb__bar-seg--others {
  background-color: var(--gh-text-4);
}

.sl-ftb__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
}

.sl-ftb__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  background-color: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm, 4px);
}

.sl-ftb__chip-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.sl-ftb__chip-dot--others {
  background-color: var(--gh-text-4);
}

.sl-ftb__chip-ext {
  font-family: var(--gh-font-mono, monospace);
  color: var(--gh-text-1);
}

.sl-ftb__chip-pct {
  color: var(--gh-text-3);
}

/* 展开区：grid-template-rows 0fr → 1fr 过渡 */
.sl-ftb__detail-wrap {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--gh-duration-normal, 200ms) var(--gh-ease, ease);
}

.sl-ftb[data-state='expanded'] .sl-ftb__detail-wrap {
  grid-template-rows: 1fr;
}

.sl-ftb__detail-inner {
  overflow: hidden;
}

.sl-ftb__detail-grid {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: var(--gh-space-3, 12px);
  margin-top: var(--gh-space-2, 8px);
  border-top: 1px solid var(--gh-border-subtle);
}

.sl-ftb__row {
  display: grid;
  grid-template-columns: 80px 80px 80px 1fr 50px;
  align-items: center;
  gap: 12px;
  padding: 4px 0;
  font-size: var(--gh-text-xs, 11px);
}

.sl-ftb__row-ext {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--gh-font-mono, monospace);
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-medium, 500);
}

.sl-ftb__row-ext .mdi {
  font-size: 14px;
  color: var(--gh-text-3);
}

.sl-ftb__row-count,
.sl-ftb__row-size {
  color: var(--gh-text-3);
}

.sl-ftb__row-bar {
  height: 6px;
  background-color: var(--gh-bg-3);
  border-radius: 3px;
  overflow: hidden;
}

.sl-ftb__row-bar-fill {
  height: 100%;
  border-radius: 3px;
}

.sl-ftb__row-pct {
  text-align: right;
  color: var(--gh-text-2);
  font-variant-numeric: tabular-nums;
}
</style>
