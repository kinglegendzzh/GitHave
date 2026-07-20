<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { listRepos, createRepo, updateRepo, deleteRepo, listBranches, omit } from '@/service/api'
import { bridge } from '@/bridge/wails'

const router = useRouter()

// State
const repos = ref([])
const loading = ref(true)
const searchQuery = ref('')
const dialog = ref(false)
const deleteDialog = ref(false)
const selectedRepo = ref(null)
const repoToDelete = ref(null)
const deleteLocalDir = ref(false)

const repoForm = reactive({
  name: '', repo_url: '', branch: 'main', local_path: '',
  username: '', password: '', desc: '',
})

// Computed
const filteredRepos = computed(() => {
  if (!searchQuery.value.trim()) return repos.value
  const q = searchQuery.value.toLowerCase()
  return repos.value.filter(r =>
    [r.name, r.repo_url, r.local_path, r.branch, r.desc]
      .some(f => (f || '').toLowerCase().includes(q))
  )
})

const placeholder = computed(() => `搜索 ${repos.value.length} 个仓库...`)

// Methods
async function fetchRepos() {
  loading.value = true
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
    }
  } catch (e) {
    console.error('[RepoManagement] Failed to fetch repos:', e)
  } finally {
    loading.value = false
  }
}

function openNewDialog() {
  selectedRepo.value = null
  Object.assign(repoForm, { name: '', repo_url: '', branch: 'main', local_path: '', username: '', password: '', desc: '' })
  dialog.value = true
}

function openEditDialog(repo) {
  selectedRepo.value = repo
  Object.assign(repoForm, repo)
  dialog.value = true
}

async function saveRepo() {
  try {
    if (selectedRepo.value) {
      await updateRepo(selectedRepo.value.id, repoForm)
    } else {
      await createRepo(repoForm)
    }
    dialog.value = false
    fetchRepos()
  } catch (e) {
    console.error('[RepoManagement] Failed to save repo:', e)
  }
}

function confirmDelete(repo) {
  repoToDelete.value = repo
  deleteLocalDir.value = false
  deleteDialog.value = true
}

async function executeDelete() {
  if (!repoToDelete.value) return
  try {
    // Delete local directory if requested
    if (deleteLocalDir.value && repoToDelete.value.local_path) {
      await bridge.file.deleteFile(repoToDelete.value.local_path)
    }
    await deleteRepo(repoToDelete.value.id)
    deleteDialog.value = false
    repoToDelete.value = null
    fetchRepos()
  } catch (e) {
    console.error('[RepoManagement] Failed to delete repo:', e)
  }
}

async function selectLocalPath() {
  try {
    const dir = await bridge.file.selectDirectory()
    if (dir) {
      repoForm.local_path = dir
      if (!repoForm.name) {
        repoForm.name = dir.split('/').pop() || dir.split('\\').pop() || ''
      }
    }
  } catch (e) {
    console.error('[RepoManagement] Failed to select directory:', e)
  }
}

function previewRepo(repo) {
  router.push({ name: 'finder', params: { localPath: repo.local_path } })
}

function jumpToScan() {
  router.push('/scan')
}

onMounted(fetchRepos)
</script>

