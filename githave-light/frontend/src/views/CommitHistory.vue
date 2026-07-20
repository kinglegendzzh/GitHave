<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { listRepos, listBranches, omit } from '@/service/api'

// --- State ---
const repos = ref([])
const commits = ref([])
const loading = ref(false)
const branchOptions = ref([])
const showDetail = ref(false)
const selectedCommit = ref(null)

const filter = reactive({
  repoID: null,
  branch: '',
  start: '',
  end: '',
  author: '',
  page: 1,
  pageSize: 20,
})

// --- Computed ---
const selectedRepo = computed(() => repos.value.find(r => r.id === filter.repoID))

// --- Methods ---
async function fetchRepos() {
  try {
    const res = await listRepos()
    if (res.ok && Array.isArray(res.data)) {
      repos.value = res.data.sort((a, b) => b.id - a.id)
    }
  } catch (e) {
    console.error('[CommitHistory] Failed to fetch repos:', e)
  }
}

async function onRepoChange() {
  if (!filter.repoID) return
  branchOptions.value = []
  try {
    const res = await listBranches(filter.repoID)
    if (res.ok && res.data?.data) {
      branchOptions.value = res.data.data
      filter.branch = branchOptions.value[0] || ''
    }
  } catch (e) {
    console.error('[CommitHistory] Failed to load branches:', e)
  }
}

async function onSearch() {
  if (!filter.repoID) return
  loading.value = true
  try {
    const params = new URLSearchParams()
    params.set('page', filter.page)
    params.set('page_size', filter.pageSize)
    if (filter.branch) params.set('branch', filter.branch)
    if (filter.start) params.set('start', filter.start)
    if (filter.end) params.set('end', filter.end)
    if (filter.author) params.set('author', filter.author)

    const res = await fetch(`http://127.0.0.1:19151/repos/${filter.repoID}/commits?${params}`)
    const data = await res.json()
    commits.value = Array.isArray(data) ? data : (data?.data || [])
  } catch (e) {
    console.error('[CommitHistory] Failed to search commits:', e)
    commits.value = []
  } finally {
    loading.value = false
  }
}

function resetFilter() {
  Object.assign(filter, { branch: '', start: '', end: '', author: '', page: 1 })
  commits.value = []
}

function viewCommit(commit) {
  selectedCommit.value = commit
  showDetail.value = true
}

function formatDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

onMounted(fetchRepos)
</script>

