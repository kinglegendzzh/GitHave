/**
 * useMemoryCard — MemoryCardV2 单例 composable（状态契约）
 *
 * spec-008 C1：契约在 C1 ship 之前冻结。所有 Mc* 子组件 **只从此 composable
 * 读写状态**，禁止互相 props 直传业务 state（父子状态散架是上次回退根因）。
 *
 * 模块级单例：所有 import 共享同一份 reactive state（含 5s 自动刷新轮询，
 * 单例保证只一份，避免重复挂载双倍请求）。
 *
 * C1 阶段：字段全部就位、方法签名定型，实现逐 cut 接上真实 IPC：
 *   C2 fetchRepositories / C3 autoRefresh / C4 login·logout（spec-005）/
 *   C5 buildIndex / C6 importIndex·uploadIndex / C7 export·delete·reset
 */
import { ref, reactive, computed } from 'vue'

// 重依赖（service/api 链式引入 axios + 无扩展名 import；storage 为 .ts）走动态
// import，保持本 composable 对 node:test 纯可加载（单测只验状态机/纯逻辑）。
let _api = null
async function api() {
  if (!_api) _api = await import('../service/api.js')
  return _api
}
let _storage = null
async function storage() {
  if (!_storage) _storage = await import('../storage/progress-storage')
  return _storage
}

let _instance = null

