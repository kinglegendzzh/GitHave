/**
 * memoryCardStatus — 仓库索引状态 → 徽章 token 映射（纯函数，可单测）
 *
 * spec-008 C2。把 v1 的多 Material 色 chip 收敛为 token 驱动的 tone。
 */

/**
 * @param {object} repo  { moduleAnalyzing, indexing, hasFullIndex, hasMemoryFlash }
 * @returns {{ key, label, tone, clickable }}
 *   tone ∈ 'info'|'warning'|'brand'|'success'|'muted'
 */
export function repoStatus(repo) {
  if (!repo || typeof repo !== 'object') {
    return { key: 'none', label: '未构建', tone: 'muted', clickable: false }
  }
  if (repo.moduleAnalyzing) {
    return { key: 'analyzing', label: '正在模块分析', tone: 'info', clickable: true }
  }
  if (repo.indexing) {
    return { key: 'indexing', label: '正在构建', tone: 'warning', clickable: false }
  }
  if (repo.hasFullIndex) {
    return { key: 'full', label: '已全量构建', tone: 'brand', clickable: false }
  }
  if (repo.hasMemoryFlash) {
    return { key: 'built', label: '已构建', tone: 'success', clickable: false }
  }
  return { key: 'none', label: '未构建', tone: 'muted', clickable: false }
}

/**
 * 进度百分比（0-100）。模块分析优先，否则索引进度。
 */
export function repoProgressPercent(repo) {
  if (!repo) return 0
  if (repo.moduleAnalyzing && repo.taskData) {
    return Math.max(0, Math.min(100, repo.taskData.percent || 0))
  }
  return Math.max(0, Math.min(100, repo.indexProgress || 0))
}
