/**
 * API service layer for GitHave Light
 *
 * Communicates with Go backend services via HTTP:
 * - app binary: http://127.0.0.1:19151 (core service)
 * - fm_http binary: http://127.0.0.1:5532 (index service)
 */

const APP_BASE = 'http://127.0.0.1:19151'
const FM_BASE = 'http://127.0.0.1:5532/api'
const FM_CONFIG_BASE = 'http://127.0.0.1:5532/c'

// Simple fetch wrapper with timeout
async function request(baseUrl, path, options = {}) {
  const { method = 'GET', data, timeout = 15000, params } = options

  const url = new URL(path, baseUrl)
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)

  try {
    const fetchOptions = {
      method,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
    }
    if (data && method !== 'GET') {
      fetchOptions.body = JSON.stringify(data)
    }

    const res = await fetch(url.toString(), fetchOptions)
    const json = await res.json().catch(() => null)

    return { status: res.status, data: json, ok: res.ok }
  } catch (err) {
    if (err.name === 'AbortError') {
      console.error(`[API] Request timeout: ${path}`)
      throw new Error(`Request timeout: ${path}`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// --- App Service (port 19151) ---

export function listRepos() {
  return request(APP_BASE, '/repos/list')
}

export function getRepo(id) {
  return request(APP_BASE, `/repos/${id}`)
}

export function createRepo(data) {
  return request(APP_BASE, '/repos/create', { method: 'POST', data })
}

export function updateRepo(id, data) {
  return request(APP_BASE, `/repos/${id}`, { method: 'PUT', data })
}

export function deleteRepo(id) {
  return request(APP_BASE, `/repos/${id}`, { method: 'DELETE' })
}

export function pullRepo(data) {
  return request(APP_BASE, '/repos/pull', { method: 'POST', data, timeout: 6 * 3600000 })
}

export function cloneRepo(data) {
  return request(APP_BASE, '/repos/clone', { method: 'POST', data, timeout: 6 * 3600000 })
}

export function listBranches(repoId) {
  return request(APP_BASE, `/repos/${repoId}/branches`)
}

export function switchBranch(repoId, branch) {
  return request(APP_BASE, `/repos/${repoId}/switch-branch`, {
    method: 'POST',
    data: { branch },
  })
}

export function searchCode(data) {
  return request(APP_BASE, '/search', { method: 'POST', data, timeout: 120000 })
}

export function getModelConfigs() {
  return request(APP_BASE, '/config/models')
}

export function updateModelConfig(data) {
  return request(APP_BASE, '/config/models', { method: 'PUT', data })
}

// --- FlashMemory HTTP Service (port 5532) ---

export function fmScan(data) {
  return request(FM_BASE, '/scan', { method: 'POST', data, timeout: 6 * 3600000 })
}

export function fmStatus(repoPath) {
  return request(FM_BASE, '/status', { params: { path: repoPath } })
}

export function fmSearch(data) {
  return request(FM_BASE, '/search', { method: 'POST', data, timeout: 120000 })
}

export function refreshIndex(repoPath) {
  return request(FM_BASE, '/refresh', { method: 'POST', data: { path: repoPath } })
}

export function fmGetConfig() {
  return request(FM_CONFIG_BASE, '/get')
}

export function fmSetConfig(data) {
  return request(FM_CONFIG_BASE, '/set', { method: 'POST', data })
}

// --- Utility ---

export function toUnixPath(p) {
  return p.replace(/\\/g, '/')
}

export function omit(str, limit = 30) {
  if (!str) return ''
  return str.length > limit ? str.substring(0, limit) + '...' : str
}
