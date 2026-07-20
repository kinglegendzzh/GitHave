/**
 * memoryCardStatus — 仓库索引状态 → 徽章 token 映射（纯函数，可单测）
 *
 * spec-008 C2。把 v1 的多 Material 色 chip 收敛为 token 驱动的 tone。
 */
import { translate as t } from '../i18n/runtime.js'

/**
 * @param {object} repo  { moduleAnalyzing, indexing, hasFullIndex, hasMemoryFlash }
 * @returns {{ key, label, tone, clickable }}
 *   tone ∈ 'info'|'warning'|'brand'|'success'|'muted'
 */
export function repoStatus(repo) {
  if (!repo || typeof repo !== 'object') {
    return { key: 'none', label: t('subviews.memoryCardStatus.none'), tone: 'muted', clickable: false }
  }
  if (repo.moduleAnalyzing) {
    return { key: 'analyzing', label: t('subviews.memoryCardStatus.analyzing'), tone: 'info', clickable: true }
  }
  if (repo.indexing) {
    return { key: 'indexing', label: t('subviews.memoryCardStatus.indexing'), tone: 'warning', clickable: false }
  }
  if (repo.hasFullIndex) {
    return { key: 'full', label: t('subviews.memoryCardStatus.full'), tone: 'brand', clickable: false }
  }
  if (repo.hasMemoryFlash) {
    return { key: 'built', label: t('subviews.memoryCardStatus.built'), tone: 'success', clickable: false }
  }
  return { key: 'none', label: t('subviews.memoryCardStatus.none'), tone: 'muted', clickable: false }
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
