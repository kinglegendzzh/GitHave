/**
 * buildEstimate — 函数索引构建的规模分类 + 耗时估算（纯函数，可单测）
 *
 * spec-008 C5。抽自 v1 buildMemoryFlash 内联逻辑，行为等价。
 */
import { translate as t } from '../i18n/runtime.js'

const MIN_N = 0.5
const MAX_N = 2

/**
 * 按函数总数分类仓库规模。
 * @returns {{ type: string, canBuildFull: boolean }}
 */
export function classifyRepoSize(total) {
  const n = Number(total) || 0
  if (n < 100) return { type: t('subviews.buildEstimate.sizeXxs'), canBuildFull: true }
  if (n < 500) return { type: t('subviews.buildEstimate.sizeXs'), canBuildFull: true }
  if (n < 1000) return { type: t('subviews.buildEstimate.sizeS'), canBuildFull: true }
  if (n < 10000) return { type: t('subviews.buildEstimate.sizeL'), canBuildFull: false }
  return { type: t('subviews.buildEstimate.sizeXl'), canBuildFull: false }
}

/** 秒数 → '秒' / '分钟' 文案（v1 同款，>=60s 转分钟取整）。 */
function fmtTime(sec) {
  return sec < 60
    ? t('subviews.buildEstimate.seconds', { n: sec })
    : t('subviews.buildEstimate.minutes', { n: (sec / 60).toFixed(0) })
}

/**
 * 估算构建耗时区间。
 * @param {number} count  待构建函数数
 * @returns {{ min: string, max: string }}
 */
export function estimateBuildTime(count) {
  const n = Number(count) || 0
  return { min: fmtTime(n * MIN_N), max: fmtTime(n * MAX_N) }
}

/**
 * 生成构建确认文案（v1 buildMemoryFlash 同款分支）。
 * @param {{ exists, total, scanned, progress, repoSizeType, canBuildFull }} o
 */
export function buildConfirmMessage({
  exists,
  total = 0,
  scanned = 0,
  progress = 0,
  repoSizeType = '',
  canBuildFull = false
}) {
  if (exists) {
    const left = total - scanned
    const { min, max } = estimateBuildTime(left)
    return t('subviews.buildEstimate.msgPartial', {
      size: repoSizeType,
      scanned,
      left,
      progress,
      min,
      max
    })
  }
  const { min, max } = estimateBuildTime(total)
  let msg = t('subviews.buildEstimate.msgBase', { size: repoSizeType, total, min, max })
  if (canBuildFull) {
    msg += t('subviews.buildEstimate.msgBaseAsk')
  } else {
    msg += t('subviews.buildEstimate.msgLargeWarn')
  }
  return msg
}

/** 构建按钮文案（v1 同款）。 */
export function buildButtonLabel({ exists, progress }) {
  if (!exists && progress > 0 && progress < 100) return t('subviews.buildEstimate.btnContinue')
  if (exists && progress >= 100) return t('subviews.buildEstimate.btnUpdate')
  return t('subviews.buildEstimate.btnConfirm')
}
