<script setup>
import { ref, computed, onMounted } from 'vue'

// --- State ---
const activeTab = ref('codeReport')
const files = ref([])
const loading = ref(true)
const searchText = ref('')

const tabs = [
  { id: 'codeReport', label: '代码分析报告' },
  { id: 'commitAnalysis', label: '提交记录分析报告' },
  { id: 'commitDetails', label: '提交记录修改明细' },
  { id: 'contributionChart', label: '仓库提交贡献榜' },
  { id: 'activityHeatmap', label: '提交活跃度·热力图' },
  { id: 'weeklyReport', label: '仓库报刊' },
]

// Filtered files based on active tab and search
const filteredFiles = computed(() => {
  let list = files.value.filter(f => f.category === activeTab.value)
  if (searchText.value.trim()) {
    const q = searchText.value.toLowerCase()
    list = list.filter(f => f.name.toLowerCase().includes(q))
  }
  return list
})

async function loadFiles() {
  loading.value = true
  try {
    const res = await fetch('http://127.0.0.1:19151/reports/list')
    const data = await res.json()
    files.value = Array.isArray(data) ? data : (data?.data || [])
  } catch (e) {
    console.error('[GitResearch] Failed to load files:', e)
    files.value = []
  } finally {
    loading.value = false
  }
}

function openFile(file) {
  if (file.url) {
    window.open(file.url, '_blank')
  }
}

function formatDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('zh-CN')
}

function formatSize(bytes) {
  if (!bytes) return '—'
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1048576).toFixed(1) + ' MB'
}

function getFileIcon(name) {
  if (!name) return 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z'
  const ext = name.split('.').pop()?.toLowerCase()
  if (['csv', 'xlsx'].includes(ext)) return 'M4 2v20h16V2H4zm3 3h10v2H7V5zm0 4h10v2H7V9zm0 4h7v2H7v-2z'
  if (['doc', 'docx', 'pdf'].includes(ext)) return 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8'
  return 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z'
}

onMounted(loadFiles)
</script>

<template>
  <div class="research-page">
    <div class="research-center">
      <div class="research-head">
        <div>
          <h1 class="page-title">文件枢纽</h1>
          <p class="page-desc">各个智能体应用的洞见与分析文件都汇聚在这里...</p>
        </div>
        <button class="btn btn--secondary btn--sm" @click="loadFiles">刷新</button>
      </div>

      <!-- Tabs -->
      <div class="research-tabs">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          class="research-tab"
          :class="{ 'research-tab--active': activeTab === tab.id }"
          @click="activeTab = tab.id"
        >
          {{ tab.label }}
        </button>
      </div>

      <!-- Search -->
      <div style="margin-bottom: var(--space-4)">
        <input class="input" v-model="searchText" placeholder="搜索文件名..." />
      </div>

      <!-- Loading -->
      <div v-if="loading" class="empty-state"><div class="spinner"></div></div>

      <!-- File list -->
      <div v-else-if="filteredFiles.length > 0" class="file-list">
        <div v-for="(f, i) in filteredFiles" :key="i" class="file-item" @click="openFile(f)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
            style="color: var(--color-brand); flex-shrink: 0">
            <path :d="getFileIcon(f.name)" />
          </svg>
          <div class="file-item__info">
            <span class="file-item__name text-truncate">{{ f.name }}</span>
            <span class="file-item__meta">{{ formatDate(f.date || f.created_at) }} · {{ formatSize(f.size) }}</span>
          </div>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" style="color: var(--color-text-tertiary); flex-shrink: 0">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6 M15 3h6v6 M10 14L21 3" />
          </svg>
        </div>
      </div>

      <div v-else class="empty-state" style="padding: var(--space-12)">
        <div class="empty-state__title">暂无文件</div>
        <div class="empty-state__desc">当智能体生成报告后会在此显示</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.research-page { padding: var(--space-6); }
.research-center { max-width: 800px; margin: 0 auto; }
.research-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: var(--space-4); }
.page-title { font-size: var(--text-2xl); font-weight: 700; margin-bottom: var(--space-1); }
.page-desc { font-size: var(--text-sm); color: var(--color-text-secondary); }

.research-tabs { display: flex; gap: 2px; overflow-x: auto; margin-bottom: var(--space-4); padding-bottom: 2px; }
.research-tab {
  padding: var(--space-2) var(--space-3); border: none; border-radius: var(--radius-md);
  background: transparent; color: var(--color-text-secondary); font-family: var(--font-body);
  font-size: var(--text-xs); font-weight: 500; cursor: pointer; white-space: nowrap;
  transition: all var(--duration-fast);
}
.research-tab:hover { background: var(--color-bg-hover); }
.research-tab--active { background: var(--color-brand-muted); color: var(--color-brand); font-weight: 600; }

.file-list { display: flex; flex-direction: column; gap: var(--space-1); }
.file-item {
  display: flex; align-items: center; gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--color-bg-surface); border: 1px solid var(--color-border);
  border-radius: var(--radius-md); cursor: pointer;
  transition: border-color var(--duration-fast);
}
.file-item:hover { border-color: var(--color-border-strong); }
.file-item__info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.file-item__name { font-size: var(--text-sm); font-weight: 500; }
.file-item__meta { font-size: var(--text-xs); color: var(--color-text-tertiary); }
</style>
