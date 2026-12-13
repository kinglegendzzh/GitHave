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
import { ref, reactive, computed, watch } from 'vue'
import { translate as tt } from '../i18n/runtime.js'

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
  const functionTask = ref(null)

  const activeIndexTask = computed(() => {
    if (functionTask.value) return functionTask.value
    const repo = repos.value.find((item) => item.indexing)
    return repo ? { repoId: repo.id, repoName: repo.name, kind: 'building' } : null
  })

  function showActiveIndexTask() {
    const task = activeIndexTask.value
    if (!task) return false
    showToast(tt('subviews.useMemoryCard.indexTaskBusy', { name: task.repoName }), 'info', 3000)
    return true
  }

  // 与 v1 一致：按 name + desc 过滤
  const filteredRepos = computed(() => {
    const q = searchQuery.value.trim().toLowerCase()
    if (!q) return repos.value
    return repos.value.filter((r) => {
      const nameMatch = (r.name || '').toLowerCase().includes(q)
      const descMatch = (r.desc || '').toLowerCase().includes(q)
      return nameMatch || descMatch
    })
  })

  // ── 翻页（v1 itemsPerPage/currentPage + localStorage 持久化）─────
  const ITEMS_KEY = 'memorycard_items_per_page'
  const PAGE_KEY = 'memorycard_current_page'
  const _ls = typeof localStorage !== 'undefined' ? localStorage : null
  const itemsPerPage = ref(Number(_ls?.getItem(ITEMS_KEY)) || 5)
  const currentPage = ref(Number(_ls?.getItem(PAGE_KEY)) || 1)
  watch(itemsPerPage, (v) => _ls?.setItem(ITEMS_KEY, String(v)))
  watch(currentPage, (v) => _ls?.setItem(PAGE_KEY, String(v)))

  const totalPages = computed(() =>
    Math.max(1, Math.ceil(filteredRepos.value.length / itemsPerPage.value))
  )
  // 仅渲染当前页（v1 v-data-table 行为）
  const pagedRepos = computed(() => {
    const start = (currentPage.value - 1) * itemsPerPage.value
    return filteredRepos.value.slice(start, start + itemsPerPage.value)
  })
  function setPage(p) {
    currentPage.value = Math.min(Math.max(1, p), totalPages.value)
  }
  function setItemsPerPage(n) {
    itemsPerPage.value = n
    currentPage.value = 1
  }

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
  const isProcessingLogin = ref(false)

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

  // ── 导入索引（C6）─────────────────────────────────────
  const githubRepos = ref([]) // 可导入的仓库列表
  const publicIndexStatus = ref({}) // { [repoId]: true|false|null }
  const selectedImportRepo = ref(null)

  // ── 上传向导 ─────────────────────────────────────────
  const uploadStep = ref(1) // 1 选仓库 / 2 导出 / 3 确认上传
  const selectedUploadRepo = ref(null)
  const uploadingIndex = ref(false)
  const exportedIndexPath = ref('')
  const customUpdateDescription = ref('')

  function resetUploadWizard() {
    uploadStep.value = 1
    selectedUploadRepo.value = null
    uploadingIndex.value = false
    exportedIndexPath.value = ''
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
        // 静默刷新：不切 loading/refreshing、不弹 toast，避免每 5s 闪烁
        fetchRepositories(false, true).catch(() => {})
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
  // silent=true：自动刷新轮询用，不切 loading/refreshing（避免每 5s "加载中" 闪烁）
  async function fetchRepositories(isRefresh = false, silent = false) {
    try {
      if (silent) {
        /* 静默：不切 loading 态 */
      } else if (isRefresh) refreshing.value = true
      else loading.value = true

      const { listRepos, getModuleGraphTaskStatus } = await api()
      const { loadRepoProgress, saveRepoProgress, reloadRepoProgressCache } = await storage()

      // 全局刷新只从本地 IndexedDB 恢复函数进度；实时函数扫描只允许由单仓库按钮触发。
      await reloadRepoProgressCache()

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
                    showToast(tt('subviews.useMemoryCard.moduleAnalysisDone', { name: repo.name }), 'success', 2500)
                  } else if (taskData.status === 'failed' || taskData.status === 'error') {
                    showToast(tt('subviews.useMemoryCard.moduleAnalysisFail', { name: repo.name }), 'error', 3000)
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

      if (isRefresh && !silent) {
        showToast(tt('subviews.useMemoryCard.repoListRefreshed'), 'success', 2000)
      }
    } catch (error) {
      console.error('[useMemoryCard] fetchRepositories failed:', error)
      if (!silent) showToast(tt('subviews.useMemoryCard.repoListRefreshFail'), 'error', 3000)
    } finally {
      if (!silent) {
        if (isRefresh) refreshing.value = false
        else loading.value = false
      }
    }
  }
  // ── C5: 构建函数索引（确认 sheet → 执行）─────────────
  // 扫描函数完整度（v1 viewProgress 端口）
  async function scanProgress(repo, kind = 'estimating') {
    if (showActiveIndexTask()) return null
    const { listFunctions } = await api()
    const { saveRepoProgress } = await storage()
    const taskId = `${repo.id}:${Date.now()}`
    functionTask.value = { taskId, repoId: repo.id, repoName: repo.name, kind }
    repo.estimating = true
    repo.loading = true
    try {
      const fn = await listFunctions(repo.local_path)
      const fnRes = fn.data
      let list = []
      if (Array.isArray(fnRes.data)) list = fnRes.data
      else if (fnRes.data && Array.isArray(fnRes.data.functions)) list = fnRes.data.functions
      const total = list.length
      const scanned = list.filter((f) => f.scan).length
      const progress = total > 0 ? Math.floor((scanned / total) * 100) : 0
      saveRepoProgress(repo.id, {
        functionsTotal: total,
        scannedCount: scanned,
        indexProgress: progress,
        totalFileCount: repo.totalFileCount || 0
      })
      // v1 viewProgress 同款：回写 repo 对象 + repos.value 中的对应项，让表格实时更新
      repo.functionsTotal = total
      repo.scannedCount = scanned
      repo.indexProgress = progress
      const idx = repos.value.findIndex((r) => r.id === repo.id)
      if (idx !== -1) {
        Object.assign(repos.value[idx], {
          functionsTotal: total,
          scannedCount: scanned,
          indexProgress: progress
        })
      }
      return { total, scanned, progress }
    } finally {
      repo.loading = false
      repo.estimating = false
      if (functionTask.value?.taskId === taskId) functionTask.value = null
    }
  }

  // 单独"扫描预估"按钮（v1 clickProgress）：不进入构建，仅刷新进度
  async function clickProgress(repo) {
    if (!repo || repo.loading || repo.estimating || showActiveIndexTask()) return
    showToast(tt('subviews.useMemoryCard.scanningFnCount'), 'info', 3000)
    try {
      const result = await scanProgress(repo)
      if (result) {
        showToast(
          tt('subviews.useMemoryCard.scanProgressUpdated', {
            name: repo.name,
            scanned: result.scanned,
            total: result.total
          }),
          'success',
          2500
        )
      }
    } catch (error) {
      console.error('[useMemoryCard] clickProgress failed:', error)
      showToast(tt('subviews.useMemoryCard.scanProgressFail'), 'error', 3000)
    }
  }

  // 准备构建：算规模/估时/确认文案，打开 build sheet（v1 buildMemoryFlash 端口）
  async function prepareBuild(repo) {
    if (!repo || showActiveIndexTask()) return
    const {
      classifyRepoSize,
      buildConfirmMessage,
      buildButtonLabel
    } = await import('../utils/buildEstimate.js')
    const { loadRepoProgress } = await storage()
    try {
      let exists = false
      try {
        const st = await window.electron.checkMemoryFlashStatus(repo.local_path)
        exists = st.exists
      } catch {
        /* ignore */
      }

      let saved = loadRepoProgress(repo.id)
      const savedTotal = saved?.functionsTotal ?? saved?.total ?? 0
      if (saved == null || (!exists && savedTotal <= 0)) {
        showToast(tt('subviews.useMemoryCard.scanBeforeBuild'), 'info', 3000)
        saved = await scanProgress(repo, 'preparing')
        if (!saved) return
      }
      const total = saved?.functionsTotal ?? saved?.total ?? 0
      const scanned = saved?.scannedCount ?? saved?.scanned ?? 0
      const progress = saved?.indexProgress ?? saved?.progress ?? 0

      const { type: repoSizeType, canBuildFull } = classifyRepoSize(total)
      const message = buildConfirmMessage({
        exists,
        total,
        scanned,
        progress,
        repoSizeType,
        canBuildFull
      })
      const buttonLabel = buildButtonLabel({ exists, progress })

      openSheet('build', {
        repo,
        exists,
        total,
        scanned,
        progress,
        repoSizeType,
        canBuildFull,
        message,
        buttonLabel
      })
    } catch (error) {
      console.error('[useMemoryCard] prepareBuild failed:', error)
      showToast(tt('subviews.useMemoryCard.prepareBuildFail'), 'error', 2500)
    }
  }

  // 执行构建（v1 confirmBuildIndex 端口）
  async function buildIndex() {
    const data = sheetData.value
    const repo = data?.repo
    if (!repo) return
    const { buildIndex: buildIndexApi, updateExcludeApi } = await api()
    const syncBuildState = () => {
      const idx = repos.value.findIndex((item) => item.id === repo.id)
      if (idx !== -1) {
        Object.assign(repos.value[idx], {
          hasMemoryFlash: repo.hasMemoryFlash,
          loading: repo.loading,
          indexing: repo.indexing,
          moduleAnalyzing: repo.moduleAnalyzing
        })
      }
    }
    try {
      closeSheet()
      if (!Array.isArray(repo.excludeRule)) repo.excludeRule = []
      await updateExcludeApi(repo.local_path, repo.excludeRule)
      showToast(tt('subviews.useMemoryCard.buildingIndex', { name: repo.name }), 'info', 2500)

      repo.loading = true
      repo.indexing = true
      repo.hasFullIndex = false

      const response = await buildIndexApi(repo.local_path, '')
      if (response.status === 200 && response.data.code === 0) {
        showToast(
          `${repo.name} 的函数索引已构建完成，正在分析模块，前往「脉络感知」查看进度…`,
          'success',
          3500
        )
        repo.hasMemoryFlash = true
        repo.loading = false
        repo.indexing = false
        repo.moduleAnalyzing = true
      } else {
        repo.loading = false
        repo.indexing = false
        showToast(tt('subviews.useMemoryCard.buildFailWithMsg', { name: repo.name, message: response.data.message }), 'error', 4000)
      }
      syncBuildState()
    } catch (error) {
      repo.loading = false
      repo.indexing = false
      syncBuildState()
      console.error('[useMemoryCard] buildIndex failed:', error)
      showToast(tt('subviews.useMemoryCard.buildFail'), 'error', 3000)
    }
  }
  // ── C6: 导入索引（v1 importIndexFromGithave / confirmImportIndex 端口）──
  function normalizeApiUrl(url) {
    if (!url) return url
    const normalized = url.replace(/^http:\/\/(api\.githave\.com)/i, 'https://$1')
    if (import.meta.env?.DEV) {
      return normalized.replace(/^https?:\/\/api\.githave\.com/i, '/githave-api')
    }
    return normalized
  }

  async function checkPublicIndexStatus(repo) {
    try {
      const { getFmConfig } = await api()
      const resp = await getFmConfig()
      const apiUrlSimple = normalizeApiUrl(
        resp.data?.api_url_simple || 'http://localhost:5202'
      )
      const q = repo.repo_url || repo.name
      const url = `${apiUrlSimple}/api/v1/search?q=${encodeURIComponent(q)}&page=1&limit=1000`
      const r = await fetch(url)
      const data = await r.json()
      const norm = (u) => u.replace(/\.git$/, '').replace(/\/$/, '')
      const has =
        Array.isArray(data?.data?.list) &&
        data.data.list.some((item) => {
          if (repo.repo_url) {
            if (!item.url) return false
            const a = norm(repo.repo_url.toLowerCase().trim())
            const b = norm(item.url.toLowerCase().trim())
            return a.includes(b) || b.includes(a) || a === b
          }
          return item.name && repo.name && item.name.toLowerCase() === repo.name.toLowerCase()
        })
      publicIndexStatus.value = { ...publicIndexStatus.value, [repo.id]: has }
    } catch (e) {
      console.warn('[useMemoryCard] checkPublicIndexStatus failed:', e?.message || e)
      publicIndexStatus.value = { ...publicIndexStatus.value, [repo.id]: false }
    }
  }

  function openImportSheet() {
    if (!isLoggedIn.value) {
      showToast(tt('subviews.useMemoryCard.needLogin'), 'warning', 2500)
      return
    }
    if (!repos.value.length) {
      showToast(tt('subviews.useMemoryCard.noRepoToImport'), 'warning', 2500)
      return
    }
    githubRepos.value = repos.value
    selectedImportRepo.value = null
    publicIndexStatus.value = {}
    openSheet('import')
    repos.value.forEach((repo) => {
      publicIndexStatus.value = { ...publicIndexStatus.value, [repo.id]: null }
      checkPublicIndexStatus(repo)
    })
  }

  // 确认导入：解析 GitHub URL → 打开浏览器导入页（v1 confirmImportIndex）
  async function importIndex() {
    const repo = selectedImportRepo.value
    if (!repo) {
      showToast(tt('subviews.useMemoryCard.pickRepoToImport'), 'warning', 2500)
      return
    }
    try {
      let username, repoName
      if (repo.repo_url) {
        const m = repo.repo_url.match(/github\.com[/:]([^/]+)\/([^/.]+)/)
        if (!m) {
          showToast(tt('subviews.useMemoryCard.badGithubUrl'), 'error', 3000)
          return
        }
        username = m[1]
        repoName = m[2]
      } else {
        const loginData = JSON.parse(localStorage.getItem('githave_login_data') || '{}')
        username = loginData.username
        if (!username) {
          showToast(tt('subviews.useMemoryCard.missingUsername'), 'error', 3000)
          return
        }
        repoName = repo.name
      }
      const { getFmConfig } = await api()
      const resp = await getFmConfig()
      const authBaseUrl = resp.data?.auth_base_url || 'http://localhost:3000'
      const importUrl = `${authBaseUrl}/${username}/${repoName}`
      if (window.electron?.shell?.openExternal) await window.electron.shell.openExternal(importUrl)
      else window.open(importUrl, '_blank')
      showToast(tt('subviews.useMemoryCard.openingImportPage', { user: username, repo: repoName }), 'info', 2500)
      closeSheet()
      selectedImportRepo.value = null
    } catch (error) {
      console.error('[useMemoryCard] importIndex failed:', error)
      showToast(tt('subviews.useMemoryCard.openImportPageFail'), 'error', 3000)
    }
  }

  // ── C6: 上传索引 3 步向导（v1 端口）──────────────────
  function openUploadSheet() {
    if (!isLoggedIn.value) {
      showToast(tt('subviews.useMemoryCard.needLogin'), 'warning', 2500)
      return
    }
    resetUploadWizard()
    openSheet('upload')
  }
  function selectUploadRepo(repo) {
    selectedUploadRepo.value = repo
  }

  async function exportIndexForUpload() {
    const repo = selectedUploadRepo.value
    if (!repo) return
    try {
      const p = window.electron.path
      const gitgoPath = p.join(repo.local_path, '.gitgo')
      const tarGzFile = p.join(repo.local_path, `${repo.name}.gitgo.tar.gz`)
      showToast(tt('subviews.useMemoryCard.exportingIndex'), 'info', 2000)
      try {
        if (window.electron.fs && !window.electron.fs.existsSync(gitgoPath)) {
          showToast(tt('subviews.useMemoryCard.indexDirNotFound'), 'error', 3000)
          uploadStep.value = 1
          return
        }
      } catch {
        /* fs 不可用则直接打包 */
      }
      const result = await window.electron.tarGzFiles(gitgoPath, tarGzFile)
      if (result && result.success) {
        exportedIndexPath.value = tarGzFile
        uploadStep.value = 3
        showToast(tt('subviews.useMemoryCard.exportOkUploadNext'), 'success', 2500)
      } else {
        showToast(tt('subviews.useMemoryCard.exportFail', { message: result?.message || tt('subviews.useMemoryCard.unknownError') }), 'error', 3000)
        uploadStep.value = 1
      }
    } catch (error) {
      console.error('[useMemoryCard] exportIndexForUpload failed:', error)
      showToast(tt('subviews.useMemoryCard.exportIndexError', { message: error?.message || tt('subviews.useMemoryCard.unknownError') }), 'error', 3000)
      uploadStep.value = 1
    }
  }

  async function uploadIndexToServer() {
    const repo = selectedUploadRepo.value
    if (!repo || !exportedIndexPath.value) return
    uploadingIndex.value = true
    try {
      const { getFmConfig } = await api()
      const resp = await getFmConfig()
      const apiUrlSimple = normalizeApiUrl(resp.data?.api_url_simple || 'http://localhost:5202')
      const authBaseUrl = resp.data?.auth_base_url || 'http://localhost:3000'
      const fileBuffer = await window.electron.readFile(exportedIndexPath.value, { encoding: null })
      const file = new File([fileBuffer], `${repo.name}.gitgo.tar.gz`, { type: 'application/gzip' })
      const description =
        customUpdateDescription.value && customUpdateDescription.value.trim() !== ''
          ? customUpdateDescription.value.trim()
          : repo.desc || ''
      const loginData = JSON.parse(localStorage.getItem('githave_login_data') || '{}')
      const token = loginData.token
      const headers = token ? { Authorization: `Bearer ${token}` } : {}

      const buildForm = () => {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('url', repo.repo_url || '')
        fd.append('name', repo.name)
        fd.append('description', description)
        return fd
      }
      const openDash = () =>
        setTimeout(() => {
          const u = `${authBaseUrl}/repository-manager`
          if (window.electron?.shell?.openExternal) window.electron.shell.openExternal(u)
          else window.open(u, '_blank')
        }, 1500)

      const response = await fetch(`${apiUrlSimple}/api/v1/repositories/upload`, {
        method: 'POST',
        headers,
        body: buildForm()
      })
      if (response.ok) {
        showToast(tt('subviews.useMemoryCard.uploadOkJumping'), 'success', 3000)
        closeSheet()
        openDash()
      } else {
        const errorData = await response.json().catch(() => ({}))
        if (errorData.code === 'EXIST') {
          const updateResponse = await fetch(`${apiUrlSimple}/api/v1/repositories/index/update`, {
            method: 'POST',
            headers,
            body: buildForm()
          })
          if (updateResponse.ok) {
            showToast(tt('subviews.useMemoryCard.uploadOkRepoExistedJumping'), 'success', 3000)
            closeSheet()
            openDash()
          } else {
            const ue = await updateResponse.json().catch(() => ({}))
            showToast(ue.error || tt('subviews.useMemoryCard.uploadUpdateFail'), 'error', 4000)
          }
        } else {
          showToast(errorData.error || tt('subviews.useMemoryCard.uploadFail'), 'error', 4000)
        }
      }
    } catch (error) {
      console.error('[useMemoryCard] uploadIndexToServer failed:', error)
      showToast(tt('subviews.useMemoryCard.uploadFail'), 'error', 3000)
    } finally {
      uploadingIndex.value = false
    }
  }

  // 上传向导推进（v1 nextUploadStep 端口）
  async function proceedUpload() {
    if (uploadStep.value === 1) {
      if (!selectedUploadRepo.value) {
        showToast(tt('subviews.useMemoryCard.pickRepoToUpload'), 'warning', 2500)
        return
      }
      if (!selectedUploadRepo.value.hasFullIndex) {
        const ok = window.confirm(
          `仓库"${selectedUploadRepo.value.name}"尚未完成全量构建，可能影响索引质量。\n\n是否继续上传？`
        )
        if (!ok) return
      }
      uploadStep.value = 2
      await exportIndexForUpload()
    } else if (uploadStep.value === 2) {
      await exportIndexForUpload()
    } else if (uploadStep.value === 3) {
      await uploadIndexToServer()
    }
  }

  // 契约兼容：保留 uploadIndex 名（指向 proceedUpload）
  const uploadIndex = proceedUpload
  // ── C7: 行操作（导出/删除/重置/排除规则）─────────────
  async function exportIndex(repo) {
    if (!repo) return
    const ok = window.confirm(tt('subviews.useMemoryCard.confirmExport', { name: repo.name }))
    if (!ok) return
    try {
      const p = window.electron.path
      repo.loading = true
      const tarGzFile = p.join(repo.local_path, `${repo.name}.gitgo.tar.gz`)
      const { success, message } = await window.electron.tarGzFiles(
        p.join(repo.local_path, '.gitgo'),
        tarGzFile
      )
      if (success) {
        showToast(tt('subviews.useMemoryCard.exportFnIndexOk', { file: tarGzFile }), 'success', 3000)
        window.electron.shell.openPath(p.dirname(tarGzFile))
      } else {
        showToast(tt('subviews.useMemoryCard.exportFnIndexFail', { message }), 'error', 3500)
      }
    } catch (error) {
      console.error('[useMemoryCard] exportIndex failed:', error)
      showToast(tt('subviews.useMemoryCard.exportFnIndexFailGeneric'), 'error', 3000)
    } finally {
      repo.loading = false
    }
  }

  async function deleteIndex(repo) {
    if (!repo) return
    const ok = window.confirm(tt('subviews.useMemoryCard.confirmClear', { name: repo.name }))
    if (!ok) return
    try {
      const { deleteIndexApi } = await api()
      const { removeRepoProgress } = await storage()
      await deleteIndexApi(repo.local_path)
      removeRepoProgress(repo.id)
      showToast(tt('subviews.useMemoryCard.clearedRepo', { name: repo.name }), 'success', 2500)
      await fetchRepositories()
    } catch (error) {
      console.error('[useMemoryCard] deleteIndex failed:', error)
      showToast(tt('subviews.useMemoryCard.clearIndexFail'), 'error', 3000)
    }
  }

  async function resetIndex(repo) {
    if (!repo) return
    const msg = repo.indexing ? '确定要停止构建吗？' : '确定要重置索引吗？（不会删除构建的函数）'
    if (!window.confirm(msg)) return
    try {
      const { resetIndexApi } = await api()
      await resetIndexApi(repo.local_path)
      showToast(repo.indexing ? tt('subviews.useMemoryCard.stoppedBuild') : tt('subviews.useMemoryCard.resetIndexOk'), 'success', 2500)
      await fetchRepositories()
    } catch (error) {
      console.error('[useMemoryCard] resetIndex failed:', error)
      showToast(tt('subviews.useMemoryCard.opFail'), 'error', 3000)
    }
  }

  // 排除规则（复用 ExcludeFileModal）
  const excludeShow = ref(false)
  const currentExcludeRepo = ref(null)
  async function openExclude(repo) {
    if (!repo) return
    try {
      if (!Array.isArray(repo.excludeRule)) repo.excludeRule = []
      const { getExcludeApi } = await api()
      const resp = await getExcludeApi(repo.local_path)
      const newExcludes = Array.isArray(resp.data?.data) ? resp.data.data : []
      repo.excludeRule = Array.from(new Set([...repo.excludeRule, ...newExcludes]))
      currentExcludeRepo.value = repo
      excludeShow.value = true
    } catch (error) {
      console.error('[useMemoryCard] openExclude failed:', error)
      showToast(tt('subviews.useMemoryCard.loadExcludeRulesFail'), 'error', 3000)
    }
  }

  // ── C4: 登录态（spec-005 token 同步逐字搬运）──────────
  function _clearUser() {
    Object.assign(githaveUser, {
      user_id: '',
      username: '',
      email: '',
      token: '',
      expires: 0,
      loginTime: 0,
      verified: false
    })
  }

  function checkGithaveLoginStatus() {
    try {
      const loginData = localStorage.getItem('githave_login_data')
      if (loginData) {
        const userData = JSON.parse(loginData)
        if (userData.token && userData.expires > Date.now()) {
          isLoggedIn.value = true
          loginExpired.value = false
          Object.assign(githaveUser, {
            user_id: userData.user_id || '',
            username: userData.username || '',
            email: userData.email || '',
            token: userData.token || '',
            expires: userData.expires || 0,
            loginTime: userData.loginTime || 0,
            verified: userData.verified || false
          })
          return true
        } else if (userData.expires <= Date.now()) {
          localStorage.removeItem('githave_login_data')
          loginExpired.value = true
          isLoggedIn.value = false
          Object.assign(githaveUser, {
            user_id: userData.user_id || '',
            username: userData.username || '',
            email: userData.email || '',
            token: userData.token || '',
            expires: userData.expires || 0,
            loginTime: userData.loginTime || 0,
            verified: userData.verified || false
          })
        }
      }
      if (!isLoggedIn.value && !loginExpired.value) _clearUser()
      return false
    } catch (error) {
      console.error('[useMemoryCard] 检查登录状态失败:', error)
      localStorage.removeItem('githave_login_data')
      isLoggedIn.value = false
      loginExpired.value = false
      _clearUser()
      return false
    }
  }

  async function login() {
    try {
      const { getFmConfig } = await api()
      const fmConfigResponse = await getFmConfig()
      const authBaseUrl = fmConfigResponse.data?.auth_base_url || 'http://localhost:3000'
      const authUrl = `${authBaseUrl}/app/auth?callback=githave-desktop`
      if (window.electron?.shell?.openExternal) {
        await window.electron.shell.openExternal(authUrl)
      } else {
        window.open(authUrl, '_blank')
      }
      showToast(tt('subviews.useMemoryCard.openingLoginPage'), 'info', 2500)
    } catch (error) {
      console.error('[useMemoryCard] 打开登录页失败:', error)
      showToast('打开登录页面失败，请重试', 'error', 3000)
    }
  }

  // spec-005 耦合：clearTokenInMain + 清 config api + 重启服务（逐字搬运 v1）
  async function logout() {
    const confirmed = window.confirm(
      '确认退出 GitHave 登录？\n操作将：\n1) 清除本地缓存中的 GitHave 登录凭证\n2) 更新本地配置，清除 GitHave API Key\n3) 重启服务以应用更改'
    )
    if (!confirmed) return
    try {
      showToast('正在退出登录并清理配置...', 'info', 2000)
      localStorage.removeItem('githave_login_data')

      // spec-005: 同步清 main 进程内存 + bin/config.yaml::api_token
      try {
        const { clearTokenInMain } = await import('../utils/githaveTokenSync.js')
        await clearTokenInMain()
      } catch (err) {
        console.warn('[useMemoryCard.logout] clearTokenInMain failed:', err)
      }

      isLoggedIn.value = false
      showToken.value = false
      _clearUser()

      const { getFmConfig, getConfig, updateConfig, updateFmConfig } = await api()
      const [fmConfigResp, configResp] = await Promise.all([getFmConfig(), getConfig()])
      const fmConfig = fmConfigResp.data
      const config = configResp.data
      if (fmConfig && fmConfig.default_cloud_model) fmConfig.default_cloud_model.api = ''
      if (fmConfig && fmConfig.embedding_cloud_model) fmConfig.embedding_cloud_model.api = ''
      if (Array.isArray(fmConfig?.model_configs)) {
        fmConfig.model_configs.forEach((mc) => {
          if (mc && mc.cloud_model) mc.cloud_model.api = ''
        })
      }
      if (config && config.custom) {
        ;['coder', 'chatter', 'officer'].forEach((role) => {
          if (config.custom[role]) config.custom[role].api = ''
        })
      }
      await Promise.all([updateConfig(config), updateFmConfig(fmConfig)])

      showToast('正在重启服务以应用更改...', 'info', 2000)
      if (window.electron) {
        try {
          await window.electron.stopApp()
        } catch (e) {
          console.warn('[useMemoryCard.logout] stopApp 失败:', e)
        }
        try {
          if (typeof window.electron.stopFmHttp === 'function') await window.electron.stopFmHttp()
          else if (typeof window.electron.invoke === 'function')
            await window.electron.invoke('stop-fm_http')
        } catch (e) {
          console.warn('[useMemoryCard.logout] stopFmHttp 失败:', e)
        }
        await new Promise((resolve) => setTimeout(resolve, 2000))
        try {
          const sysConfigResp = await window.electron.sysConfig()
          await window.electron.startApp(sysConfigResp.configPath)
        } catch (e) {
          console.error('[useMemoryCard.logout] startApp 失败:', e)
        }
        try {
          const fmConfigResp2 = await window.electron.fmConfig()
          if (typeof window.electron.startFmHttp === 'function')
            await window.electron.startFmHttp(fmConfigResp2.configPath)
          else if (typeof window.electron.invoke === 'function')
            await window.electron.invoke('start-fm_http', fmConfigResp2.configPath)
        } catch (e) {
          console.error('[useMemoryCard.logout] startFmHttp 失败:', e)
        }
      }

      window.dispatchEvent(
        new CustomEvent('addNewTab', { detail: { route: '/model', title: '模型配置' } })
      )
      showToast('已退出 GitHave 登录，并清除了相关 API 配置', 'success', 2500)
    } catch (error) {
      console.error('[useMemoryCard.logout] 失败:', error)
      showToast('退出登录失败，请重试', 'error', 3000)
    }
  }

  // spec-005 耦合：syncTokenToMain（逐字搬运 v1 handleProtocolCallback）
  async function handleProtocolCallback(event, { nextTick } = {}) {
    if (isProcessingLogin.value) return
    isProcessingLogin.value = true
    try {
      const data = event?.detail || event
      if (data && data.type === 'githave-auth' && data.success) {
        const userData = {
          user_id: data.user_id || '',
          username: data.username || '',
          email: data.email || '',
          token: data.token || '',
          expires: data.expires || 0,
          loginTime: Date.now(),
          verified: data.verified || false
        }
        localStorage.setItem('githave_login_data', JSON.stringify(userData))

        // spec-005: token → main 进程
        try {
          const { syncTokenToMain } = await import('../utils/githaveTokenSync.js')
          await syncTokenToMain(userData.token)
        } catch (err) {
          console.warn('[useMemoryCard login callback] syncTokenToMain failed:', err)
        }

        isLoggedIn.value = false
        loginExpired.value = false
        showToken.value = false
        if (nextTick) await nextTick()
        isLoggedIn.value = true
        _clearUser()
        if (nextTick) await nextTick()
        Object.assign(githaveUser, userData)

        checkGithaveLoginStatus()
        showToast('GitHave 登录成功，已为你打开「模型配置」页面，请点击订阅模型后生效', 'success', 3500)
        await fetchRepositories()

        window.dispatchEvent(
          new CustomEvent('addNewTab', { detail: { route: '/model', title: '模型配置' } })
        )
        try {
          localStorage.setItem('githave_subscribe_required', '1')
          window.dispatchEvent(
            new CustomEvent('githave-subscribe-required', {
              detail: { source: 'memory-card-v2', user_id: userData.user_id, username: userData.username }
            })
          )
        } catch {
          /* ignore */
        }
      } else if (data && data.type === 'githave-auth' && !data.success) {
        showToast(data.message || '登录失败，请重试', 'error', 3000)
      }
    } finally {
      setTimeout(() => {
        isProcessingLogin.value = false
      }, 2000)
    }
  }

  return {
    // 数据
    repoPath,
    repos,
    loading,
    refreshing,
    activeIndexTask,
    searchQuery,
    filteredRepos,
    indexStatusCache,
    // 翻页
    itemsPerPage,
    currentPage,
    totalPages,
    pagedRepos,
    setPage,
    setItemsPerPage,
    // 登录态
    isLoggedIn,
    loginExpired,
    githaveUser,
    showToken,
    isProcessingLogin,
    // sheet
    activeSheet,
    sheetData,
    openSheet,
    closeSheet,
    // 导入索引（C6）
    githubRepos,
    publicIndexStatus,
    selectedImportRepo,
    openImportSheet,
    checkPublicIndexStatus,
    // 上传向导
    uploadStep,
    selectedUploadRepo,
    uploadingIndex,
    exportedIndexPath,
    customUpdateDescription,
    resetUploadWizard,
    nextUploadStep,
    prevUploadStep,
    selectUploadRepo,
    proceedUpload,
    exportIndexForUpload,
    uploadIndexToServer,
    openUploadSheet,
    // toast
    toasts,
    showToast,
    dismissToast,
    // 轮询
    startAutoRefresh,
    stopAutoRefresh,
    // 动作
    fetchRepositories,
    prepareBuild,
    scanProgress,
    clickProgress,
    buildIndex,
    importIndex,
    uploadIndex,
    exportIndex,
    deleteIndex,
    resetIndex,
    excludeShow,
    currentExcludeRepo,
    openExclude,
    login,
    logout,
    handleProtocolCallback,
    checkGithaveLoginStatus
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
