<script setup>
/**
 * McRepoTable — 仓库列表自写 token 表（替换 v1 v-data-table）
 *
 * spec-008 C2 / 回归修复：忠实复刻 v1 v-data-table 的全部展示与操作逻辑：
 * - 翻页（itemsPerPage / currentPage，localStorage 持久化）
 * - 进度列三态：模块分析 / 已全量(函数数+文件数) / 扫描进度(scanned/total)
 * - 行操作：构建·更新 / 扫描预估 / 重置·停止 / 删除 / 排除规则 / 导出
 * - loading / disabled 态与 v1 一致
 *
 * 状态唯一来源 useMemoryCard()。
 */
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useMemoryCard } from '../../composables/useMemoryCard.js'
import { repoStatus, repoProgressPercent } from '../../utils/memoryCardStatus.js'

defineOptions({ name: 'McRepoTable' })

const store = useMemoryCard()
const router = useRouter()
const { t } = useI18n()

const PER_PAGE_OPTIONS = [5, 10, 20, 50, 100, 150, 200]

function onStatusClick(repo) {
  if (repoStatus(repo).clickable) {
    router.push({ name: 'moduleGraphs', query: { localPath: repo.local_path } }).catch(() => {})
  }
}

function indexActionDisabled(repo) {
  return Boolean(store.activeIndexTask.value) || repo.loading || repo.moduleAnalyzing
}

function indexActionTitle(fallback) {
  const task = store.activeIndexTask.value
  return task ? t('subviews.mc.table.indexTaskBlockedTitle', { name: task.repoName }) : fallback
}
</script>

