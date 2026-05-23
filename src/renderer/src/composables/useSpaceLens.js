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
import { listRepos } from '../service/api'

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
      repos.value = list.map((r) => ({
        title: r.name || r.title || r.value,
        value: r.local_path || r.value || r.path || r.name
      }))
    } catch (err) {
      console.warn('[useSpaceLens.loadRepos] failed:', err?.message || err)
      repos.value = []
    }
  }

  /**
   * 触发深度扫描。C2 阶段才把 buildFileTreeAsync 真实接上；
   * C1 占位仅打 console.warn 不真执行。
   *
   * @param {Object} _opts C2 ship 时定义结构（depth / strict 等）
   */
  // eslint-disable-next-line no-unused-vars
  async function triggerScan(_opts) {
    if (!repoPath.value || isScanning.value) return
    console.warn('[useSpaceLens.triggerScan] TODO C2: integrate buildFileTreeAsync')
    isScanning.value = true
    progress.value = { percent: 0, message: '准备扫描...', scanned: 0, total: 0 }
    // C2 ship 时替换为真实实现
    isScanning.value = false
    progress.value = null
  }

  function cancelScan() {
    if (!isScanning.value) return
    console.warn('[useSpaceLens.cancelScan] TODO C2: signal abort')
    isScanning.value = false
    progress.value = null
  }

  /**
   * 钻取进节点。C3 接 D3 zoom，C4 接面包屑同步。
   */
  function drillInto(node) {
    if (!node) return
    breadcrumb.value = [
      ...breadcrumb.value,
      {
        name: node.name || node.data?.name || '?',
        path: node.path || '',
        depth: breadcrumb.value.length + 1
      }
    ]
    activeNode.value = node
    console.warn('[useSpaceLens.drillInto] TODO C4: trigger D3 zoom')
  }

  /**
   * 钻取退栈到指定 depth（1-based，0 = 回根）。
   */
  function drillUp(depth) {
    if (depth < 0) depth = 0
    breadcrumb.value = breadcrumb.value.slice(0, depth)
    activeNode.value = depth === 0 ? null : breadcrumb.value[depth - 1]
    console.warn('[useSpaceLens.drillUp] TODO C4: trigger D3 zoom-out')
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
    // 视觉偏好
    palette,
    colorMode,
    aiReferenceMode,
    // 派生
    canScan,
    hasData,
    // 动作
    loadRepos,
    triggerScan,
    cancelScan,
    drillInto,
    drillUp,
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
