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
  let _refreshTimer = null
  function startAutoRefresh() {
    /* C3 接实现 */
  }
  function stopAutoRefresh() {
    if (_refreshTimer) {
      clearInterval(_refreshTimer)
      _refreshTimer = null
    }
  }

  // ── 方法签名定型（实现逐 cut 接上）─────────────────────
  async function fetchRepositories() {
    /* C2 */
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
