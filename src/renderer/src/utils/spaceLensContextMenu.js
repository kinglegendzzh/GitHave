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

import { translate as t } from '../i18n/runtime.js'

export function buildNodeContextMenuItems(node, { store, router }) {
  if (!node) return []

  const path = node.path || node.fullPath || ''

  // 索引状态项（v1 同款动态 title）
  const status = store?.indexStatusCache?.get?.(path)
  let indexTitle = t('subviews.sl.contextMenu.checkIndex')
  let indexIcon = 'mdi-database-search'
  let indexTone = ''
  if (status?.loading) {
    indexTitle = t('subviews.sl.contextMenu.checkIndexLoading')
    indexIcon = 'mdi-loading mdi-spin'
  } else if (status?._fetched) {
    if (status.hasIndex) {
      indexTitle = t('subviews.sl.contextMenu.indexedTitle', {
        fn: status.totalFunctions,
        file: status.totalFiles
      })
      indexIcon = 'mdi-database-check'
    } else {
      indexTitle = t('subviews.sl.contextMenu.notIndexedClick')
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
            t('subviews.sl.contextMenu.indexedToast', { fn: s.totalFunctions, file: s.totalFiles }),
            'success',
            2500
          )
        } else {
          store.showToast?.(t('subviews.sl.contextMenu.notIndexedToast'), 'warning', 2500)
        }
      }
    },
    { divider: true },
    {
      title: t('subviews.sl.contextMenu.fromFinder'),
      icon: 'mdi-folder-multiple-outline',
      action: () => {
        if (!path) return
        // Vue Router 会自动编码 params；手动 encodeURIComponent 会造成
        // 双重编码（/ → %252F），导致 finder 收到错误路径
        router?.push({ name: 'finder', params: { localPath: path } }).catch(() => {})
      }
    },
    {
      title: t('subviews.sl.contextMenu.openInIde'),
      icon: 'mdi-code-braces',
      action: () => {
        if (!path) return
        router?.push({ name: 'ide', params: { localPath: path } }).catch(() => {})
      }
    },
    { divider: true },
    {
      title: t('subviews.sl.contextMenu.genReport'),
      icon: 'mdi-file-document-outline',
      action: () => {
        // v1 同款：直接对当前 path 触发，不弹 scope picker
        store.startAnalysisAtPath('deepResearch', node)
      }
    },
    {
      title: t('subviews.sl.contextMenu.genFlow'),
      icon: 'mdi-sitemap',
      action: () => {
        store.startAnalysisAtPath('flowChart', node)
      }
    },
    {
      title: t('subviews.sl.contextMenu.buildIndex'),
      icon: 'mdi-database-plus',
      action: () => {
        // 构建索引保留 scope picker，因为 v1 这里也是弹 drawer 让用户选
        store.openSheet('index', { path })
      }
    },
    { divider: true },
    {
      title: t('subviews.sl.contextMenu.viewDetail'),
      icon: 'mdi-information-outline',
      action: () => {
        store.openNodeSheet(node)
      }
    },
    {
      title: t('subviews.sl.contextMenu.copyPath'),
      icon: 'mdi-content-copy',
      action: () => {
        if (!path) return
        if (navigator?.clipboard?.writeText) {
          navigator.clipboard
            .writeText(path)
            .then(() => store.showToast?.(t('subviews.sl.contextMenu.copiedToast'), 'success', 1500))
            .catch(() => store.showToast?.(t('subviews.sl.contextMenu.copyFailToast'), 'error', 1500))
        }
      }
    }
  ]

  return items
}
