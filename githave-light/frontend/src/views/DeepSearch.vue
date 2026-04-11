<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { listRepos, searchCode, omit } from '@/service/api'

const router = useRouter()

// --- State ---
const searchQuery = ref('')
const searchType = ref('hybrid')
const isSearching = ref(false)
const searchResults = ref([])
const selectedResult = ref(null)
const showDetail = ref(false)
const repos = ref([])
const selectedRepo = ref(null)
const showRepoDropdown = ref(false)
const resultFilter = ref('all')

const searchTypes = [
  { id: 'hybrid', label: '混合增强' },
  { id: 'keyword', label: '意图精确' },
  { id: 'semantic', label: '语义检索' },
]

const filterOptions = [
  { value: 'all', label: '全部' },
  { value: 'function', label: '函数' },
  { value: 'file', label: '文件' },
  { value: 'directory', label: '目录' },
]

const placeholders = {
  hybrid: '基于 RAG 检索增强生成的混合搜索',
  keyword: '基于大模型意图识别关键词的精确搜索',
  semantic: '基于向量检索的自然语义相似度搜索',
}

// --- Computed ---
const filteredResults = computed(() => {
  if (resultFilter.value === 'all') return searchResults.value
  if (resultFilter.value === 'function') return searchResults.value.filter(r => !r.isModule)
  if (resultFilter.value === 'file') return searchResults.value.filter(r => r.isModule && r.type === 'file')
  if (resultFilter.value === 'directory') return searchResults.value.filter(r => r.isModule && r.type === 'directory')
  return searchResults.value
})

// --- Methods ---
async function loadRepos() {
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
      // Restore last selected or use first
      const saved = localStorage.getItem('selectedRepo')
      const found = saved ? repos.value.find(r => r.local_path === saved) : null
      selectedRepo.value = found || repos.value[0] || null
    }
  } catch (e) {
    console.error('[DeepSearch] Failed to load repos:', e)
  }
}

function selectRepo(repo) {
  selectedRepo.value = repo
  showRepoDropdown.value = false
  localStorage.setItem('selectedRepo', repo.local_path)
}

async function handleSearch() {
  if (!searchQuery.value.trim() || !selectedRepo.value || isSearching.value) return
  isSearching.value = true
  searchResults.value = []
  resultFilter.value = 'all'

  try {
    const res = await searchCode({
      query: searchQuery.value,
      repo_id: selectedRepo.value.id,
      type: searchType.value,
      local_path: selectedRepo.value.local_path,
    })

    if (res.ok && res.data) {
      // Normalize results
      const raw = Array.isArray(res.data) ? res.data : (res.data.data || [])
      searchResults.value = raw.map(item => ({
        ...item,
        parsedDescription: item.description || item.summary || '',
        fullDescription: item.description || item.summary || '',
        shortFilePath: item.file ? item.file.split('/').slice(-2).join('/') : '',
        isModule: item.type === 'file' || item.type === 'directory',
      }))
    }
  } catch (e) {
    console.error('[DeepSearch] Search failed:', e)
  } finally {
    isSearching.value = false
  }
}

function openDetail(result) {
  selectedResult.value = result
  showDetail.value = true
}

function viewFile() {
  if (!selectedResult.value || !selectedRepo.value) return
  const filePath = selectedResult.value.file || selectedResult.value.path || ''
  router.push({
    name: 'finder',
    params: { localPath: filePath.startsWith('/') ? filePath : `${selectedRepo.value.local_path}/${filePath}` },
    query: { rootPath: selectedRepo.value.local_path },
  })
  showDetail.value = false
}

function handleKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    handleSearch()
  }
}

// Close dropdown on click outside
function onDocClick(e) {
  if (showRepoDropdown.value) showRepoDropdown.value = false
}

onMounted(() => {
  loadRepos()
  document.addEventListener('click', onDocClick)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
})
</script>

