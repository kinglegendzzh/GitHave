<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { listRepos, omit } from '@/service/api'
import { bridge } from '@/bridge/wails'

const route = useRoute()

// --- State ---
const loading = ref(true)
const repos = ref([])
const selectedRepoPath = ref(route.query?.rootPath || '')
const currentPath = ref(route.params?.localPath || '')
const entries = ref([])
const fileContent = ref('')
const showingFile = ref(false)
const showLeftPanel = ref(true)

// --- Computed ---
const breadcrumbs = computed(() => {
  if (!currentPath.value) return []
  const root = selectedRepoPath.value || ''
  const rel = currentPath.value.startsWith(root)
    ? currentPath.value.slice(root.length)
    : currentPath.value
  return rel.split('/').filter(Boolean)
})

const sortedEntries = computed(() => {
  const dirs = entries.value.filter(e => e.isDir).sort((a, b) => a.name.localeCompare(b.name))
  const files = entries.value.filter(e => !e.isDir).sort((a, b) => a.name.localeCompare(b.name))
  return [...dirs, ...files]
})

// --- Methods ---
async function loadRepoList() {
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
      if (!selectedRepoPath.value && repos.value.length > 0) {
        selectedRepoPath.value = repos.value[0].local_path
      }
    }
  } catch (e) {
    console.error('[FileBrowser] Failed to load repos:', e)
  }
}

async function loadDirectory(dirPath) {
  if (!dirPath) return
  loading.value = true
  showingFile.value = false
  fileContent.value = ''
  try {
    const result = await bridge.file.listDirectory(dirPath)
    if (Array.isArray(result)) {
      entries.value = result
      currentPath.value = dirPath
    }
  } catch (e) {
    console.error('[FileBrowser] Failed to list directory:', e)
    entries.value = []
  } finally {
    loading.value = false
  }
}

async function openEntry(entry) {
  const fullPath = currentPath.value + '/' + entry.name
  if (entry.isDir) {
    loadDirectory(fullPath)
  } else {
    // Show file preview
    try {
      const content = await bridge.file.readFile(fullPath)
      fileContent.value = content || '(empty file)'
      showingFile.value = true
    } catch (e) {
      console.error('[FileBrowser] Failed to read file:', e)
      fileContent.value = '(failed to read file)'
      showingFile.value = true
    }
  }
}

function goUp() {
  const parent = currentPath.value.split('/').slice(0, -1).join('/')
  if (parent) loadDirectory(parent)
}

function selectRepo(repoPath) {
  selectedRepoPath.value = repoPath
  loadDirectory(repoPath)
}

function getFileIcon(entry) {
  if (entry.isDir) return 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z'
  const ext = entry.name.split('.').pop()?.toLowerCase()
  if (['go', 'js', 'ts', 'py', 'java', 'rs', 'cpp', 'c'].includes(ext)) return 'M16 18l6-6-6-6 M8 6l-6 6 6 6'
  if (['md', 'txt', 'doc'].includes(ext)) return 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8'
  return 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z'
}

watch(() => selectedRepoPath.value, (v) => { if (v) loadDirectory(v) })

onMounted(async () => {
  await loadRepoList()
  if (currentPath.value) {
    loadDirectory(currentPath.value)
  } else if (selectedRepoPath.value) {
    loadDirectory(selectedRepoPath.value)
  } else {
    loading.value = false
  }
})
</script>

