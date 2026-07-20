<script setup>
/**
 * IDE View - Embedded code editor
 * Provides a Monaco-like editing experience for viewing/editing repo files.
 * In Wails v3, we use a lightweight code viewer since Monaco adds ~2MB to bundle.
 */
import { ref, computed, onMounted, watch } from 'vue'
import { listRepos, omit } from '@/service/api'
import { bridge } from '@/bridge/wails'

// --- State ---
const repos = ref([])
const selectedRepo = ref(null)
const entries = ref([])
const openFiles = ref([]) // [{ name, path, content }]
const activeFile = ref(null)
const loading = ref(false)
const currentDir = ref('')

// --- Methods ---
async function fetchRepos() {
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
      if (repos.value.length > 0) {
        selectedRepo.value = repos.value[0]
        currentDir.value = repos.value[0].local_path
        loadDir(currentDir.value)
      }
    }
  } catch (e) {
    console.error('[IDE] Failed to fetch repos:', e)
  }
}

async function loadDir(dir) {
  loading.value = true
  try {
    const result = await bridge.file.listDirectory(dir)
    entries.value = Array.isArray(result) ? result : []
    currentDir.value = dir
  } catch (e) {
    console.error('[IDE] Failed to list directory:', e)
    entries.value = []
  } finally {
    loading.value = false
  }
}

async function openEntry(entry) {
  const fullPath = currentDir.value + '/' + entry.name
  if (entry.isDir) {
    loadDir(fullPath)
    return
  }

  // Check if already open
  const existing = openFiles.value.find(f => f.path === fullPath)
  if (existing) {
    activeFile.value = existing
    return
  }

  try {
    const content = await bridge.file.readFile(fullPath)
    const file = { name: entry.name, path: fullPath, content: content || '' }
    openFiles.value.push(file)
    activeFile.value = file
  } catch (e) {
    console.error('[IDE] Failed to read file:', e)
  }
}

function closeFile(file) {
  const idx = openFiles.value.indexOf(file)
  openFiles.value.splice(idx, 1)
  if (activeFile.value === file) {
    activeFile.value = openFiles.value[idx] || openFiles.value[idx - 1] || null
  }
}

function goUp() {
  const parent = currentDir.value.split('/').slice(0, -1).join('/')
  if (parent) loadDir(parent)
}

function selectRepo(repo) {
  selectedRepo.value = repo
  currentDir.value = repo.local_path
  loadDir(repo.local_path)
}

function getExtLang(name) {
  const ext = name.split('.').pop()?.toLowerCase()
  const map = { go: 'Go', js: 'JavaScript', ts: 'TypeScript', py: 'Python', vue: 'Vue', css: 'CSS', html: 'HTML', json: 'JSON', md: 'Markdown', yaml: 'YAML', yml: 'YAML', rs: 'Rust', java: 'Java', sh: 'Shell' }
  return map[ext] || ext?.toUpperCase() || 'TXT'
}

const sortedEntries = computed(() => {
  const dirs = entries.value.filter(e => e.isDir).sort((a, b) => a.name.localeCompare(b.name))
  const files = entries.value.filter(e => !e.isDir).sort((a, b) => a.name.localeCompare(b.name))
  return [...dirs, ...files]
})

onMounted(fetchRepos)
</script>

