/**
 * spaceLensContextMenu — 构造右键菜单项
 *
 * spec-002 v2.1 polish。
 *
 * 复刻 v1 SpaceLens.vue 的 menuItems 行为，适配 v2 sheet 系统：
 * - "检查索引状态" 暂占位（C7+ 接 IPC）
 * - "从代码视窗查看" → router.push /finder
 * - "在 IDE 中打开" → router.push /ide
 * - "生成代码分析报告" → openSheet('report')
 * - "解释并生成流程图" → openSheet('architecture')
 * - "复制路径" → navigator.clipboard
 */

export function buildNodeContextMenuItems(node, { store, router }) {
  if (!node) return []

  const path = node.path || node.fullPath || ''

  // 索引状态项（v1 同款动态 title）
  const status = store?.indexStatusCache?.get?.(path)
  let indexTitle = '检查索引状态'
  let indexIcon = 'mdi-database-search'
  let indexTone = ''
  if (status?.loading) {
    indexTitle = '检查索引状态 (检查中…)'
    indexIcon = 'mdi-loading mdi-spin'
  } else if (status?._fetched) {
    if (status.hasIndex) {
      indexTitle = `已索引 · ${status.totalFunctions} 函数 / ${status.totalFiles} 文件`
      indexIcon = 'mdi-database-check'
    } else {
      indexTitle = '未索引 (点击检查)'
      indexIcon = 'mdi-database-remove-outline'
      indexTone = 'warning'
    }
  }

  const items = [
    {
      title: indexTitle,
      icon: indexIcon,
      tone: indexTone,
      action: async () => {
        // 强制刷新索引状态 + toast 反馈
        if (!path) return
        store.indexStatusCache.delete(path)
        store.indexStatusCache = new Map(store.indexStatusCache)
        const s = await store.loadIndexStatus(path)
        if (s?.hasIndex) {
          store.showToast?.(
            `已索引 · ${s.totalFunctions} 函数 / ${s.totalFiles} 文件`,
            'success',
            2500
          )
        } else {
          store.showToast?.('当前路径未索引', 'warning', 2500)
        }
      }
    },
    { divider: true },
    {
      title: '从代码视窗打开',
      icon: 'mdi-folder-multiple-outline',
      action: () => {
        if (!path) return
        // Vue Router 会自动编码 params；手动 encodeURIComponent 会造成
        // 双重编码（/ → %252F），导致 finder 收到错误路径
        router?.push({ name: 'finder', params: { localPath: path } }).catch(() => {})
      }
    },
    {
      title: '在 IDE 中打开',
      icon: 'mdi-code-braces',
      action: () => {
        if (!path) return
        router?.push({ name: 'ide', params: { localPath: path } }).catch(() => {})
      }
    },
    { divider: true },
    {
      title: '生成代码分析报告',
      icon: 'mdi-file-document-outline',
      action: () => {
        // v1 同款：直接对当前 path 触发，不弹 scope picker
        store.startAnalysisAtPath('deepResearch', node)
      }
    },
    {
      title: '解释并生成流程图',
      icon: 'mdi-sitemap',
      action: () => {
        store.startAnalysisAtPath('flowChart', node)
      }
    },
    {
      title: '构建索引',
      icon: 'mdi-database-plus',
      action: () => {
        // 构建索引保留 scope picker，因为 v1 这里也是弹 drawer 让用户选
        store.openSheet('index', { path })
      }
    },
    { divider: true },
    {
      title: '查看详情',
      icon: 'mdi-information-outline',
      action: () => {
        store.openNodeSheet(node)
      }
    },
    {
      title: '复制路径',
      icon: 'mdi-content-copy',
      action: () => {
        if (!path) return
        if (navigator?.clipboard?.writeText) {
          navigator.clipboard
            .writeText(path)
            .then(() => store.showToast?.('已复制路径', 'success', 1500))
            .catch(() => store.showToast?.('复制失败', 'error', 1500))
        }
      }
    }
  ]

  return items
}
