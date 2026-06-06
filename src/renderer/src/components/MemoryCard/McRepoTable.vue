<script setup>
/**
 * McRepoTable — 仓库列表自写 token 表（替换 v1 v-data-table）
 *
 * spec-008 C2 ship（alpha gate）：表头 + 行 + 状态徽章 + 进度条 + 操作列。
 *
 * 状态唯一来源 useMemoryCard()。行操作（C7 全接入）：构建/更新走 sheet，
 * 导出/排除规则/重置/删除走 store 方法 + 二次确认。模块分析徽章可点跳脉络感知。
 */
import { useRouter } from 'vue-router'
import { useMemoryCard } from '../../composables/useMemoryCard.js'
import { repoStatus, repoProgressPercent } from '../../utils/memoryCardStatus.js'

defineOptions({ name: 'McRepoTable' })

const store = useMemoryCard()
const router = useRouter()

function onStatusClick(repo) {
  const st = repoStatus(repo)
  if (st.clickable) {
    // 正在模块分析 → 跳脉络感知
    router.push({ name: 'moduleGraphs', query: { localPath: repo.local_path } }).catch(() => {})
  }
}
</script>

<template>
  <div class="mc-table">
    <div v-if="store.loading.value" class="mc-table__loading">加载仓库中…</div>

    <div v-else-if="!store.filteredRepos.value.length" class="mc-table__empty">
      暂无仓库（可在「仓库」页添加，或调整搜索条件）
    </div>

    <table v-else class="mc-table__grid">
      <thead>
        <tr>
          <th class="mc-table__th mc-table__th--name">仓库</th>
          <th class="mc-table__th mc-table__th--status">索引状态</th>
          <th class="mc-table__th mc-table__th--progress">进度</th>
          <th class="mc-table__th mc-table__th--actions">操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="repo in store.filteredRepos.value" :key="repo.id" class="mc-table__row">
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
              :title="repoStatus(repo).clickable ? '点我查看模块分析进度' : ''"
              @click="onStatusClick(repo)"
            >
              {{ repoStatus(repo).label }}
            </button>
          </td>

          <!-- 进度 -->
          <td class="mc-table__td">
            <div
              v-if="repo.indexing || (repo.moduleAnalyzing && repo.taskData)"
              class="mc-progress"
            >
              <div class="mc-progress__bar">
                <span
                  class="mc-progress__fill"
                  :style="{ width: repoProgressPercent(repo) + '%' }"
                />
              </div>
              <span class="mc-progress__text">
                <template v-if="repo.moduleAnalyzing && repo.taskData">
                  {{ repo.taskData.completed }}/{{ repo.taskData.total }}
                </template>
                <template v-else>{{ repoProgressPercent(repo) }}%</template>
              </span>
            </div>
            <span v-else class="mc-table__muted">—</span>
          </td>

          <!-- 操作（C7：全行操作接入）-->
          <td class="mc-table__td">
            <div class="mc-table__actions">
              <button
                type="button"
                class="mc-table__btn mc-table__btn--primary"
                @click="store.prepareBuild(repo)"
              >
                {{ repo.hasMemoryFlash ? '更新' : '构建' }}
              </button>
              <button type="button" class="mc-icon-btn" title="导出索引" @click="store.exportIndex(repo)">
                <i class="mdi mdi-export-variant" aria-hidden="true"></i>
              </button>
              <button type="button" class="mc-icon-btn" title="排除规则" @click="store.openExclude(repo)">
                <i class="mdi mdi-filter-cog-outline" aria-hidden="true"></i>
              </button>
              <button
                type="button"
                class="mc-icon-btn"
                :title="repo.indexing ? '停止构建' : '重置索引'"
                @click="store.resetIndex(repo)"
              >
                <i class="mdi mdi-backup-restore" aria-hidden="true"></i>
              </button>
              <button type="button" class="mc-icon-btn mc-icon-btn--danger" title="清除索引" @click="store.deleteIndex(repo)">
                <i class="mdi mdi-trash-can-outline" aria-hidden="true"></i>
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.mc-table {
  width: 100%;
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
.mc-table__btn:hover {
  border-color: var(--gh-border-strong);
}
.mc-table__btn--primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
}
.mc-table__btn--primary:hover {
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
.mc-icon-btn:hover {
  color: var(--gh-text-1);
  border-color: var(--gh-border-strong);
  background: var(--gh-bg-2);
}
.mc-icon-btn--danger:hover {
  color: var(--gh-error);
  border-color: var(--gh-error);
  background: var(--gh-error-subtle);
}
.mc-icon-btn .mdi {
  font-size: 15px;
}

/* 状态徽章 — token tone 驱动（替换 v1 orange/purple/success/grey chip）*/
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

/* 进度条 */
.mc-progress {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  min-width: 120px;
}
.mc-progress__bar {
  flex: 1;
  height: 6px;
  background: var(--gh-bg-3);
  border-radius: var(--gh-radius-full, 999px);
  overflow: hidden;
}
.mc-progress__fill {
  display: block;
  height: 100%;
  background: var(--gh-brand);
  transition: width var(--gh-duration-slow, 320ms) var(--gh-ease, ease);
}
.mc-progress__text {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono);
  white-space: nowrap;
}
</style>
