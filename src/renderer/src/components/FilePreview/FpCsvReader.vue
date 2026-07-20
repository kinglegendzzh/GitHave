<script setup>
/**
 * CSV reader 子组件
 * spec-003 T12 实现。
 *
 * 顶部信息条 + zebra 表格 + sticky thead + 横向滚动 + 单元格 ellipsis。
 */
import { computed } from 'vue'

defineOptions({ name: 'FpCsvReader' })

const props = defineProps({
  file: { type: Object, default: null },
  headers: { type: Array, default: () => [] },
  rows: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false }
})

const totalRows = computed(() => props.rows.length)
const totalCols = computed(() => props.headers.length)
const isLarge = computed(() => totalRows.value > 1000)
</script>

<template>
  <div class="fp-csv">
    <!-- 顶部信息条 -->
    <div class="fp-csv__head">
      <span class="fp-csv__chip">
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
          <path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18" />
        </svg>
        {{ totalCols }} 列
      </span>
      <span class="fp-csv__chip">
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
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
        {{ totalRows }} 行
      </span>
      <span v-if="isLarge" class="fp-csv__chip fp-csv__chip--warning"> 大文件 </span>
    </div>

    <!-- 表格 -->
    <div v-if="loading" class="fp-csv__loading">加载中…</div>
    <div v-else-if="!totalRows && !totalCols" class="fp-csv__empty">
      <p>无法解析 CSV 数据</p>
    </div>
    <div v-else class="fp-csv__scroll">
      <table class="fp-csv__table">
        <thead>
          <tr>
            <th v-for="(h, i) in headers" :key="i" :title="h">{{ h }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, ri) in rows" :key="ri">
            <td v-for="(cell, ci) in row" :key="ci" :title="cell">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.fp-csv {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--gh-bg-0);
}

.fp-csv__head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-2) var(--gh-space-4);
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}

.fp-csv__chip {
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

.fp-csv__chip--warning {
  background: var(--gh-warning-subtle);
  color: var(--gh-warning);
  border-color: transparent;
}

.fp-csv__loading,
.fp-csv__empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
}

.fp-csv__scroll {
  flex: 1;
  overflow: auto;
  min-height: 0;
  padding: var(--gh-space-2);
}

.fp-csv__table {
  border-collapse: collapse;
  width: 100%;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
}

.fp-csv__table thead {
  position: sticky;
  top: 0;
  z-index: var(--gh-z-sticky);
  background: var(--gh-bg-2);
}

.fp-csv__table th {
  text-align: left;
  padding: var(--gh-space-2) var(--gh-space-3);
  border-bottom: 1px solid var(--gh-border);
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-semibold);
  white-space: nowrap;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fp-csv__table td {
  padding: var(--gh-space-2) var(--gh-space-3);
  color: var(--gh-text-2);
  border-bottom: 1px solid var(--gh-border-subtle);
  white-space: nowrap;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: top;
}

.fp-csv__table tbody tr:nth-child(even) {
  background: var(--gh-bg-1);
}
.fp-csv__table tbody tr:hover {
  background: var(--gh-bg-2);
}
.fp-csv__table tbody tr:last-child td {
  border-bottom: 0;
}
</style>
