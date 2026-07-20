<script setup>
import { ref, computed, onMounted } from 'vue'
import { listRepos, omit } from '@/service/api'

// --- State ---
const repos = ref([])
const selectedRepo = ref(null)
const loading = ref(false)
const graphData = ref(null)
const selectedNode = ref(null)

// --- Methods ---
async function fetchRepos() {
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
    }
  } catch (e) {
    console.error('[ModuleGraphs] Failed to fetch repos:', e)
  }
}

async function loadGraph() {
  if (!selectedRepo.value) return
  loading.value = true
  try {
    const res = await fetch(`http://127.0.0.1:5532/api/modules?path=${encodeURIComponent(selectedRepo.value.local_path)}`)
    const data = await res.json()
    graphData.value = data
  } catch (e) {
    console.error('[ModuleGraphs] Failed to load module graph:', e)
    graphData.value = null
  } finally {
    loading.value = false
  }
}

function selectNode(node) {
  selectedNode.value = node
}

// Flatten modules for display
const flatModules = computed(() => {
  if (!graphData.value) return []
  const modules = graphData.value.modules || graphData.value.data || graphData.value || []
  return Array.isArray(modules) ? modules : []
})

function selectRepo(repo) {
  selectedRepo.value = repo
  loadGraph()
}

function getDepthColor(depth) {
  const colors = ['var(--color-brand)', 'var(--color-accent)', 'var(--color-warning)', '#818cf8', '#f472b6']
  return colors[depth % colors.length]
}

onMounted(fetchRepos)
</script>

<template>
  <div class="module-page">
    <div class="module-center">
      <!-- Repo selector -->
      <div class="card" style="margin-bottom: var(--space-4)">
        <div class="card__header">脉络感知 · 模块依赖图</div>
        <div class="card__body">
          <div style="display: flex; gap: var(--space-3); align-items: end">
            <div style="flex: 1">
              <label class="form-label">选择仓库</label>
              <select class="input" @change="selectRepo(repos.find(r => r.id == $event.target.value))">
                <option value="">选择...</option>
                <option v-for="r in repos" :key="r.id" :value="r.id">{{ r.name }}/{{ r.branch }}</option>
              </select>
            </div>
            <button class="btn btn--primary btn--sm" :disabled="!selectedRepo || loading" @click="loadGraph">
              {{ loading ? '加载中...' : '加载模块图' }}
            </button>
          </div>
        </div>
      </div>

      <!-- Loading -->
      <div v-if="loading" class="empty-state"><div class="spinner"></div></div>

      <!-- Module list -->
      <div v-else-if="flatModules.length > 0" class="module-grid">
        <div
          v-for="(mod, i) in flatModules"
          :key="i"
          class="module-card card"
          :class="{ 'module-card--selected': selectedNode === mod }"
          @click="selectNode(mod)"
        >
          <div class="module-card__head">
            <div class="module-dot" :style="{ background: getDepthColor(mod.depth || 0) }"></div>
            <span class="module-card__name text-truncate">{{ mod.name || mod.path }}</span>
            <span class="badge badge--info">{{ mod.type || 'module' }}</span>
          </div>
          <p v-if="mod.description || mod.desc" class="module-card__desc">
            {{ omit(mod.description || mod.desc, 100) }}
          </p>
          <div v-if="mod.dependencies?.length" class="module-card__deps">
            <span class="module-card__dep-label">依赖:</span>
            <span v-for="dep in mod.dependencies.slice(0, 5)" :key="dep" class="module-dep-tag">{{ dep }}</span>
            <span v-if="mod.dependencies.length > 5" class="module-dep-more">+{{ mod.dependencies.length - 5 }}</span>
          </div>
        </div>
      </div>

      <div v-else-if="selectedRepo && !loading" class="empty-state" style="padding: var(--space-12)">
        <div class="empty-state__title">暂无模块数据</div>
        <div class="empty-state__desc">请先为该仓库构建索引</div>
      </div>
    </div>

    <!-- Detail panel -->
    <Teleport to="body">
      <div v-if="selectedNode" class="dialog-overlay" @click.self="selectedNode = null">
        <div class="dialog" style="max-width: 560px">
          <div class="dialog__header">{{ selectedNode.name || selectedNode.path }}</div>
          <div class="dialog__body">
            <div v-if="selectedNode.path" class="detail-row"><span class="detail-label">路径</span><code>{{ selectedNode.path }}</code></div>
            <div v-if="selectedNode.type" class="detail-row"><span class="detail-label">类型</span><span class="badge badge--info">{{ selectedNode.type }}</span></div>
            <div v-if="selectedNode.description || selectedNode.desc" style="margin-top: var(--space-3)">
              <h4>描述</h4>
              <p style="font-size: var(--text-sm); margin-top: var(--space-1); color: var(--color-text-secondary)">{{ selectedNode.description || selectedNode.desc }}</p>
            </div>
            <div v-if="selectedNode.dependencies?.length" style="margin-top: var(--space-3)">
              <h4>依赖列表</h4>
              <div style="display: flex; flex-wrap: wrap; gap: var(--space-1); margin-top: var(--space-1)">
                <span v-for="dep in selectedNode.dependencies" :key="dep" class="module-dep-tag">{{ dep }}</span>
              </div>
            </div>
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="selectedNode = null">关闭</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.module-page { padding: var(--space-5); }
.module-center { max-width: 900px; margin: 0 auto; }

.form-label { display: block; font-size: var(--text-xs); font-weight: 500; color: var(--color-text-secondary); margin-bottom: var(--space-1); }

.module-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: var(--space-3); }

.module-card { padding: var(--space-3); cursor: pointer; transition: border-color var(--duration-fast); }
.module-card:hover { border-color: var(--color-border-strong); }
.module-card--selected { border-color: var(--color-brand); }
.module-card__head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-1); }
.module-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.module-card__name { font-size: var(--text-sm); font-weight: 600; flex: 1; min-width: 0; }
.module-card__desc { font-size: var(--text-xs); color: var(--color-text-secondary); margin-bottom: var(--space-2); line-height: var(--leading-relaxed); }
.module-card__deps { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-1); }
.module-card__dep-label { font-size: var(--text-xs); color: var(--color-text-tertiary); }
.module-dep-tag { font-size: 10px; padding: 1px 6px; border-radius: var(--radius-full); background: var(--color-bg-elevated); color: var(--color-text-secondary); font-family: var(--font-mono); }
.module-dep-more { font-size: 10px; color: var(--color-text-tertiary); }

.detail-row { display: flex; gap: var(--space-3); padding: var(--space-2) 0; font-size: var(--text-sm); border-bottom: 1px solid var(--color-divider); }
.detail-label { color: var(--color-text-tertiary); min-width: 40px; flex-shrink: 0; font-size: var(--text-xs); font-weight: 500; }
</style>