<template>
  <div class="commit-page">
    <!-- Filter bar -->
    <div class="card" style="margin-bottom: var(--space-4)">
      <div class="card__body">
        <div class="filter-grid">
          <div class="filter-field">
            <label class="filter-label">仓库</label>
            <select class="input" v-model="filter.repoID" @change="onRepoChange">
              <option :value="null" disabled>选择仓库</option>
              <option v-for="r in repos" :key="r.id" :value="r.id">{{ r.name }}/{{ r.branch }}</option>
            </select>
          </div>
          <div class="filter-field">
            <label class="filter-label">分支</label>
            <select class="input" v-model="filter.branch">
              <option value="">全部</option>
              <option v-for="b in branchOptions" :key="b" :value="b">{{ b }}</option>
            </select>
          </div>
          <div class="filter-field">
            <label class="filter-label">开始时间</label>
            <input class="input" type="datetime-local" v-model="filter.start" />
          </div>
          <div class="filter-field">
            <label class="filter-label">结束时间</label>
            <input class="input" type="datetime-local" v-model="filter.end" />
          </div>
          <div class="filter-field">
            <label class="filter-label">作者</label>
            <input class="input" v-model="filter.author" placeholder="git author" />
          </div>
          <div class="filter-actions">
            <button class="btn btn--primary btn--sm" :disabled="!filter.repoID" @click="onSearch">搜索</button>
            <button class="btn btn--secondary btn--sm" @click="resetFilter">重置</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="empty-state"><div class="spinner"></div></div>

    <!-- Commits list -->
    <div v-else-if="commits.length > 0" class="commit-list">
      <div v-for="(c, i) in commits" :key="i" class="commit-item" @click="viewCommit(c)">
        <div class="commit-item__dot"></div>
        <div class="commit-item__body">
          <div class="commit-item__head">
            <span class="commit-item__msg text-truncate">{{ c.message || c.msg }}</span>
            <span class="commit-item__hash">{{ (c.hash || c.sha || '').slice(0, 7) }}</span>
          </div>
          <div class="commit-item__meta">
            <span>{{ c.author || c.author_name }}</span>
            <span>{{ formatDate(c.date || c.author_date) }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="!loading && filter.repoID" class="empty-state" style="padding: var(--space-12)">
      <div class="empty-state__title">暂无提交记录</div>
      <div class="empty-state__desc">选择仓库和分支后点击搜索</div>
    </div>

    <!-- Detail dialog -->
    <Teleport to="body">
      <div v-if="showDetail && selectedCommit" class="dialog-overlay" @click.self="showDetail = false">
        <div class="dialog" style="max-width: 560px">
          <div class="dialog__header">提交详情</div>
          <div class="dialog__body">
            <div class="detail-row"><span class="detail-label">消息</span><span>{{ selectedCommit.message || selectedCommit.msg }}</span></div>
            <div class="detail-row"><span class="detail-label">SHA</span><code class="detail-code-inline">{{ selectedCommit.hash || selectedCommit.sha }}</code></div>
            <div class="detail-row"><span class="detail-label">作者</span><span>{{ selectedCommit.author || selectedCommit.author_name }}</span></div>
            <div class="detail-row"><span class="detail-label">日期</span><span>{{ new Date(selectedCommit.date || selectedCommit.author_date).toLocaleString('zh-CN') }}</span></div>
            <div v-if="selectedCommit.files" style="margin-top: var(--space-3)">
              <span class="detail-label">变更文件</span>
              <div v-for="f in selectedCommit.files" :key="f" class="detail-file">{{ f }}</div>
            </div>
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="showDetail = false">关闭</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.commit-page { padding: var(--space-5); }

.filter-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-3); align-items: end; }
.filter-field { display: flex; flex-direction: column; gap: 4px; }
.filter-label { font-size: var(--text-xs); font-weight: 500; color: var(--color-text-secondary); }
.filter-actions { display: flex; gap: var(--space-2); align-items: end; }

.commit-list { padding-left: var(--space-5); position: relative; }
.commit-list::before { content: ''; position: absolute; left: 19px; top: 0; bottom: 0; width: 2px; background: var(--color-divider); }

.commit-item {
  display: flex; gap: var(--space-3); padding: var(--space-3) 0;
  cursor: pointer; position: relative;
}
.commit-item:hover .commit-item__body { background: var(--color-bg-hover); }
.commit-item__dot {
  width: 10px; height: 10px; border-radius: 50%;
  background: var(--color-brand); flex-shrink: 0;
  margin-top: 6px; position: relative; z-index: 1;
  box-shadow: 0 0 0 3px var(--color-bg-base);
}
.commit-item__body {
  flex: 1; min-width: 0; padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md); transition: background var(--duration-fast);
}
.commit-item__head { display: flex; justify-content: space-between; gap: var(--space-2); align-items: baseline; }
.commit-item__msg { font-size: var(--text-sm); font-weight: 500; flex: 1; min-width: 0; }
.commit-item__hash { font-size: var(--text-xs); font-family: var(--font-mono); color: var(--color-brand); flex-shrink: 0; }
.commit-item__meta { font-size: var(--text-xs); color: var(--color-text-tertiary); display: flex; gap: var(--space-3); margin-top: 2px; }

.detail-row { display: flex; gap: var(--space-3); padding: var(--space-2) 0; font-size: var(--text-sm); border-bottom: 1px solid var(--color-divider); }
.detail-label { color: var(--color-text-tertiary); min-width: 48px; flex-shrink: 0; font-size: var(--text-xs); font-weight: 500; }
.detail-code-inline { font-family: var(--font-mono); font-size: var(--text-xs); background: var(--color-bg-elevated); padding: 1px 4px; border-radius: var(--radius-sm); }
.detail-file { font-size: var(--text-xs); font-family: var(--font-mono); padding: 2px 0; color: var(--color-text-secondary); }
</style>
