<script setup>
import { ref, computed, onMounted } from 'vue'
import { listRepos, fmScan, fmStatus, omit } from '@/service/api'

// --- State ---
const repos = ref([])
const selectedRepo = ref(null)
const loading = ref(true)
const scanning = ref(false)
const scanProgress = ref(0)
const scanMessage = ref('')
const indexStatus = ref({})

// Scan mode
const scanMode = ref('normal')
const scanModes = [
  { id: 'normal', label: '普通扫描', desc: '扫描文件和目录结构' },
  { id: 'full', label: '全量扫描', desc: '函数级别的深度索引构建' },
]

// --- Methods ---
async function loadRepos() {
  loading.value = true
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
      if (repos.value.length > 0) {
        selectedRepo.value = repos.value[0]
        await checkStatus(selectedRepo.value)
      }
    }
  } catch (e) {
    console.error('[MemoryCard] Failed to load repos:', e)
  } finally {
    loading.value = false
  }
}

async function checkStatus(repo) {
  if (!repo) return
  try {
    const res = await fmStatus(repo.local_path)
    if (res.ok && res.data) {
      indexStatus.value = res.data
    }
  } catch (e) {
    console.warn('[MemoryCard] Status check failed:', e)
    indexStatus.value = {}
  }
}

async function selectRepo(repo) {
  selectedRepo.value = repo
  await checkStatus(repo)
}

async function startScan() {
  if (!selectedRepo.value || scanning.value) return
  scanning.value = true
  scanProgress.value = 0
  scanMessage.value = '正在初始化扫描...'

  try {
    const res = await fmScan({
      local_path: selectedRepo.value.local_path,
      mode: scanMode.value,
    })

    if (res.ok) {
      scanMessage.value = '扫描完成'
      scanProgress.value = 100
      await checkStatus(selectedRepo.value)
    } else {
      scanMessage.value = '扫描失败: ' + (res.data?.message || '未知错误')
    }
  } catch (e) {
    console.error('[MemoryCard] Scan failed:', e)
    scanMessage.value = '扫描异常: ' + e.message
  } finally {
    scanning.value = false
  }
}

// --- Computed ---
const hasIndex = computed(() => indexStatus.value?.has_db || indexStatus.value?.hasDb || false)
const functionCount = computed(() => indexStatus.value?.function_count || indexStatus.value?.functionCount || 0)
const moduleCount = computed(() => indexStatus.value?.module_count || indexStatus.value?.moduleCount || 0)

onMounted(loadRepos)
</script>

