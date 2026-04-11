<script setup>
import { ref, computed, onMounted } from 'vue'
import { listRepos, omit } from '@/service/api'

// --- State ---
const repos = ref([])
const selectedRepo = ref(null)
const loading = ref(false)
const treeData = ref(null)
const viewMode = ref('sunburst') // sunburst | list
const selectedNode = ref(null)

// --- Methods ---
async function fetchRepos() {
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
    }
  } catch (e) {
    console.error('[SpaceLens] Failed to fetch repos:', e)
  }
}

async function loadTree() {
  if (!selectedRepo.value) return
  loading.value = true
  try {
    const res = await fetch(`http://127.0.0.1:5532/api/tree?path=${encodeURIComponent(selectedRepo.value.local_path)}`)
    const data = await res.json()
    treeData.value = data
  } catch (e) {
    console.error('[SpaceLens] Failed to load tree:', e)
    treeData.value = null
  } finally {
    loading.value = false
  }
}

// Flatten tree for list view
const flatTree = computed(() => {
  if (!treeData.value) return []
  const result = []
  function walk(node, depth = 0) {
    result.push({ ...node, depth })
    if (node.children) node.children.forEach(c => walk(c, depth + 1))
  }
  const root = treeData.value.tree || treeData.value.data || treeData.value
  if (Array.isArray(root)) root.forEach(n => walk(n))
  else if (root) walk(root)
  return result
})

function selectRepo(repo) {
  selectedRepo.value = repo
  loadTree()
}

function getColor(depth) {
  const colors = ['#6366f1', '#8b5cf6', '#a78bfa', '#c4b5fd', '#ddd6fe']
  return colors[depth % colors.length]
}

onMounted(fetchRepos)
</script>

<template>
  <div class="space-page">
    <div class="space-center">
      <div class="card" style="margin-bottom: var(--space-4)">
        <div class="card__header">
          空间透镜 · 代码结构可视化
          <div style="margin-left: auto; display: flex; gap: var(--space-2)">
            <button class="btn btn--ghost btn--sm" :class="{ 'btn--active': viewMode === 'list' }" @click="viewMode = 'list'">列表</button>
            <button class="btn btn--ghost btn--sm" :class="{ 'btn--active': viewMode === 'sunburst' }" @click="viewMode = 'sunburst'">图谱</button>
          </div>
        </div>
        <div class="card__body">
          <div style="display: flex; gap: var(--space-3); align-items: end">
            <div style="flex: 1">
              <label class="form-label">选择仓库</label>
              <select class="input" @change="selectRepo(repos.find(r => r.id == $event.target.value))">
                <option value="">选择...</option>
                <option v-for="r in repos" :key="r.id" :value="r.id">{{ r.name }}/{{ r.branch }}</option>
              </select>
            </div>
            <button class="btn btn--primary btn--sm" :disabled="!selectedRepo || loading" @click="loadTree">
              {{ loading ? '加载中...' : '加载结构' }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="loading" class="empty-state"><div class="spinner"></div></div>

      <!-- List view -->
      <div v-else-if="flatTree.length > 0 && viewMode === 'list'" class="tree-list">
        <div
          v-for="(node, i) in flatTree"
          :key="i"
          class="tree-node"
          :style="{ paddingLeft: (node.depth * 16 + 12) + 'px' }"
          @click="selectedNode = node"
        >
          <div class="tree-dot" :style="{ background: getColor(node.depth) }"></div>
          <svg v-if="node.children?.length" width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
            style="color: var(--color-warning)">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
          </svg>
          <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
            style="color: var(--color-text-tertiary)">
            <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z" />
          </svg>
          <span class="tree-name text-truncate">{{ node.name }}</span>
          <span v-if="node.size" class="tree-size">{{ (node.size / 1024).toFixed(1) }}K</span>
        </div>
      </div>

      <!-- Sunburst placeholder -->
      <div v-else-if="flatTree.length > 0 && viewMode === 'sunburst'" class="sunburst-placeholder">
        <div class="sunburst-ring" v-for="d in 4" :key="d"
          :style="{ width: (d * 80) + 'px', height: (d * 80) + 'px', borderColor: getColor(d) }">
        </div>
        <p style="margin-top: var(--space-4); font-size: var(--text-sm); color: var(--color-text-tertiary)">
          图谱模式（{{ flatTree.length }} 个节点）
        </p>
      </div>

      <div v-else-if="selectedRepo && !loading" class="empty-state" style="padding: var(--space-12)">
        <div class="empty-state__title">暂无结构数据</div>
        <div class="empty-state__desc">请先为该仓库构建索引</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.space-page { padding: var(--space-5); }
.space-center { max-width: 900px; margin: 0 auto; }
.form-label { display: block; font-size: var(--text-xs); font-weight: 500; color: var(--color-text-secondary); margin-bottom: var(--space-1); }
.btn--active { background: var(--color-brand-muted); color: var(--color-brand); }

.tree-list { border: 1px solid var(--color-border); border-radius: var(--radius-lg); overflow: hidden; max-height: calc(100vh - 260px); overflow-y: auto; }
.tree-node {
  display: flex; align-items: center; gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--color-divider);
  cursor: pointer; font-size: var(--text-sm);
  transition: background var(--duration-fast);
}
.tree-node:hover { background: var(--color-bg-hover); }
.tree-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.tree-name { flex: 1; min-width: 0; }
.tree-size { font-size: var(--text-xs); color: var(--color-text-tertiary); font-family: var(--font-mono); }

.sunburst-placeholder {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: var(--space-12); position: relative;
}
.sunburst-ring {
  position: absolute; border: 2px solid; border-radius: 50%; opacity: 0.3;
  animation: pulse 2s ease-in-out infinite;
}
.sunburst-ring:nth-child(2) { animation-delay: 0.3s; }
.sunburst-ring:nth-child(3) { animation-delay: 0.6s; }
.sunburst-ring:nth-child(4) { animation-delay: 0.9s; }
@keyframes pulse { 0%,100% { transform: scale(1); opacity: 0.2; } 50% { transform: scale(1.05); opacity: 0.4; } }
</style>