<template>
  <div class="search-page">
    <div class="search-center">
      <!-- Header with repo selector -->
      <div class="search-header">
        <h2 class="search-header__title">
          问一问关于
          <button class="repo-selector" @click.stop="showRepoDropdown = !showRepoDropdown">
            {{ selectedRepo ? omit(selectedRepo.name, 20) : '选择仓库' }}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path :d="showRepoDropdown ? 'M18 15l-6-6-6 6' : 'M6 9l6 6 6-6'" />
            </svg>
          </button>
          仓库的代码
        </h2>

        <!-- Repo dropdown -->
        <div v-if="showRepoDropdown" class="repo-dropdown" @click.stop>
          <div v-for="repo in repos" :key="repo.id"
            class="repo-dropdown__item"
            :class="{ 'repo-dropdown__item--active': selectedRepo?.id === repo.id }"
            @click="selectRepo(repo)"
          >
            {{ repo.name }}/{{ repo.branch }}
            <span v-if="repo.desc" class="repo-dropdown__desc">{{ omit(repo.desc, 20) }}</span>
          </div>
          <div v-if="repos.length === 0" class="repo-dropdown__empty">暂无仓库</div>
        </div>
      </div>

      <!-- Search type toggle -->
      <div class="type-toggle">
        <button
          v-for="t in searchTypes"
          :key="t.id"
          class="type-toggle__btn"
          :class="{ 'type-toggle__btn--active': searchType === t.id }"
          @click="searchType = t.id"
        >
          {{ t.label }}
        </button>
      </div>

      <!-- Search input -->
      <div class="search-box">
        <textarea
          v-model="searchQuery"
          class="search-box__input"
          :placeholder="placeholders[searchType]"
          rows="1"
          @keydown="handleKeydown"
        ></textarea>
        <button class="search-box__btn" :disabled="isSearching" @click="handleSearch">
          <div v-if="isSearching" class="spinner spinner--sm"></div>
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.35-4.35" />
          </svg>
        </button>
      </div>

      <!-- Filters -->
      <div v-if="searchResults.length" class="filter-row">
        <button
          v-for="f in filterOptions"
          :key="f.value"
          class="filter-row__btn"
          :class="{ 'filter-row__btn--active': resultFilter === f.value }"
          @click="resultFilter = f.value"
        >
          {{ f.label }}
        </button>
      </div>

      <!-- Results -->
      <div v-if="filteredResults.length" class="results">
        <div
          v-for="(r, i) in filteredResults"
          :key="i"
          class="result-item"
          :style="{ animationDelay: `${i * 40}ms` }"
          @click="openDetail(r)"
        >
          <div class="result-item__head">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
              :style="{ color: r.isModule ? (r.type === 'directory' ? 'var(--color-warning)' : 'var(--color-brand)') : 'var(--color-accent)' }">
              <path :d="r.isModule ? (r.type === 'directory' ? 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' : 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z') : 'M12 2L2 7l10 5 10-5-10-5z M2 17l10 5 10-5 M2 12l10 5 10-5'" />
            </svg>
            <span class="result-item__name text-truncate">{{ r.name }}</span>
            <span v-if="!r.isModule" class="result-item__file text-truncate">{{ r.shortFilePath }}</span>
            <span class="result-item__score">{{ ((r.score || 0) * 100).toFixed(0) }}%</span>
          </div>
          <p v-if="r.parsedDescription" class="result-item__desc">{{ omit(r.parsedDescription, 200) }}</p>
        </div>
      </div>

      <!-- Empty state -->
      <div v-else-if="!isSearching && searchQuery && searchResults.length === 0" class="empty-state" style="padding: var(--space-12)">
        <div class="empty-state__title">未找到结果</div>
        <div class="empty-state__desc">尝试其他搜索词或切换搜索类型</div>
      </div>
    </div>

    <!-- Detail Dialog -->
    <Teleport to="body">
      <div v-if="showDetail && selectedResult" class="dialog-overlay" @click.self="showDetail = false">
        <div class="dialog" style="max-width: 720px; max-height: 85vh; overflow-y: auto">
          <div class="dialog__header">
            {{ selectedResult.name }}
            <button class="btn btn--icon btn--ghost" style="margin-left: auto" @click="showDetail = false">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 6L6 18 M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div class="dialog__body">
            <div class="detail-meta">
              <span v-if="selectedResult.isModule" class="badge" :class="selectedResult.type === 'directory' ? 'badge--warning' : 'badge--info'">
                {{ selectedResult.type === 'directory' ? '目录' : '文件' }}
              </span>
              <span v-else class="badge badge--success">函数</span>
              <span class="detail-meta__score">相关度：{{ ((selectedResult.score || 0) * 100).toFixed(1) }}%</span>
            </div>

            <h4 style="margin: var(--space-4) 0 var(--space-2)">描述</h4>
            <p class="detail-desc">{{ selectedResult.fullDescription || '暂无描述' }}</p>

            <div v-if="selectedResult.code_snippet" style="margin-top: var(--space-4)">
              <h4 style="margin-bottom: var(--space-2)">代码片段</h4>
              <pre class="detail-code"><code>{{ selectedResult.code_snippet }}</code></pre>
            </div>
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="showDetail = false">关闭</button>
            <button class="btn btn--primary btn--sm" @click="viewFile">查看文件</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.search-page {
  display: flex;
  justify-content: center;
  padding: var(--space-6);
}
.search-center {
  width: 100%;
  max-width: 720px;
}