<template>
  <div class="memory-page">
    <div class="memory-center">
      <h1 class="page-title">上下文索引</h1>
      <p class="page-desc">为代码仓库构建 AI 索引，提升搜索精度和分析质量</p>

      <!-- Repo selector -->
      <div class="card" style="margin-bottom: var(--space-4)">
        <div class="card__header">选择仓库</div>
        <div class="card__body">
          <div v-if="loading" class="empty-state" style="padding: var(--space-6)">
            <div class="spinner"></div>
          </div>
          <div v-else-if="repos.length === 0" class="empty-state" style="padding: var(--space-6)">
            <div class="empty-state__title">暂无仓库</div>
            <div class="empty-state__desc">请先在仓库管理中添加仓库</div>
          </div>
          <div v-else class="repo-list">
            <button
              v-for="repo in repos"
              :key="repo.id"
              class="repo-list__item"
              :class="{ 'repo-list__item--active': selectedRepo?.id === repo.id }"
              @click="selectRepo(repo)"
            >
              <div class="repo-list__avatar">{{ (repo.name || '?')[0].toUpperCase() }}</div>
              <div class="repo-list__info">
                <span class="repo-list__name">{{ repo.name }}</span>
                <span class="repo-list__path text-truncate">{{ omit(repo.local_path, 40) }}</span>
              </div>
            </button>
          </div>
        </div>
      </div>

      <!-- Index status -->
      <div v-if="selectedRepo" class="card" style="margin-bottom: var(--space-4)">
        <div class="card__header">索引状态</div>
        <div class="card__body">
          <div class="status-grid">
            <div class="status-item">
              <span class="status-item__label">索引状态</span>
              <span class="badge" :class="hasIndex ? 'badge--success' : 'badge--warning'">
                {{ hasIndex ? '已构建' : '未构建' }}
              </span>
            </div>
            <div class="status-item">
              <span class="status-item__label">函数数量</span>
              <span class="status-item__value">{{ functionCount }}</span>
            </div>
            <div class="status-item">
              <span class="status-item__label">模块数量</span>
              <span class="status-item__value">{{ moduleCount }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Scan controls -->
      <div v-if="selectedRepo" class="card">
        <div class="card__header">构建索引</div>
        <div class="card__body">
          <!-- Scan mode -->
          <div class="mode-selector">
            <button
              v-for="mode in scanModes"
              :key="mode.id"
              class="mode-btn"
              :class="{ 'mode-btn--active': scanMode === mode.id }"
              :disabled="scanning"
              @click="scanMode = mode.id"
            >
              <span class="mode-btn__label">{{ mode.label }}</span>
              <span class="mode-btn__desc">{{ mode.desc }}</span>
            </button>
          </div>

          <!-- Progress bar -->
          <div v-if="scanning" class="scan-progress">
            <div class="progress-bar">
              <div class="progress-bar__fill" :style="{ width: scanProgress + '%' }"></div>
            </div>
            <span class="scan-progress__msg">{{ scanMessage }}</span>
          </div>

          <button
            class="btn btn--primary"
            :disabled="scanning"
            style="margin-top: var(--space-4); width: 100%"
            @click="startScan"
          >
            {{ scanning ? '扫描中...' : '开始构建索引' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.memory-page {
  display: flex;
  justify-content: center;
  padding: var(--space-6);
}
.memory-center {
  width: 100%;
  max-width: 640px;
}

.page-title {
  font-size: var(--text-2xl);
  font-weight: 700;
  margin-bottom: var(--space-1);
}
.page-desc {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  margin-bottom: var(--space-6);
}

/* Repo list */
.repo-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  max-height: 280px;
  overflow-y: auto;
}
.repo-list__item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  cursor: pointer;
  font-family: var(--font-body);
  text-align: left;
  transition: all var(--duration-fast);
  width: 100%;
}
.repo-list__item:hover {
  background: var(--color-bg-hover);
}
.repo-list__item--active {
  background: var(--color-brand-muted);
  border-color: var(--color-brand);
}
.repo-list__avatar {
  width: 32px;
  height: 32px;
  border-radius: var(--radius-md);
  background: var(--color-brand-muted);
  color: var(--color-brand);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: var(--text-sm);
  flex-shrink: 0;
}
.repo-list__info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.repo-list__name {
  font-size: var(--text-sm);
  font-weight: 600;
}
.repo-list__path {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
}

/* Status grid */
.status-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-3);
}
.status-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-3);
  background: var(--color-bg-elevated);
  border-radius: var(--radius-md);
}
.status-item__label {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
}
.status-item__value {
  font-size: var(--text-lg);
  font-weight: 700;
  font-family: var(--font-heading);
}

/* Mode selector */
.mode-selector {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}
.mode-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: transparent;
  cursor: pointer;
  font-family: var(--font-body);
  text-align: left;
  transition: all var(--duration-fast);
}
.mode-btn:hover { border-color: var(--color-border-strong); }
.mode-btn--active {
  border-color: var(--color-brand);
  background: var(--color-brand-muted);
}
.mode-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.mode-btn__label {
  font-size: var(--text-sm);
  font-weight: 600;
}
.mode-btn__desc {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
  margin-top: 2px;
}

/* Progress */
.scan-progress {
  margin-top: var(--space-3);
}
.progress-bar {
  height: 6px;
  background: var(--color-bg-elevated);
  border-radius: var(--radius-full);
  overflow: hidden;
}
.progress-bar__fill {
  height: 100%;
  background: var(--color-accent);
  border-radius: var(--radius-full);
  transition: width 0.3s var(--ease-out);
}
.scan-progress__msg {
  display: block;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  margin-top: var(--space-1);
}
</style>
