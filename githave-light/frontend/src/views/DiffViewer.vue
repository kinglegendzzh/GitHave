<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { listRepos, omit } from '@/service/api'

const route = useRoute()

// --- State ---
const repos = ref([])
const selectedRepoPath = ref('')
const diffText = ref('')
const loading = ref(false)
const commitA = ref('')
const commitB = ref('')

// --- Methods ---
async function fetchRepos() {
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
      if (repos.value.length > 0) {
        selectedRepoPath.value = repos.value[0].local_path
      }
    }
  } catch (e) {
    console.error('[DiffViewer] Failed to fetch repos:', e)
  }
}

async function loadDiff() {
  if (!selectedRepoPath.value) return
  loading.value = true
  try {
    const params = new URLSearchParams()
    params.set('path', selectedRepoPath.value)
    if (commitA.value) params.set('commit_a', commitA.value)
    if (commitB.value) params.set('commit_b', commitB.value)
    const res = await fetch(`http://127.0.0.1:19151/repos/diff?${params}`)
    const data = await res.json()
    diffText.value = typeof data === 'string' ? data : (data?.diff || data?.data || JSON.stringify(data, null, 2))
  } catch (e) {
    console.error('[DiffViewer] Failed to load diff:', e)
    diffText.value = ''
  } finally {
    loading.value = false
  }
}

function classifyLine(line) {
  if (line.startsWith('+++') || line.startsWith('---')) return 'diff-header'
  if (line.startsWith('@@')) return 'diff-hunk'
  if (line.startsWith('+')) return 'diff-add'
  if (line.startsWith('-')) return 'diff-del'
  return ''
}

onMounted(fetchRepos)
</script>

<template>
  <div class="diff-page">
    <!-- Controls -->
    <div class="card" style="margin-bottom: var(--space-4)">
      <div class="card__body">
        <div class="diff-controls">
          <div class="diff-field">
            <label class="diff-label">仓库</label>
            <select class="input" v-model="selectedRepoPath">
              <option v-for="r in repos" :key="r.id" :value="r.local_path">{{ r.name }}</option>
            </select>
          </div>
          <div class="diff-field">
            <label class="diff-label">Commit A (旧)</label>
            <input class="input" v-model="commitA" placeholder="commit hash / HEAD~1" />
          </div>
          <div class="diff-field">
            <label class="diff-label">Commit B (新)</label>
            <input class="input" v-model="commitB" placeholder="HEAD (默认)" />
          </div>
          <button class="btn btn--primary btn--sm" style="align-self: end" @click="loadDiff">查看差异</button>
        </div>
      </div>
    </div>

    <!-- Diff output -->
    <div v-if="loading" class="empty-state"><div class="spinner"></div></div>

    <div v-else-if="diffText" class="diff-viewer">
      <div v-for="(line, i) in diffText.split('\n')" :key="i" class="diff-line" :class="classifyLine(line)">
        <span class="diff-line__num">{{ i + 1 }}</span>
        <span class="diff-line__text">{{ line }}</span>
      </div>
    </div>

    <div v-else class="empty-state" style="padding: var(--space-12)">
      <div class="empty-state__title">代码差异对比</div>
      <div class="empty-state__desc">选择仓库和提交版本，点击"查看差异"</div>
    </div>
  </div>
</template>

<style scoped>
.diff-page { padding: var(--space-5); }

.diff-controls { display: flex; gap: var(--space-3); align-items: end; flex-wrap: wrap; }
.diff-field { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 140px; }
.diff-label { font-size: var(--text-xs); font-weight: 500; color: var(--color-text-secondary); }

.diff-viewer {
  font-family: var(--font-mono); font-size: var(--text-xs); line-height: 1.7;
  border: 1px solid var(--color-border); border-radius: var(--radius-lg);
  overflow: auto; max-height: calc(100vh - 220px);
  background: var(--color-bg-surface);
}
.diff-line { display: flex; padding: 0 var(--space-3); white-space: pre; }
.diff-line__num { min-width: 40px; text-align: right; padding-right: var(--space-2); color: var(--color-text-tertiary); user-select: none; }
.diff-line__text { flex: 1; }
.diff-add { background: rgba(34, 197, 94, 0.12); color: var(--color-success); }
.diff-del { background: rgba(239, 68, 68, 0.12); color: var(--color-danger); }
.diff-hunk { background: rgba(79, 70, 229, 0.08); color: var(--color-brand); font-weight: 500; }
.diff-header { color: var(--color-text-tertiary); font-weight: 600; }
</style>