<template>
  <div class="repo-page">
    <!-- Toolbar -->
    <div class="toolbar">
      <button class="btn btn--primary btn--sm" @click="jumpToScan">前往构建索引</button>

      <div class="toolbar__search">
        <svg class="toolbar__search-icon" width="14" height="14" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" stroke-width="2"
          stroke-linecap="round" stroke-linejoin="round">
          <path d="M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.35-4.35" />
        </svg>
        <input
          v-model="searchQuery"
          class="input toolbar__search-input"
          :placeholder="placeholder"
        />
      </div>

      <div class="toolbar__actions">
        <button class="btn btn--secondary btn--sm" @click="fetchRepos" data-tooltip="刷新">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8 M21 3v5h-5 M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16 M3 21v-5h5" />
          </svg>
        </button>
        <button class="btn btn--secondary btn--sm" @click="openNewDialog">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 5v14 M5 12h14" />
          </svg>
          新增仓库
        </button>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="empty-state">
      <div class="spinner spinner--lg"></div>
    </div>

    <!-- Empty -->
    <div v-else-if="filteredRepos.length === 0" class="empty-state">
      <div class="empty-state__title">{{ searchQuery ? '未找到匹配仓库' : '暂无仓库' }}</div>
      <div class="empty-state__desc">{{ searchQuery ? '尝试其他关键词' : '点击右上角新增仓库开始使用' }}</div>
    </div>

    <!-- Repo Cards -->
    <div v-else class="repo-grid">
      <div v-for="repo in filteredRepos" :key="repo.id" class="repo-card card">
        <div class="repo-card__header">
          <div class="repo-card__avatar">
            {{ (repo.name || '?')[0].toUpperCase() }}
          </div>
          <div class="repo-card__info">
            <h3 class="repo-card__name text-truncate">{{ repo.name }}</h3>
            <span class="repo-card__branch badge badge--info">{{ repo.branch || 'main' }}</span>
          </div>
        </div>

        <div class="repo-card__meta">
          <div class="repo-card__row">
            <span class="repo-card__label">URL</span>
            <span class="repo-card__value text-truncate">{{ repo.repo_url || '—' }}</span>
          </div>
          <div class="repo-card__row">
            <span class="repo-card__label">路径</span>
            <span class="repo-card__value text-truncate">{{ repo.local_path || '—' }}</span>
          </div>
          <div v-if="repo.desc" class="repo-card__row">
            <span class="repo-card__label">描述</span>
            <span class="repo-card__value text-truncate">{{ omit(repo.desc, 40) }}</span>
          </div>
        </div>

        <div class="repo-card__actions">
          <button class="btn btn--ghost btn--sm" @click="previewRepo(repo)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
            </svg>
            预览
          </button>
          <button class="btn btn--ghost btn--sm" @click="openEditDialog(repo)">编辑</button>
          <button class="btn btn--ghost btn--sm" style="color: var(--color-danger)" @click="confirmDelete(repo)">删除</button>
        </div>
      </div>
    </div>

    <!-- Edit/Create Dialog -->
    <Teleport to="body">
      <div v-if="dialog" class="dialog-overlay" @click.self="dialog = false">
        <div class="dialog" style="max-width: 520px">
          <div class="dialog__header">
            {{ selectedRepo ? '编辑仓库' : '新增仓库' }}
          </div>
          <div class="dialog__body">
            <label class="form-label">名称</label>
            <input v-model="repoForm.name" class="input" placeholder="仓库名称" :disabled="!!selectedRepo" />

            <label class="form-label">仓库地址</label>
            <input v-model="repoForm.repo_url" class="input" placeholder="https://github.com/user/repo.git" />

            <label class="form-label">分支</label>
            <input v-model="repoForm.branch" class="input" placeholder="main" />

            <label class="form-label">本地路径</label>
            <div class="form-row">
              <input v-model="repoForm.local_path" class="input" placeholder="选择本地目录" :disabled="!!selectedRepo" style="flex: 1" />
              <button v-if="!selectedRepo" class="btn btn--secondary btn--sm" @click="selectLocalPath">选择</button>
            </div>

            <label class="form-label">描述</label>
            <textarea v-model="repoForm.desc" class="input" rows="2" placeholder="仓库描述（可提升AI理解能力）" style="height: auto; resize: vertical"></textarea>
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="dialog = false">取消</button>
            <button class="btn btn--primary btn--sm" @click="saveRepo">{{ selectedRepo ? '保存' : '创建' }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Delete Confirm Dialog -->
    <Teleport to="body">
      <div v-if="deleteDialog" class="dialog-overlay" @click.self="deleteDialog = false">
        <div class="dialog" style="max-width: 400px">
          <div class="dialog__header" style="color: var(--color-danger)">确认删除</div>
          <div class="dialog__body">
            <p>确定要删除仓库 "<strong>{{ repoToDelete?.name }}</strong>"？</p>
            <label class="form-check">
              <input type="checkbox" v-model="deleteLocalDir" />
              <span>同时删除本地仓库目录（不可恢复）</span>
            </label>
            <p v-if="deleteLocalDir && repoToDelete?.local_path" class="form-hint" style="color: var(--color-danger)">
              将删除：{{ repoToDelete.local_path }}
            </p>
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="deleteDialog = false">取消</button>
            <button class="btn btn--danger btn--sm" @click="executeDelete">确认删除</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.repo-page {
  padding: var(--space-5);
}

/* Toolbar */
.toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-5);
  flex-wrap: wrap;
}
.toolbar__search {
  position: relative;
  flex: 1;
  min-width: 200px;
  max-width: 360px;
}
.toolbar__search-icon {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--color-text-tertiary);
  pointer-events: none;
}
.toolbar__search-input {
  padding-left: 32px;
}
.toolbar__actions {
  display: flex;
  gap: var(--space-2);
  margin-left: auto;
}

/* Repo grid */
.repo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: var(--space-4);
}

/* Repo card */
.repo-card {
  padding: var(--space-4);
  transition: border-color var(--duration-normal) var(--ease-out);
}
.repo-card:hover {
  border-color: var(--color-border-strong);
}
.repo-card__header {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.repo-card__avatar {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-md);
  background: var(--color-brand-muted);
  color: var(--color-brand);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: var(--text-md);
  flex-shrink: 0;
}
.repo-card__info {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 1;
  min-width: 0;
}
.repo-card__name {
  font-size: var(--text-md);
  font-weight: 600;
}
.repo-card__meta {
  margin-bottom: var(--space-3);
}
.repo-card__row {
  display: flex;
  gap: var(--space-2);
  padding: 3px 0;
  font-size: var(--text-xs);
}
.repo-card__label {
  color: var(--color-text-tertiary);
  min-width: 28px;
  flex-shrink: 0;
}
.repo-card__value {
  color: var(--color-text-secondary);
  flex: 1;
  min-width: 0;
}
.repo-card__actions {
  display: flex;
  gap: var(--space-2);
  border-top: 1px solid var(--color-divider);
  padding-top: var(--space-3);
}

/* Form helpers */
.form-label {
  display: block;
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-text-secondary);
  margin: var(--space-3) 0 var(--space-1);
}
.form-label:first-child {
  margin-top: 0;
}
.form-row {
  display: flex;
  gap: var(--space-2);
}
.form-check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-3);
  font-size: var(--text-sm);
  cursor: pointer;
}
.form-check input[type="checkbox"] {
  accent-color: var(--color-danger);
}
.form-hint {
  font-size: var(--text-xs);
  margin-top: var(--space-1);
}
</style>
