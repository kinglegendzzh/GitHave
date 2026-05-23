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

  const items = [
    {
      title: '从代码视窗查看',
      icon: 'mdi-folder-multiple-outline',
      action: () => {
        if (!path) return
        router
          ?.push({ name: 'finder', params: { localPath: encodeURIComponent(path) } })
          .catch(() => {})
      }
    },
    {
      title: '在 IDE 中打开',
      icon: 'mdi-code-braces',
      action: () => {
        if (!path) return
        router
          ?.push({ name: 'ide', params: { localPath: encodeURIComponent(path) } })
          .catch(() => {})
      }
    },
    { divider: true },
    {
      title: '生成代码分析报告',
      icon: 'mdi-file-document-outline',
      action: () => {
        store.openSheet('report', { path })
      }
    },
    {
      title: '解释并生成流程图',
      icon: 'mdi-sitemap',
      action: () => {
        store.openSheet('architecture', { path })
      }
    },
    {
      title: '构建索引',
      icon: 'mdi-database-plus',
      action: () => {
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