<template>
  <div class="mc-table">
    <div v-if="store.activeIndexTask.value" class="mc-task-notice" role="status" aria-live="polite">
      <span class="mc-spin" aria-hidden="true" />
      <div>
        <strong>
          {{
            store.activeIndexTask.value.kind === 'building'
              ? $t('subviews.mc.table.indexTaskBuilding', {
                  name: store.activeIndexTask.value.repoName
                })
              : $t('subviews.mc.table.indexTaskEstimating', {
                  name: store.activeIndexTask.value.repoName
                })
          }}
        </strong>
        <span>{{ $t('subviews.mc.table.indexTaskHint') }}</span>
      </div>
    </div>

    <div v-if="store.loading.value" class="mc-table__loading">{{ $t('subviews.mc.table.loading') }}</div>

    <div v-else-if="!store.filteredRepos.value.length" class="mc-table__empty">
      {{ $t('subviews.mc.table.empty') }}
    </div>

    <template v-else>
      <table class="mc-table__grid">
        <thead>
          <tr>
            <th class="mc-table__th">{{ $t('subviews.mc.table.colRepo') }}</th>
            <th class="mc-table__th">{{ $t('subviews.mc.table.colStatus') }}</th>
            <th class="mc-table__th">{{ $t('subviews.mc.table.colProgress') }}</th>
            <th class="mc-table__th mc-table__th--actions">{{ $t('subviews.mc.table.colActions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="repo in store.pagedRepos.value" :key="repo.id" class="mc-table__row">
            <!-- 仓库 -->
            <td class="mc-table__td">
              <div class="mc-table__name">{{ repo.name }}</div>
              <div class="mc-table__path" :title="repo.local_path">{{ repo.local_path }}</div>
            </td>

            <!-- 状态徽章 -->
            <td class="mc-table__td">
              <button
                type="button"
                class="mc-badge"
                :data-tone="repoStatus(repo).tone"
                :class="{ 'is-clickable': repoStatus(repo).clickable }"
                :title="repoStatus(repo).clickable ? $t('subviews.mc.table.clickViewProgress') : ''"
                @click="onStatusClick(repo)"
              >
                {{ repoStatus(repo).label }}
              </button>
            </td>

            <!-- 进度（三态，复刻 v1）-->
            <td class="mc-table__td">
              <!-- a) 模块分析中 -->
              <div
                v-if="repo.moduleAnalyzing && repo.taskData && !repo.indexing"
                class="mc-progress"
              >
                <div class="mc-progress__bar">
                  <span class="mc-progress__fill" :style="{ width: repoProgressPercent(repo) + '%' }" />
                </div>
                <span class="mc-progress__text">{{ repo.taskData.completed }}/{{ repo.taskData.total }}</span>
              </div>

              <!-- b) 已全量构建：函数数 + 文件数 -->
              <div v-else-if="repo.hasFullIndex && !repo.indexing" class="mc-progress__counts">
                <span class="mc-count" data-tone="success">
                  <i class="mdi mdi-function" aria-hidden="true"></i>
                  {{ $t('subviews.mc.table.functionsCount', { count: repo.scannedCount }) }}
                </span>
                <span v-if="repo.totalFileCount > 0" class="mc-count" data-tone="brand">
                  <i class="mdi mdi-file-code-outline" aria-hidden="true"></i>
                  {{ $t('subviews.mc.table.filesCount', { count: repo.totalFileCount }) }}
                </span>
              </div>

              <!-- c) 扫描进度：scanned/functionsTotal -->
              <div v-else-if="repo.functionsTotal > 0 || repo.indexing" class="mc-progress">
                <div class="mc-progress__bar">
                  <span class="mc-progress__fill" :style="{ width: (repo.indexProgress || 0) + '%' }" />
                </div>
                <span class="mc-progress__text" :title="$t('subviews.mc.table.estimateTip')">
                  {{ repo.scannedCount || 0 }}/{{ repo.functionsTotal || 0 }}
                </span>
              </div>

              <span v-else class="mc-table__muted">—</span>
            </td>

            <!-- 操作（复刻 v1 全套 + loading/disabled）-->
            <td class="mc-table__td">
              <div class="mc-table__actions">
                <button
                  type="button"
                  class="mc-table__btn mc-table__btn--primary"
                  :disabled="indexActionDisabled(repo)"
                  :title="indexActionTitle('')"
                  @click="store.prepareBuild(repo)"
                >
                  <span
                    v-if="repo.loading || repo.moduleAnalyzing"
                    class="mc-spin"
                    aria-hidden="true"
                  />
                  {{ repo.hasMemoryFlash ? $t('subviews.mc.table.update') : $t('subviews.mc.table.startBuild') }}
                </button>

                <button
                  type="button"
                  class="mc-icon-btn"
                  :title="indexActionTitle($t('subviews.mc.table.scanEstimateTitle'))"
                  :disabled="indexActionDisabled(repo) || repo.estimating"
                  @click="store.clickProgress(repo)"
                >
                  <span v-if="repo.loading || repo.estimating" class="mc-spin" aria-hidden="true" />
                  <i v-else class="mdi mdi-refresh" aria-hidden="true"></i>
                </button>

                <button
                  type="button"
                  class="mc-icon-btn"
                  :title="repo.indexing ? $t('subviews.mc.table.stopBuild') : $t('subviews.mc.table.resetIndex')"
                  @click="store.resetIndex(repo)"
                >
                  <i
                    class="mdi"
                    :class="repo.indexing ? 'mdi-stop-circle' : 'mdi-backspace-outline'"
                    aria-hidden="true"
                  ></i>
                </button>

                <button
                  type="button"
                  class="mc-icon-btn"
                  :title="$t('subviews.mc.table.excludeRulesTitle')"
                  :disabled="repo.indexing"
                  @click="store.openExclude(repo)"
                >
                  <i class="mdi mdi-cog" aria-hidden="true"></i>
                </button>

                <button
                  type="button"
                  class="mc-icon-btn"
                  :title="$t('subviews.mc.table.exportTitle')"
                  :disabled="!repo.hasMemoryFlash || repo.indexing"
                  @click="store.exportIndex(repo)"
                >
                  <i class="mdi mdi-export-variant" aria-hidden="true"></i>
                </button>

                <button
                  type="button"
                  class="mc-icon-btn mc-icon-btn--danger"
                  :title="$t('subviews.mc.table.clearTitle')"
                  :disabled="repo.indexing"
                  @click="store.deleteIndex(repo)"
                >
                  <i class="mdi mdi-delete" aria-hidden="true"></i>
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <!-- 翻页（复刻 v1 v-data-table footer）-->
      <div class="mc-pager">
        <div class="mc-pager__per">
          <span>{{ $t('subviews.mc.table.perPage') }}</span>
          <select
            class="mc-pager__select"
            :value="store.itemsPerPage.value"
            @change="store.setItemsPerPage(Number($event.target.value))"
          >
            <option v-for="n in PER_PAGE_OPTIONS" :key="n" :value="n">{{ n }}</option>
          </select>
          <span>{{ $t('subviews.mc.table.rowsSuffix') }}</span>
        </div>
        <span class="mc-pager__info">
          {{ $t('subviews.mc.table.pageInfo', { current: store.currentPage.value, total: store.totalPages.value, totalRows: store.filteredRepos.value.length }) }}
        </span>
        <div class="mc-pager__nav">
          <button
            type="button"
            class="mc-icon-btn"
            :disabled="store.currentPage.value <= 1"
            :title="$t('subviews.mc.table.prevPage')"
            @click="store.setPage(store.currentPage.value - 1)"
          >
            <i class="mdi mdi-chevron-left" aria-hidden="true"></i>
          </button>
          <button
            type="button"
            class="mc-icon-btn"
            :disabled="store.currentPage.value >= store.totalPages.value"
            :title="$t('subviews.mc.table.nextPage')"
            @click="store.setPage(store.currentPage.value + 1)"
          >
            <i class="mdi mdi-chevron-right" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.mc-table {
  width: 100%;
}
.mc-task-notice {
  display: flex;
  align-items: flex-start;
  gap: var(--gh-space-3, 12px);
  margin: var(--gh-space-3, 12px) var(--gh-space-4, 16px) 0;
  padding: var(--gh-space-3, 12px);
  border: 1px solid var(--gh-info);
  border-radius: var(--gh-radius-md, 6px);
  background: var(--gh-info-subtle);
  color: var(--gh-text-2);
}
.mc-task-notice > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.mc-task-notice strong {
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm, 13px);
}
.mc-task-notice span:not(.mc-spin) {
  font-size: var(--gh-text-xs, 11px);
  line-height: var(--gh-leading-relaxed, 1.6);
}
.mc-table__loading,
.mc-table__empty {
  padding: var(--gh-space-8, 32px);
  text-align: center;
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm, 13px);
}
.mc-table__grid {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--gh-text-sm, 13px);
}
.mc-table__th {
  text-align: left;
  padding: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-3);
  border-bottom: 1px solid var(--gh-border);
  white-space: nowrap;
}
.mc-table__th--actions {
  text-align: right;
}
.mc-table__row {
  border-bottom: 1px solid var(--gh-border-subtle);
}
.mc-table__row:hover {
  background: var(--gh-bg-1);
}
.mc-table__td {
  padding: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  vertical-align: middle;
}
.mc-table__name {
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-1);
}
.mc-table__path {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 320px;
}
.mc-table__muted {
  color: var(--gh-text-4);
}
.mc-table__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--gh-space-2, 8px);
}
.mc-table__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 var(--gh-space-3, 12px);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 6px);
  background: transparent;
  color: var(--gh-text-1);
  font-family: inherit;
  font-size: var(--gh-text-xs, 11px);
  cursor: pointer;
}
.mc-table__btn:hover:not(:disabled) {
  border-color: var(--gh-border-strong);
}
.mc-table__btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.mc-table__btn--primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
}
.mc-table__btn--primary:hover:not(:disabled) {
  background: var(--gh-brand-hover, var(--gh-brand));
}
.mc-icon-btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 6px);
  color: var(--gh-text-3);
  cursor: pointer;
}
.mc-icon-btn:hover:not(:disabled) {
  color: var(--gh-text-1);
  border-color: var(--gh-border-strong);
  background: var(--gh-bg-2);
}
.mc-icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.mc-icon-btn--danger:hover:not(:disabled) {
  color: var(--gh-error);
  border-color: var(--gh-error);
  background: var(--gh-error-subtle);
}
.mc-icon-btn .mdi {
  font-size: 15px;
}