<template>
  <div class="fb">
    <!-- Toolbar -->
    <div class="fb__toolbar">
      <select class="input fb__repo-select" v-model="selectedRepoPath" @change="selectRepo(selectedRepoPath)">
        <option value="" disabled>选择仓库...</option>
        <option v-for="r in repos" :key="r.id" :value="r.local_path">{{ r.name }} / {{ r.branch }}</option>
      </select>

      <div class="fb__breadcrumb text-truncate">
        <button class="fb__crumb" @click="loadDirectory(selectedRepoPath)">~</button>
        <template v-for="(seg, i) in breadcrumbs" :key="i">
          <span class="fb__crumb-sep">/</span>
          <button class="fb__crumb" @click="loadDirectory(selectedRepoPath + '/' + breadcrumbs.slice(0, i + 1).join('/'))">{{ seg }}</button>
        </template>
      </div>

      <div style="margin-left: auto; display: flex; gap: var(--space-2)">
        <button class="btn btn--ghost btn--sm" @click="goUp" :disabled="currentPath === selectedRepoPath">↑ 上级</button>
        <button class="btn btn--ghost btn--sm" @click="loadDirectory(currentPath)">刷新</button>
      </div>
    </div>

    <!-- Content -->
    <div class="fb__body">
      <div v-if="loading" class="empty-state"><div class="spinner"></div></div>

      <!-- File list -->
      <div v-else-if="!showingFile" class="fb__list">
        <div v-if="sortedEntries.length === 0" class="empty-state" style="padding: var(--space-12)">
          <div class="empty-state__title">空目录</div>
        </div>
        <button
          v-for="entry in sortedEntries"
          :key="entry.name"
          class="fb__entry"
          @click="openEntry(entry)"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
            :style="{ color: entry.isDir ? 'var(--color-warning)' : 'var(--color-text-tertiary)' }">
            <path :d="getFileIcon(entry)" />
          </svg>
          <span class="fb__entry-name text-truncate">{{ entry.name }}</span>
          <span v-if="!entry.isDir && entry.size != null" class="fb__entry-size">{{ (entry.size / 1024).toFixed(1) }}K</span>
        </button>
      </div>

      <!-- File preview -->
      <div v-else class="fb__preview">
        <div class="fb__preview-head">
          <button class="btn btn--ghost btn--sm" @click="showingFile = false">← 返回</button>
          <span class="fb__preview-name text-truncate">{{ currentPath.split('/').pop() }}</span>
        </div>
        <pre class="fb__preview-code"><code>{{ fileContent }}</code></pre>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fb { display: flex; flex-direction: column; height: 100%; }

.fb__toolbar {
  display: flex; align-items: center; gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--color-divider);
  background: var(--color-bg-surface);
}
.fb__repo-select { max-width: 220px; font-size: var(--text-xs); }

.fb__breadcrumb { display: flex; align-items: center; gap: 2px; font-size: var(--text-xs); color: var(--color-text-secondary); }
.fb__crumb { border: none; background: transparent; color: var(--color-brand); cursor: pointer; font-family: var(--font-mono); font-size: var(--text-xs); padding: 1px 3px; border-radius: var(--radius-sm); }
.fb__crumb:hover { background: var(--color-bg-hover); }
.fb__crumb-sep { color: var(--color-text-tertiary); }

.fb__body { flex: 1; overflow-y: auto; }

.fb__list { display: flex; flex-direction: column; }
.fb__entry {
  display: flex; align-items: center; gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border: none; background: transparent; text-align: left;
  font-family: var(--font-body); font-size: var(--text-sm);
  color: var(--color-text-primary); cursor: pointer;
  border-bottom: 1px solid var(--color-divider);
  transition: background var(--duration-fast);
}
.fb__entry:hover { background: var(--color-bg-hover); }
.fb__entry-name { flex: 1; min-width: 0; }
.fb__entry-size { font-size: var(--text-xs); color: var(--color-text-tertiary); font-family: var(--font-mono); }

.fb__preview { display: flex; flex-direction: column; height: 100%; }
.fb__preview-head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--color-divider); }
.fb__preview-name { font-size: var(--text-sm); font-weight: 600; }
.fb__preview-code {
  flex: 1; overflow: auto; padding: var(--space-3);
  font-family: var(--font-mono); font-size: var(--text-xs);
  line-height: 1.6; background: var(--color-bg-elevated);
  margin: 0; white-space: pre-wrap; word-break: break-all;
}
</style>