function createStore() {
  // ── 数据 ────────────────────────────────────────────
  const repoPath = ref('')
  const repos = ref([]) // [{ id, name, localPath, hasMemoryFlash, ... }]
  const loading = ref(false)
  const refreshing = ref(false)
  const searchQuery = ref('')

  const filteredRepos = computed(() => {
    const q = searchQuery.value.trim().toLowerCase()
    if (!q) return repos.value
    return repos.value.filter(
      (r) =>
        (r.name && r.name.toLowerCase().includes(q)) ||
        (r.localPath && r.localPath.toLowerCase().includes(q))
    )
  })

  // ── 索引状态缓存（v1 hoverApiCache + 状态 map 合并）──
  // path → { hasIndex, functions[], progress, totalFiles, totalFunctions, loading }
  const indexStatusCache = ref(new Map())

  // ── 登录态（spec-005 耦合，逐字搬运）──────────────────
  const isLoggedIn = ref(false)
  const loginExpired = ref(false)
  const githaveUser = reactive({
    user_id: '',
    username: '',
    email: '',
    token: '',
    expires: 0,
    loginTime: 0,
    verified: false
  })
  const showToken = ref(false)

  // ── sheet 控制 ───────────────────────────────────────
  const activeSheet = ref(null) // 'build' | 'import' | 'upload' | null
  const sheetData = ref(null)

  function openSheet(kind, data = null) {
    activeSheet.value = kind
    sheetData.value = data
  }
  function closeSheet() {
    activeSheet.value = null
    sheetData.value = null
  }

  // ── 上传向导 ─────────────────────────────────────────
  const uploadStep = ref(1) // 1 选仓库 / 2 导出 / 3 确认上传
  const selectedUploadRepo = ref(null)
  const uploadingIndex = ref(false)

  function resetUploadWizard() {
    uploadStep.value = 1
    selectedUploadRepo.value = null
    uploadingIndex.value = false
  }
  function nextUploadStep() {
    if (uploadStep.value < 3) uploadStep.value += 1
  }
  function prevUploadStep() {
    if (uploadStep.value > 1) uploadStep.value -= 1
  }

  // ── Toast（FIFO，最多 5 条）─────────────────────────
  const toasts = ref([])
  let _toastSeq = 0
  function showToast(message, tone = 'info', ttl = 2500) {
    const id = ++_toastSeq
    toasts.value = [...toasts.value, { id, message, tone, ttl }].slice(-5)
    return id
  }
  function dismissToast(id) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  // ── 自动刷新轮询（5s，单例保证只一份）────────────────
  // 精简自 v1 startAutoRefresh：仅当有在途仓库（indexing / moduleAnalyzing）时
  // 静默重拉，避免空转与全量 flicker。
  let _refreshTimer = null
  function hasInFlightRepo() {
    return repos.value.some((r) => r.indexing || r.moduleAnalyzing)
  }
  function startAutoRefresh(intervalMs = 5000) {
    if (_refreshTimer) return // 单例：已在运行
    _refreshTimer = setInterval(() => {
      if (hasInFlightRepo()) {
        // 静默刷新（不弹"已刷新" toast）
        fetchRepositories(false).catch(() => {})
      }
    }, intervalMs)
  }
  function stopAutoRefresh() {
    if (_refreshTimer) {
      clearInterval(_refreshTimer)
      _refreshTimer = null
    }
  }

  // ── C2: 拉取仓库列表 + 索引/模块分析状态 ─────────────
  // 移植自 v1 fetchRepositories，行为等价；vuex snackbar → 本地 showToast
  async function fetchRepositories(isRefresh = false) {
    try {
      if (isRefresh) refreshing.value = true
      else loading.value = true

      const { listRepos, getModuleGraphTaskStatus } = await api()
      const { loadRepoProgress, saveRepoProgress } = await storage()

      const response = await listRepos()
      const list =
        response.status === 200 && Array.isArray(response.data)
          ? response.data.sort((a, b) => b.id - a.id)
          : response.data

      repos.value = await Promise.all(
        (list || []).map(async (repo) => {
          let exists = false
          let indexing = false
          let hasFullIndex = false
          let moduleAnalyzing = false
          try {
            const st = await window.electron.checkMemoryFlashStatus(repo.local_path)
            exists = st.exists
            indexing = st.indexing
            hasFullIndex = st.hasFullIndex
            moduleAnalyzing = st.moduleAnalyzing
          } catch (e) {
            console.warn('[useMemoryCard] checkMemoryFlashStatus failed:', e?.message || e)
          }

          if (moduleAnalyzing) {
            try {
              const resp = await getModuleGraphTaskStatus('', repo.local_path)
              if (resp.data && resp.data.code === 0 && resp.data.data) {
                const taskData = resp.data.data
                taskData.percent =
                  taskData.total > 0 ? Math.round((taskData.completed / taskData.total) * 100) : 0
                if (taskData.status === 'running') {
                  repo.moduleAnalyzing = true
                } else {
                  repo.moduleAnalyzing = false
                  if (
                    taskData.status === 'completed' ||
                    taskData.status === 'finished' ||
                    taskData.status === 'success'
                  ) {
                    showToast(`${repo.name} 的模块分析已完成！`, 'success', 2500)
                  } else if (taskData.status === 'failed' || taskData.status === 'error') {
                    showToast(`${repo.name} 的模块分析失败`, 'error', 3000)
                  }
                }
                repo.taskData = taskData
                const old = loadRepoProgress(repo.id)
                saveRepoProgress(repo.id, {
                  functionsTotal: old?.functionsTotal || 0,
                  scannedCount: old?.scannedCount || 0,
                  indexProgress: old?.indexProgress || 0,
                  totalFileCount: taskData.total
                })
              } else {
                repo.taskData = null
                repo.moduleAnalyzing = false
              }
            } catch (e) {
              console.warn('[useMemoryCard] getModuleGraphTaskStatus failed:', e?.message || e)
              repo.moduleAnalyzing = false
            }
          }

          const saved = loadRepoProgress(repo.id)
          const fb = { functionsTotal: 0, scannedCount: 0, indexProgress: 0, totalFileCount: 0 }
          const { functionsTotal, scannedCount, indexProgress, totalFileCount } = saved || fb

          return {
            ...repo,
            omitDesc: repo.desc,
            hasMemoryFlash: exists,
            indexing,
            functionsTotal,
            scannedCount,
            indexProgress,
            loading: indexing,
            hasFullIndex,
            estimating: false,
            totalFileCount
          }
        })
      )

      if (isRefresh) showToast('仓库列表已刷新', 'success', 2000)
    } catch (error) {
      console.error('[useMemoryCard] fetchRepositories failed:', error)
      showToast('刷新仓库列表失败', 'error', 3000)
    } finally {
      if (isRefresh) refreshing.value = false
      else loading.value = false
    }
  }
  async function buildIndex() {
    /* C5 */
  }
  async function importIndex() {
    /* C6 */
  }
  async function uploadIndex() {
    /* C6 */
  }
  async function exportIndex() {
    /* C7 */
  }
  async function deleteIndex() {
    /* C7 */
  }
  async function resetIndex() {
    /* C7 */
  }

  // 登录态（C4，调 spec-005 githaveTokenSync）：
  async function login() {
    /* C4 */
  }
  async function logout() {
    /* C4 — 调 clearTokenInMain */
  }
  async function handleProtocolCallback() {
    /* C4 — 调 syncTokenToMain */
  }

  return {
    // 数据
    repoPath,
    repos,
    loading,
    refreshing,
    searchQuery,
    filteredRepos,
    indexStatusCache,
    // 登录态
    isLoggedIn,
    loginExpired,
    githaveUser,
    showToken,
    // sheet
    activeSheet,
    sheetData,
    openSheet,
    closeSheet,
    // 上传向导
    uploadStep,
    selectedUploadRepo,
    uploadingIndex,
    resetUploadWizard,
    nextUploadStep,
    prevUploadStep,
    // toast
    toasts,
    showToast,
    dismissToast,
    // 轮询
    startAutoRefresh,
    stopAutoRefresh,
    // 动作
    fetchRepositories,
    buildIndex,
    importIndex,
    uploadIndex,
    exportIndex,
    deleteIndex,
    resetIndex,
    login,
    logout,
    handleProtocolCallback
  }
}

export function useMemoryCard() {
  if (!_instance) _instance = createStore()
  return _instance
}

/** 仅供单测：重置单例。 */
export function __resetMemoryCardForTest() {
  _instance = null
}
