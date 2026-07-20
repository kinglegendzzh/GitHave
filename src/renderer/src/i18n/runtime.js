const fallbackMessages = {
  'subviews.buildEstimate.sizeXxs': '超小型仓库',
  'subviews.buildEstimate.sizeXs': '小型仓库',
  'subviews.buildEstimate.sizeS': '中型仓库',
  'subviews.buildEstimate.sizeL': '大型仓库',
  'subviews.buildEstimate.sizeXl': '超大型仓库',
  'subviews.buildEstimate.seconds': '{n}秒',
  'subviews.buildEstimate.minutes': '{n}分钟',
  'subviews.buildEstimate.msgPartial':
    '该仓库({size})已构建{scanned}个函数，还剩{left}，完整度为{progress}%。是否重新构建函数索引？预计需要花费{min}~{max}。',
  'subviews.buildEstimate.msgBase': '该仓库为{size}，包含{total}个函数，预计需要花费{min}~{max}。',
  'subviews.buildEstimate.msgBaseAsk': '是否构建函数索引？',
  'subviews.buildEstimate.msgLargeWarn':
    '为了节省电脑性能，对于大于1000个函数的仓库，建议你 1. 使用云端模型构建函数索引，2. 从社区一键导入索引，3. 从「空间透镜」自行批量构建索引。是否继续构建？',
  'subviews.buildEstimate.btnContinue': '继续构建',
  'subviews.buildEstimate.btnUpdate': '更新',
  'subviews.buildEstimate.btnConfirm': '确认构建',
  'subviews.memoryCardStatus.none': '未构建',
  'subviews.memoryCardStatus.analyzing': '正在模块分析',
  'subviews.memoryCardStatus.indexing': '正在构建',
  'subviews.memoryCardStatus.full': '已全量构建',
  'subviews.memoryCardStatus.built': '已构建'
}

let activeTranslator = null

function interpolate(template, named = {}) {
  return template.replace(/\{([^}]+)\}/g, (_, key) => String(named[key] ?? `{${key}}`))
}

export function setTranslator(translator) {
  activeTranslator = typeof translator === 'function' ? translator : null
}

export function translate(key, named = {}) {
  if (activeTranslator) return activeTranslator(key, named)
  const fallback = fallbackMessages[key]
  return fallback ? interpolate(fallback, named) : key
}
