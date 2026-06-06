/**
 * buildEstimate — 函数索引构建的规模分类 + 耗时估算（纯函数，可单测）
 *
 * spec-008 C5。抽自 v1 buildMemoryFlash 内联逻辑，行为等价。
 */

const MIN_N = 0.5
const MAX_N = 2

/**
 * 按函数总数分类仓库规模。
 * @returns {{ type: string, canBuildFull: boolean }}
 */
export function classifyRepoSize(total) {
  const n = Number(total) || 0
  if (n < 100) return { type: '超小型仓库', canBuildFull: true }
  if (n < 500) return { type: '小型仓库', canBuildFull: true }
  if (n < 1000) return { type: '中型仓库', canBuildFull: true }
  if (n < 10000) return { type: '大型仓库', canBuildFull: false }
  return { type: '超大型仓库', canBuildFull: false }
}

/** 秒数 → '秒' / '分钟' 文案（v1 同款，>=60s 转分钟取整）。 */
function fmtTime(sec) {
  return sec < 60 ? `${sec}秒` : `${(sec / 60).toFixed(0)}分钟`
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
    return `该仓库(${repoSizeType})已构建${scanned}个函数，还剩${left}，完整度为${progress}%。是否重新构建函数索引？预计需要花费${min}~${max}。`
  }
  const { min, max } = estimateBuildTime(total)
  let msg = `该仓库为${repoSizeType}，包含${total}个函数，预计需要花费${min}~${max}。`
  if (canBuildFull) {
    msg += '是否构建函数索引？'
  } else {
    msg +=
      '为了节省电脑性能，对于大于1000个函数的仓库，建议你 1. 使用云端模型构建函数索引，2. 从社区一键导入索引，3. 从「空间透镜」自行批量构建索引。是否继续构建？'
  }
  return msg
}

/** 构建按钮文案（v1 同款）。 */
export function buildButtonLabel({ exists, progress }) {
  if (!exists && progress > 0 && progress < 100) return '继续构建'
  if (exists && progress >= 100) return '更新'
  return '确认构建'
}