/* Header */
.search-header {
  position: relative;
  margin-bottom: var(--space-4);
}
.search-header__title {
  font-size: var(--text-xl);
  font-weight: 600;
  user-select: none;
}
.repo-selector {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-brand);
  font-family: var(--font-body);
  font-size: inherit;
  font-weight: 600;
  cursor: pointer;
  transition: border-color var(--duration-fast);
}
.repo-selector:hover {
  border-color: var(--color-brand);
}

/* Repo dropdown */
.repo-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  width: 320px;
  max-height: 240px;
  overflow-y: auto;
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  z-index: var(--z-dropdown);
  padding: var(--space-1);
  animation: scaleIn var(--duration-normal) var(--ease-spring);
}
.repo-dropdown__item {
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--duration-fast);
}
.repo-dropdown__item:hover {
  background: var(--color-bg-hover);
}
.repo-dropdown__item--active {
  background: var(--color-brand-muted);
  color: var(--color-brand);
}
.repo-dropdown__desc {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
  margin-left: var(--space-2);
}
.repo-dropdown__empty {
  padding: var(--space-4);
  text-align: center;
  color: var(--color-text-tertiary);
  font-size: var(--text-sm);
}

/* Type toggle */
.type-toggle {
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  margin-bottom: var(--space-4);
}
.type-toggle__btn {
  flex: 1;
  padding: var(--space-2);
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-secondary);
  font-family: var(--font-body);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
  transition: all var(--duration-fast);
}
.type-toggle__btn:hover { background: var(--color-bg-hover); }
.type-toggle__btn--active {
  background: var(--color-brand-muted);
  color: var(--color-brand);
  font-weight: 600;
}

/* Search box */
.search-box {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  margin-bottom: var(--space-4);
  transition: border-color var(--duration-fast);
}
.search-box:focus-within {
  border-color: var(--color-brand);
  box-shadow: 0 0 0 3px var(--color-brand-muted);
}
.search-box__input {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--color-text-primary);
  font-family: var(--font-body);
  font-size: var(--text-md);
  resize: none;
  outline: none;
  line-height: 1.5;
  min-height: 28px;
}
.search-box__input::placeholder {
  color: var(--color-text-tertiary);
}
.search-box__btn {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-brand);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity var(--duration-fast);
}
.search-box__btn:hover { opacity: 0.9; }
.search-box__btn:disabled { opacity: 0.5; cursor: not-allowed; }

/* Filter row */
.filter-row {
  display: flex;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}
.filter-row__btn {
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-secondary);
  font-family: var(--font-body);
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
  transition: all var(--duration-fast);
}
.filter-row__btn:hover { border-color: var(--color-border-strong); }
.filter-row__btn--active {
  background: var(--color-brand-muted);
  color: var(--color-brand);
  border-color: var(--color-brand);
}

/* Results */
.results {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.result-item {
  padding: var(--space-3) var(--space-4);
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  cursor: pointer;
  animation: slideUp var(--duration-slow) var(--ease-out) both;
  transition: border-color var(--duration-fast), transform var(--duration-fast);
}
.result-item:hover {
  border-color: var(--color-border-strong);
  transform: translateY(-1px);
}
.result-item__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.result-item__name {
  font-size: var(--text-sm);
  font-weight: 600;
}
.result-item__file {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
  flex: 1;
  min-width: 0;
}
.result-item__score {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-brand);
  flex-shrink: 0;
}
.result-item__desc {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  margin-top: var(--space-1);
  line-height: var(--leading-relaxed);
}

/* Detail */
.detail-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.detail-meta__score {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}
.detail-desc {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  line-height: var(--leading-relaxed);
}
.detail-code {
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-3);
  overflow-x: auto;
  font-size: var(--text-xs);
  line-height: 1.6;
}
</style>
