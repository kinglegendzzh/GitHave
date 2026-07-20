/**
 * useSpaceLens — SpaceLensV2 单例 composable
 *
 * spec-002 v2 strategy C1：在 C1 ship 之前冻结状态契约，所有 Sl* 子组件
 * **只从这个 composable 读写状态**，禁止互相 props 直传业务 state。
 * 父子状态散架问题（上次回退的根因之一）从源头消解。
 *
 * 模块级单例：所有 import 这个 hook 的地方共享同一份 reactive state。
 *
 * C1 阶段：字段全部就位，方法签名定型，实现暂时占位 / TODO 注释。
 * 后续 cut 逐步把方法体接上真实 IPC。
 */
import { ref, reactive, computed } from 'vue'
import { listRepos, checkIndexApi } from '../service/api'
import { buildFileTreeAsync, analyzeFileTypes, computeScanDepth } from '../utils/sunburstScan.js'

// ── 模块级单例 ──────────────────────────────────────────────────────────
let _instance = null

function createStore() {
  // —— 数据 ——
  const repoPath = ref('')
  const repos = ref([]) // PathSuggestion[]: { title, value }
  const lensData = ref(null) // 旭日图 hierarchy 数据
  const fileTypeStats = ref([]) // [{ ext, count, percent, color }]
  const isScanning = ref(false)
  const progress = ref(null) // { percent, message, scanned, total } | null
  const fullScan = ref(false)
  const fileTreeRaw = ref(null) // 原始 fileTree（buildFileTreeAsync 产物）
  const scanDepth = ref(3)

  // —— 钻取栈 ——
  const breadcrumb = ref([]) // [{ name, path, depth }]
  const activeNode = ref(null) // 当前点击/聚焦节点

  // —— sheet 控制 ——
  const activeSheet = ref(null) // 'palette'|'weight'|'report'|'architecture'|'finder'|'index'|null
  const sheetData = ref(null) // payload，因 kind 而异
  const activeNodeSheet = ref(null) // 节点详情 sheet（与 activeSheet 互斥）

  // —— 视觉偏好（localStorage 持久化） ——
  const palette = ref(null) // 当前色卡
  const colorMode = ref('horizontal') // 'horizontal' | 'vertical'
  const aiReferenceMode = ref(null) // null=未选 / true=索引+源码 / false=仅索引

  // —— 旁路 hover（外部组件如 SlDirectoryList 通知 SlSunburst 高亮）——
  const externalHoverPath = ref(null) // string | null

  function setExternalHover(path) {
    externalHoverPath.value = path || null
  }

  // —— 索引状态缓存（v1 hoverApiCache + indexStatusMap 合并）——
  // path → { hasIndex, totalFunctions, totalFiles, realFiles, functions[], loading, error }
  const indexStatusCache = ref(new Map())

  /**
   * 异步加载某路径的索引状态。带缓存。
   * v1 同款 API：checkIndexApi(projectDir, relativePath)
   */
  async function loadIndexStatus(fullPath) {
    if (!fullPath || !repoPath.value) return null
    const cached = indexStatusCache.value.get(fullPath)
    if (cached && !cached.loading && cached._fetched) return cached

    // 标记 loading 占位（避免重复请求）
    const placeholder = { loading: true, hasIndex: false }
    indexStatusCache.value.set(fullPath, placeholder)
    // 触发 reactivity：reassign Map 引用
    indexStatusCache.value = new Map(indexStatusCache.value)

    try {
      const projectDir = repoPath.value
      const relativePath = fullPath.replace(repoPath.value, '').replace(/^[/\\]/, '')
      const resp = await checkIndexApi(projectDir, relativePath)
      const data = resp?.data?.data || {}
      const totalFunctions = data.total_function_count || 0
      const totalFiles = data.total_file_count || 0
      const realFiles = data.real_file_count || 0
      const functionDetails = data.function_details || data.functions || []

      // v2.7: 提取 AI 模块描述（参考 FileBrowser.loadFileAiDescription 同款）
      let aiDescription = ''
      if (data.modules?.current?.length > 0) {
        aiDescription = data.modules.current[0].description || ''
      }
      // fallback: 从函数 description 拼摘要
      if (!aiDescription && data.functions && typeof data.functions === 'object') {
        const firstFnList = Array.isArray(data.functions)
          ? data.functions
          : Object.values(data.functions)[0]
        if (firstFnList && firstFnList.length) {
          const descs = firstFnList
            .slice(0, 3)
            .map((fn) => {
              if (!fn.description) return ''
              try {
                const parsed = JSON.parse(fn.description)
                return parsed.description || ''
              } catch {
                return fn.description
              }
            })
            .filter((s) => s && s.trim())
          if (descs.length) aiDescription = descs.join('；')
        }
      }

      const status = {
        loading: false,
        _fetched: true,
        hasIndex: totalFunctions > 0 || totalFiles > 0,
        totalFunctions,
        totalFiles,
        realFiles,
        functions: functionDetails,
        aiDescription,
        modules: data.modules || null
      }
      indexStatusCache.value.set(fullPath, status)
      indexStatusCache.value = new Map(indexStatusCache.value)
      return status
    } catch (err) {
      const status = {
        loading: false,
        _fetched: true,
        hasIndex: false,
        totalFunctions: 0,
        totalFiles: 0,
        realFiles: 0,
        functions: [],
        error: err?.message || 'unknown'
      }
      indexStatusCache.value.set(fullPath, status)
      indexStatusCache.value = new Map(indexStatusCache.value)
      return status
    }
  }

  function clearIndexStatusCache() {
    indexStatusCache.value = new Map()
  }

  // —— AnalysisReportModal 状态（v1 同款流式输出弹窗）——
  // visible / repoID / targetPath / scopeText / apiType / wholeCode / count / config
  const analysisModal = ref({
    visible: false,
    repoID: '',
    targetPath: '',
    scopeText: '',
    apiType: 'deepResearch', // 'deepResearch' | 'flowChart'
    wholeCode: false,
    count: 0,
    config: null
  })

  function openAnalysisModal(opts) {
    // v2.7 fix: 已有 modal 打开时拒绝重复 open，避免 visible 抖动 →
    // AnalysisReportModal.watch(visible) 重新触发 startStreaming
    if (analysisModal.value.visible) {
      console.warn('[openAnalysisModal] 已有分析任务进行中，拒绝并发 open')
      return false
    }
    analysisModal.value = {
      visible: true,
      repoID: String(opts.repoID || ''),
      targetPath: opts.targetPath || '',
      scopeText: opts.scopeText || '',
      apiType: opts.apiType || 'deepResearch',
      wholeCode: opts.wholeCode ?? false,
      count: opts.count || 0,
      config: opts.config || null
    }
    return true
  }

  function closeAnalysisModal() {
    // v2.7 fix: 只翻 visible，不整对象 replace（避免 props 抖动让 modal
    // 内部 watch 误触；保持其余字段稳定即可，下次 open 会重写）
    if (!analysisModal.value.visible) return
    analysisModal.value.visible = false
  }

  /**
   * 直接对某个路径触发分析（右键菜单用，不弹 scope picker）。
   * v1 generateFileAnalysisReport / generateFolderArchitectureMap 同款。
   *
   * @param {'deepResearch'|'flowChart'} apiType
   * @param {Object} node 节点 plain 表示（含 path / isDirectory / count）
   */
  async function startAnalysisAtPath(apiType, node) {
    if (!node?.path) {
      showToast?.('未指定目标路径', 'warning', 2000)
      return
    }
    const repoMeta = findRepoMeta()
    if (!repoMeta) {
      showToast?.('请先选择仓库', 'warning', 2000)
      return
    }
    if (!repoMeta.id) {
      showToast?.('当前仓库缺少 ID，无法生成（请刷新仓库列表）', 'error', 3000)
      return
    }
    const targetPath = node.path
    const scopeText = node.isDirectory ? '单点目录' : '单点文件'
    const isFile = !node.isDirectory

    // v1 同款：检查 fm_http 索引状态
    try {
      if (typeof window !== 'undefined' && window.electron?.checkMemoryFlashStatus) {
        const status = await window.electron.checkMemoryFlashStatus(repoPath.value)
        if (status?.indexing) {
          window.alert(`检测到正在对 "${targetPath}" 构建索引，请等待索引构建完成后再分析`)
          return
        }
      }
    } catch (err) {
      console.warn('[startAnalysisAtPath] checkMemoryFlashStatus failed:', err?.message || err)
    }

    const count = isFile ? 1 : node.count || 1
    const wholeCode = isFile ? true : !!aiReferenceMode.value

    openAnalysisModal({
      repoID: repoMeta.id,
      targetPath,
      scopeText,
      apiType,
      wholeCode,
      count,
      config: null
    })
    showToast?.(
      `正在为 ${node.name || targetPath} 生成${apiType === 'flowChart' ? '流程图' : '分析报告'}…`,
      'info',
      2000
    )
  }

  // —— 当前焦点目录路径（用于 scope='current'）——
  // 返回 breadcrumb 末项的 path，没有时回 repoPath
  const currentFocusPath = computed(() => {
    const tail = breadcrumb.value[breadcrumb.value.length - 1]
    return tail?.path || repoPath.value
  })

  // —— 当前焦点节点（lensData 中匹配 currentFocusPath 的 node）——
  const currentFocusNode = computed(() => {
    if (!lensData.value) return null
    if (breadcrumb.value.length === 0) return lensData.value
    const target = currentFocusPath.value
    return findNodeByPath(lensData.value, target) || lensData.value
  })

  // —— 当前焦点的 children（用于 SlDirectoryList 跟随钻取）——
  // 目录优先 (isDirectory desc)，size desc 次排
  const currentFocusChildren = computed(() => {
    const node = currentFocusNode.value
    if (!node?.children) return []
    return [...node.children].sort((a, b) => {
      const aDir = !!a.isDirectory || !!(a.children && a.children.length)
      const bDir = !!b.isDirectory || !!(b.children && b.children.length)
      if (aDir !== bDir) return aDir ? -1 : 1
      return (b.size || 0) - (a.size || 0)
    })
  })

  function findNodeByPath(root, fullPath) {
    if (!root) return null
    if (root.fullPath === fullPath) return root
    if (!root.children) return null
    for (const c of root.children) {
      const f = findNodeByPath(c, fullPath)
      if (f) return f
    }
    return null
  }

  // —— Repo 元数据（id 来源于 repos 列表）——
  function findRepoMeta() {
    return repos.value.find((r) => r.value === repoPath.value) || null
  }

  // —— 右键上下文菜单（v2.1 polish） ——
  const contextMenu = ref(null) // { position:{x,y}, node, items } | null

  function openContextMenu({ x, y, node, items }) {
    contextMenu.value = { position: { x, y }, node, items }
    // 互斥：打开 context menu 时关闭其他浮层
    activeSheet.value = null
  }

  function closeContextMenu() {
    contextMenu.value = null
  }

  // —— Toast 通知（C7 ship） ——
  const toast = ref(null) // { id, message, tone, ts } | null
  let _toastTimer = null

  function showToast(message, tone = 'info', durationMs = 3000) {
    if (_toastTimer) clearTimeout(_toastTimer)
    toast.value = {
      id: Date.now(),
      message,
      tone, // 'info' | 'success' | 'warning' | 'error'
      ts: Date.now()
    }
    _toastTimer = setTimeout(() => {
      toast.value = null
    }, durationMs)
  }

  function hideToast() {
    if (_toastTimer) clearTimeout(_toastTimer)
    toast.value = null
  }

  // —— 派生状态 ——
  const canScan = computed(() => repoPath.value && !isScanning.value)
  const hasData = computed(() => !!lensData.value)

  // —— 动作 ——

  /**
   * 加载仓库列表到 repos。
   * v1 通过 IPC + service/api.listRepos 拿仓库。这里复用 listRepos()。
   */
  async function loadRepos() {
    try {
      const resp = await listRepos()
      const list = resp?.data?.list || resp?.data || []
      // v2.6: 保留 id（v1 用 selectedItem.id 作为 AnalysisReportModal 的
      // repoID，缺失会导致分析 API 调用失败）
      // v2.7: 加 branch / description / repoUrl 给富下拉用
      repos.value = list.map((r) => ({
        id: r.id ?? r.ID ?? r.repo_id ?? null,
        title: r.name || r.title || r.value,
        value: r.local_path || r.value || r.path || r.name,
        branch: r.branch || '',
        description: r.description || r.desc || '',
        repoUrl: r.repo_url || r.url || '',
        repo_url: r.repo_url || r.url || '' // 兼容旧字段名
      }))
    } catch (err) {
      console.warn('[useSpaceLens.loadRepos] failed:', err?.message || err)
      repos.value = []
    }
  }

  // C2: scan 取消标记（buildFileTreeAsync 不支持 AbortSignal，
  // 这里用变量软取消——下次 onEnter 检查到 abort 直接 throw）
  let _scanAbort = false

  /**
   * 触发深度扫描。C2 ship。
   * 通过 utils/sunburstScan 复用 v1 buildFileTreeAsync 算法。
   *
   * @param {Object} [opts]
   * @param {boolean} [opts.fullScan]
   */
  async function triggerScan(opts = {}) {
    if (!repoPath.value || isScanning.value) return
    if (typeof window === 'undefined' || !window.electron) {
      console.warn('[triggerScan] window.electron 不可用，跳过扫描')
      return
    }

    isScanning.value = true
    _scanAbort = false

    // 规范化路径（v1 同款）
    try {
      repoPath.value = window.electron.normalize(repoPath.value)
    } catch {
      /* normalize 失败保留原值 */
    }

    const useFullScan = typeof opts.fullScan === 'boolean' ? opts.fullScan : fullScan.value
    const depth = computeScanDepth(repoPath.value, useFullScan)
    scanDepth.value = depth

    progress.value = {
      percent: 0,
      message: useFullScan ? `全量扫描（深度 ${depth}）...` : `扫描中（深度 ${depth}）...`,
      scanned: 0,
      total: 0
    }

    try {
      let scanned = 0
      let lastUpdateTime = 0
      const startTime = Date.now()
      const tree = await buildFileTreeAsync(repoPath.value, '', 0, depth, {
        concurrency: 12,
        onEnter: (p) => {
          if (_scanAbort) throw new Error('scan aborted')
          scanned += 1
          const now = Date.now()
          if (now - lastUpdateTime >= 100 || scanned % 25 === 0) {
            lastUpdateTime = now
            // 进度估算：基于经验，正常项目深度扫描 = 几十到几百目录；
            // 用 log scale + sigmoid 类映射让前 50 个增长快、后续渐缓，到 95% 封顶
            const est = Math.min(95, Math.floor(95 * (1 - Math.exp(-scanned / 60))))
            const elapsed = ((now - startTime) / 1000).toFixed(1)
            progress.value = {
              percent: est,
              message: `扫描中 (${scanned} 个目录 · ${elapsed}s) ${p.slice(-32)}`,
              scanned,
              total: 0
            }
          }
        }
      })

      if (_scanAbort) return

      fileTreeRaw.value = tree
      lensData.value = tree // C3 后 SlSunburst 直接读它渲染
      fileTypeStats.value = analyzeFileTypes(tree)

      progress.value = {
        percent: 100,
        message: '扫描完成',
        scanned,
        total: scanned
      }
      // 短暂保留完成态，再清空
      setTimeout(() => {
        if (!isScanning.value) progress.value = null
      }, 800)

      // C7：扫描完成 toast
      showToast(
        `扫描完成 · ${scanned} 个目录 · ${fileTypeStats.value.length} 种文件类型`,
        'success',
        2500
      )
    } catch (err) {
      if (err.message === 'scan aborted') {
        console.info('[triggerScan] 用户取消扫描')
      } else {
        console.error('[triggerScan] 扫描失败:', err)
      }
      progress.value = null
    } finally {
      isScanning.value = false
    }
  }

  function cancelScan() {
    if (!isScanning.value) return
    _scanAbort = true
    // 立即可视反馈：保留已扫描数 + 明显的 cancelling 文案
    progress.value = {
      percent: progress.value?.percent || 0,
      message: '正在取消扫描…',
      scanned: progress.value?.scanned || 0,
      total: 0,
      cancelling: true
    }
  }

  // C4: SlSunburst 注册的 focus 控制器（让 drillUp 反向触发 D3 zoom）
  let _focusController = null

  function registerFocusController(ctrl) {
    _focusController = ctrl
  }

  function unregisterFocusController() {
    _focusController = null
  }

  /**
   * 钻取进节点。SlSunburst.onClick 调用。
   * v2.4: 接受 ancestorChain (祖先链，root → 目标节点，不含 root)，
   * 重写整个 breadcrumb 而非 push 一项 — 修深度点击时 breadcrumb 缺失
   * 中间层的 bug。如果只传单个 node，退化为旧 push 行为。
   *
   * @param {Object} node 目标节点的扁平表示
   * @param {Object[]} [ancestorChain] 从根（不含）到目标节点的完整链
   */
  function drillInto(node, ancestorChain) {
    if (!node) return
    if (Array.isArray(ancestorChain) && ancestorChain.length > 0) {
      breadcrumb.value = ancestorChain.map((n, i) => ({
        name: n.name || '?',
        path: n.path || '',
        depth: i + 1
      }))
    } else {
      breadcrumb.value = [
        ...breadcrumb.value,
        {
          name: node.name || node.data?.name || '?',
          path: node.path || '',
          depth: breadcrumb.value.length + 1
        }
      ]
    }
    activeNode.value = node
  }

  /**
   * 钻取退栈到指定 depth（1-based；0 = 回根）。
   * C4 ship：调用 _focusController.focusToDepth 让 D3 同步缩放。
   */
  function drillUp(depth) {
    if (depth < 0) depth = 0
    breadcrumb.value = breadcrumb.value.slice(0, depth)
    activeNode.value = depth === 0 ? null : breadcrumb.value[depth - 1]
    _focusController?.focusToDepth?.(depth)
  }

  /**
   * 通过 fullPath 钻取（用于 SlDirectoryList 点击文件夹 / 协议跳转等场景）。
   * 内部找 lensData 上对应路径的祖先链，重写 breadcrumb，
   * 调用 _focusController.focusByPath 同步 D3。
   */
  function drillDownByPath(fullPath) {
    if (!fullPath || !lensData.value) return
    const chain = findAncestorChain(lensData.value, fullPath)
    if (!chain || chain.length === 0) return
    breadcrumb.value = chain.map((n, i) => ({
      name: n.name || '?',
      path: n.fullPath || '',
      depth: i + 1
    }))
    activeNode.value = chain[chain.length - 1]
    _focusController?.focusByPath?.(fullPath)
  }

  // helper: DFS find chain from root.children to target (含目标，不含 root)
  function findAncestorChain(root, fullPath) {
    if (!root || !root.children) return null
    for (const child of root.children) {
      if (child.fullPath === fullPath) return [child]
      const sub = findAncestorChain(child, fullPath)
      if (sub) return [child, ...sub]
    }
    return null
  }

  /**
   * 打开/关闭 action sheet。
   * kind: 'palette' | 'weight' | 'report' | 'architecture' | 'finder' | 'index'
   */
  function openSheet(kind, data = null) {
    activeSheet.value = kind
    sheetData.value = data
    activeNodeSheet.value = null // 与节点 sheet 互斥
  }

  function closeSheet() {
    activeSheet.value = null
    sheetData.value = null
  }

  function openNodeSheet(node) {
    activeNodeSheet.value = node
    activeSheet.value = null // 与 action sheet 互斥
  }

  function closeNodeSheet() {
    activeNodeSheet.value = null
  }

  function applyPalette(p) {
    palette.value = p
    savePrefs()
  }

  function setColorMode(mode) {
    colorMode.value = mode
    savePrefs()
  }

  function setAiReferenceMode(v) {
    aiReferenceMode.value = v
    savePrefs()
  }

  // —— 持久化 ——

  const STORAGE_KEY = 'spacelens_v2_prefs'

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const obj = JSON.parse(raw)
      if (obj.palette) palette.value = obj.palette
      if (obj.colorMode) colorMode.value = obj.colorMode
      if (typeof obj.aiReferenceMode === 'boolean') aiReferenceMode.value = obj.aiReferenceMode
    } catch (err) {
      console.warn('[useSpaceLens.loadPrefs] failed:', err?.message || err)
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          palette: palette.value,
          colorMode: colorMode.value,
          aiReferenceMode: aiReferenceMode.value
        })
      )
    } catch (err) {
      console.warn('[useSpaceLens.savePrefs] failed:', err?.message || err)
    }
  }

  // 模块初始化时立即读偏好
  loadPrefs()

  return reactive({
    // 数据
    repoPath,
    repos,
    lensData,
    fileTypeStats,
    isScanning,
    progress,
    fullScan,
    fileTreeRaw,
    scanDepth,
    // 钻取
    breadcrumb,
    activeNode,
    // sheet
    activeSheet,
    sheetData,
    activeNodeSheet,
    // 右键菜单
    contextMenu,
    openContextMenu,
    closeContextMenu,
    // 外部 hover 联动
    externalHoverPath,
    setExternalHover,
    // 索引状态
    indexStatusCache,
    loadIndexStatus,
    clearIndexStatusCache,
    // AnalysisReportModal
    analysisModal,
    openAnalysisModal,
    closeAnalysisModal,
    startAnalysisAtPath,
    // helper
    currentFocusPath,
    currentFocusNode,
    currentFocusChildren,
    findRepoMeta,
    // 视觉偏好
    palette,
    colorMode,
    aiReferenceMode,
    // toast
    toast,
    showToast,
    hideToast,
    // 派生
    canScan,
    hasData,
    // 动作
    loadRepos,
    triggerScan,
    cancelScan,
    drillInto,
    drillUp,
    drillDownByPath,
    registerFocusController,
    unregisterFocusController,
    openSheet,
    closeSheet,
    openNodeSheet,
    closeNodeSheet,
    applyPalette,
    setColorMode,
    setAiReferenceMode,
    loadPrefs,
    savePrefs
  })
}

export function useSpaceLens() {
  if (!_instance) _instance = createStore()
  return _instance
}

/**
 * 仅供单测用：重置单例。
 */
export function __resetSpaceLensForTest() {
  _instance = null
}
