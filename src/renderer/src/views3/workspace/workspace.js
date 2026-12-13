import { reactive } from 'vue'
import { listRepos } from '../../service/api'

export const workspaceKey = Symbol('workspace')

export function serviceHealth(result) {
  const ready = result?.healthy === true
  const state = ready
    ? '已启动'
    : result?.state && result.state !== '已启动'
      ? result.state
      : '服务异常'
  return { ready, state, error: ready ? '' : result?.error || '' }
}

export function createWorkspace() {
  let request = 0
  const workspace = reactive({
    repos: [],
    selectedId: null,
    readingReference: null,
    status: 'waiting',
    index: '',
    get selected() {
      return this.repos.find((repo) => repo.id === this.selectedId) || null
    },
    async refresh() {
      const current = ++request
      if (!workspace.repos.length) workspace.status = 'loading'
      try {
        const { status, data } = await listRepos()
        if (current !== request) return
        if (status !== 200 || !Array.isArray(data)) throw new Error('Unexpected repository list')
        workspace.repos = data
          .filter((repo) => repo && repo.id != null && typeof repo.name === 'string')
          .map(({ id, name, branch, local_path }) => ({
            id: String(id),
            name,
            branch: typeof branch === 'string' ? branch : '',
            path: typeof local_path === 'string' ? local_path : ''
          }))
          .sort((a, b) => Number(b.id) - Number(a.id))
        if (!workspace.selected) workspace.selectedId = workspace.repos[0]?.id ?? null
        workspace.status = 'ready'
      } catch (error) {
        if (current !== request) return
        console.warn('[Workspace] Repository list unavailable', error?.name)
        workspace.status = 'error'
      }
    },
    invalidate() {
      request++
      workspace.readingReference = null
      workspace.status = 'waiting'
      workspace.index = ''
    }
  })
  return workspace
}

export async function readIndexStatus(repo) {
  if (!repo?.path) return 'noPath'
  try {
    const status = await window.electron.checkMemoryFlashStatus(repo.path)
    if (status?.indexing || status?.moduleAnalyzing) return 'indexing'
    if (status?.exists && status?.hasFullIndex) return 'indexed'
    if (status?.exists || status?.hasDb) return 'partial'
    if (status?.exists === false) return 'notIndexed'
  } catch (error) {
    console.warn('[Workspace] Index status unavailable', error?.name)
  }
  return 'unknown'
}

export function workspaceTarget(path, repo) {
  if (path === '/paperclip') {
    const query = { mode: 'canvas', step: 'plan' }
    if (repo?.id) query.repoId = repo.id
    return { path, query }
  }
  if (path === '/repo/local') return { path: '/repo', query: { action: 'local' } }
  if (repo?.path) {
    if (path === '/finder') return { name: 'finder', params: { localPath: repo.path } }
    if (path === '/space') return { name: 'space', params: { localPath: repo.path } }
    if (path === '/module-graphs') return { path, query: { repoPath: repo.path } }
  }
  return path
}