/* 状态徽章 */
.mc-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-medium, 500);
  border-radius: var(--gh-radius-full, 999px);
  border: 1px solid transparent;
  background: var(--gh-bg-2);
  color: var(--gh-text-2);
  cursor: default;
}
.mc-badge.is-clickable {
  cursor: pointer;
}
.mc-badge[data-tone='brand'] {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
}
.mc-badge[data-tone='success'] {
  background: var(--gh-success-subtle);
  color: var(--gh-success);
}
.mc-badge[data-tone='warning'] {
  background: var(--gh-warning-subtle);
  color: var(--gh-warning);
}
.mc-badge[data-tone='info'] {
  background: var(--gh-info-subtle);
  color: var(--gh-info);
}
.mc-badge[data-tone='muted'] {
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
}

/* 进度 */
.mc-progress {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  min-width: 140px;
}
.mc-progress__bar {
  flex: 1;
  height: 8px;
  background: var(--gh-bg-3);
  border-radius: var(--gh-radius-full, 999px);
  overflow: hidden;
}
.mc-progress__fill {
  display: block;
  height: 100%;
  background: var(--gh-success);
  transition: width var(--gh-duration-slow, 320ms) var(--gh-ease, ease);
}
.mc-progress__text {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono);
  white-space: nowrap;
}
.mc-progress__counts {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  flex-wrap: wrap;
}
.mc-count {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-medium, 500);
  border-radius: var(--gh-radius-full, 999px);
  border: 1px solid;
}
.mc-count[data-tone='success'] {
  color: var(--gh-success);
  border-color: var(--gh-success);
  background: var(--gh-success-subtle);
}
.mc-count[data-tone='brand'] {
  color: var(--gh-brand);
  border-color: var(--gh-brand);
  background: var(--gh-brand-subtle);
}
.mc-count .mdi {
  font-size: 13px;
}

/* 翻页 */
.mc-pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--gh-space-4, 16px);
  padding: var(--gh-space-3, 12px);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}
.mc-pager__per {
  display: flex;
  align-items: center;
  gap: 6px;
}
.mc-pager__select {
  height: 26px;
  padding: 0 6px;
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm, 4px);
  color: var(--gh-text-1);
  font-family: inherit;
  font-size: var(--gh-text-xs, 11px);
  cursor: pointer;
}
.mc-pager__nav {
  display: flex;
  gap: 4px;
}

/* loading spinner */
.mc-spin {
  width: 12px;
  height: 12px;
  border: 1.5px solid var(--gh-border-strong);
  border-top-color: transparent;
  border-radius: 50%;
  animation: mc-rt-spin 0.8s linear infinite;
  flex-shrink: 0;
}
@keyframes mc-rt-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mc-spin {
    animation: none;
  }
  .mc-progress__fill {
    transition: none;
  }
}
</style>