<template>
  <div class="ide">
    <!-- Sidebar -->
    <aside class="ide__sidebar">
      <div class="ide__sidebar-head">
        <select class="input ide__repo-sel" @change="selectRepo(repos.find(r => r.id == parseInt($event.target.value)))">
          <option v-for="r in repos" :key="r.id" :value="r.id" :selected="selectedRepo?.id === r.id">{{ r.name }}</option>
        </select>
      </div>
      <div class="ide__sidebar-actions">
        <button class="btn btn--ghost btn--sm" @click="goUp" style="font-size: 11px">↑ 上级</button>
        <button class="btn btn--ghost btn--sm" @click="loadDir(currentDir)" style="font-size: 11px">刷新</button>
      </div>
      <div class="ide__tree">
        <button
          v-for="entry in sortedEntries"
          :key="entry.name"
          class="ide__tree-item"
          @click="openEntry(entry)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
            :style="{ color: entry.isDir ? 'var(--color-warning)' : 'var(--color-text-tertiary)' }">
            <path :d="entry.isDir ? 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' : 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z'" />
          </svg>
          <span class="text-truncate">{{ entry.name }}</span>
        </button>
      </div>
    </aside>

    <!-- Editor area -->
    <main class="ide__main">
      <!-- Tab bar -->
      <div v-if="openFiles.length > 0" class="ide__tabs">
        <div
          v-for="f in openFiles"
          :key="f.path"
          class="ide__tab"
          :class="{ 'ide__tab--active': activeFile === f }"
          @click="activeFile = f"
        >
          <span class="text-truncate">{{ f.name }}</span>
          <button class="ide__tab-close" @click.stop="closeFile(f)">×</button>
        </div>
      </div>

      <!-- Editor content -->
      <div v-if="activeFile" class="ide__editor">
        <div class="ide__editor-status">
          <span>{{ activeFile.path }}</span>
          <span class="ide__editor-lang">{{ getExtLang(activeFile.name) }}</span>
        </div>
        <pre class="ide__code"><code>{{ activeFile.content }}</code></pre>
      </div>

      <div v-else class="ide__empty">
        <div class="empty-state">
          <div class="empty-state__title">从左侧选择文件</div>
          <div class="empty-state__desc">点击文件即可在此预览</div>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.ide { display: flex; height: 100%; }

/* Sidebar */
.ide__sidebar {
  width: 240px; flex-shrink: 0;
  border-right: 1px solid var(--color-divider);
  display: flex; flex-direction: column;
  background: var(--color-bg-surface);
}
.ide__sidebar-head { padding: var(--space-2); }
.ide__repo-sel { font-size: var(--text-xs); }
.ide__sidebar-actions { display: flex; gap: 2px; padding: 0 var(--space-2) var(--space-1); }
.ide__tree { flex: 1; overflow-y: auto; }
.ide__tree-item {
  display: flex; align-items: center; gap: var(--space-2);
  padding: 3px var(--space-3); width: 100%;
  border: none; background: transparent; text-align: left;
  font-family: var(--font-body); font-size: var(--text-xs);
  color: var(--color-text-primary); cursor: pointer;
  transition: background var(--duration-fast);
}
.ide__tree-item:hover { background: var(--color-bg-hover); }

/* Main area */
.ide__main { flex: 1; display: flex; flex-direction: column; min-width: 0; }

/* Tabs */
.ide__tabs {
  display: flex; overflow-x: auto; border-bottom: 1px solid var(--color-divider);
  background: var(--color-bg-surface);
}
.ide__tab {
  display: flex; align-items: center; gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-xs); color: var(--color-text-secondary);
  cursor: pointer; white-space: nowrap;
  border-right: 1px solid var(--color-divider);
  transition: background var(--duration-fast);
}
.ide__tab:hover { background: var(--color-bg-hover); }
.ide__tab--active { background: var(--color-bg-base); color: var(--color-text-primary); font-weight: 500; }
.ide__tab-close {
  border: none; background: transparent; color: var(--color-text-tertiary);
  cursor: pointer; font-size: 14px; line-height: 1; padding: 0 2px;
  border-radius: var(--radius-sm);
}
.ide__tab-close:hover { background: var(--color-bg-active); color: var(--color-text-primary); }

/* Editor */
.ide__editor { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
.ide__editor-status {
  display: flex; justify-content: space-between;
  padding: 2px var(--space-3); font-size: 11px;
  color: var(--color-text-tertiary); background: var(--color-bg-surface);
  border-bottom: 1px solid var(--color-divider);
}
.ide__editor-lang { font-weight: 500; }
.ide__code {
  flex: 1; overflow: auto; padding: var(--space-3);
  font-family: var(--font-mono); font-size: var(--text-xs);
  line-height: 1.7; margin: 0; white-space: pre-wrap; word-break: break-all;
  background: var(--color-bg-base);
}

.ide__empty { flex: 1; display: flex; align-items: center; justify-content: center; }
</style>
