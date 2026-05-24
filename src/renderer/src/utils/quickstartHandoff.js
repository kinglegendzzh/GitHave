/**
 * QuickStartHandoff —— 首屏「快速开始 Hub」与下游页面（/repo /space）之间的 handoff 协议。
 *
 * 设计目标：所有纯逻辑（URL 校验、payload 序列化、过期判定、路径解析）
 * 全部下沉到这里，让 QuickStartTimeline.vue / CodeRepoManagement.vue / SpaceLensV2.vue
 * 只剩 Vue 层粘合代码，从而：
 *   1) 可独立单元测试（vitest 直接调，不需挂 Vue / Electron）
 *   2) 三个调用方共享同一份协议，避免字段不对齐
 *
 * 协议字段：
 *   - kind:  'local' | 'url'
 *   - path:  本地绝对路径（kind === 'local' 时）
 *   - url:   Git 远程 URL（kind === 'url' 时）
 *   - mode:  'quick' | 'community' | 'full'  —— 用户选择的索引速度
 *   - ts:    Date.now() 时间戳，用于过期保护
 */

const STORAGE_KEY = 'githave_quickstart_handoff'
const DEFAULT_TTL_MS = 5 * 60 * 1000 // 5 分钟

// Git URL 形态：https://... | http://... | git@host:... | ssh://...
const HTTP_GIT_RE = /^https?:\/\/[^\s]+$/i
const SSH_GIT_RE = /^git@[^\s:]+:[^\s]+/i
const SSH_PROTO_RE = /^ssh:\/\/[^\s]+/i

/** 判断一段字符串是不是合法的 Git URL（含 HTTP / SSH / git@ 三种） */
export function isGitUrl(s) {
  const t = String(s || '').trim()
  if (!t) return false
  return HTTP_GIT_RE.test(t) || SSH_GIT_RE.test(t) || SSH_PROTO_RE.test(t)
}

/** 从 Git URL 提取仓库名（去掉 .git 后缀，取最后一段） */
export function extractRepoName(url) {
  const t = String(url || '').trim()
  if (!t) return ''
  // 去掉 .git 后缀
  const noGit = t.replace(/\.git\/?$/, '')
  // 取最后一段（兼容 https://github.com/a/b 和 git@github.com:a/b）
  const lastSlash = noGit.lastIndexOf('/')
  const lastColon = noGit.lastIndexOf(':')
  const cut = Math.max(lastSlash, lastColon)
  if (cut < 0) return noGit
  return noGit.slice(cut + 1)
}

/** 从本地绝对路径提取目录名（跨平台：兼容 / 与 \） */
export function extractDirName(localPath) {
  const t = String(localPath || '').trim()
  if (!t) return ''
  const segs = t.split(/[\\/]/).filter(Boolean)
  return segs[segs.length - 1] || ''
}

/** 构造 handoff payload（不做校验，由调用方先 isValidHandoffInput 过一遍） */
export function buildHandoff({ localPath = '', urlInput = '', mode = 'quick' } = {}) {
  const kind = localPath ? 'local' : urlInput ? 'url' : null
  if (!kind) return null
  return {
    kind,
    path: kind === 'local' ? String(localPath) : '',
    url: kind === 'url' ? String(urlInput).trim() : '',
    mode: normalizeMode(mode),
    ts: Date.now()
  }
}

/** 把 mode 规范到合法值 */
export function normalizeMode(mode) {
  const m = String(mode || '').toLowerCase()
  if (m === 'full' || m === 'community' || m === 'quick') return m
  return 'quick'
}

/** 输入是否足以构造 handoff（至少有一条合法的来源） */
export function isValidHandoffInput({ localPath = '', urlInput = '' } = {}) {
  if (localPath && String(localPath).trim()) return true
  if (urlInput && isGitUrl(urlInput)) return true
  return false
}

/** payload 是否已过期 */
export function isHandoffExpired(payload, now = Date.now(), ttl = DEFAULT_TTL_MS) {
  if (!payload || typeof payload !== 'object') return true
  if (typeof payload.ts !== 'number') return false // 没 ts 视为不过期（向后兼容）
  return now - payload.ts > ttl
}

/** payload 是否结构完整可消费 */
export function isHandoffShapeValid(payload) {
  if (!payload || typeof payload !== 'object') return false
  if (payload.kind === 'local') return !!payload.path && typeof payload.path === 'string'
  if (payload.kind === 'url') return !!payload.url && isGitUrl(payload.url)
  return false
}

/** 写入 sessionStorage（自动处理 storage 不可用） */
export function writeHandoff(payload, storage) {
  const s = storage || _getStorage()
  if (!s) return false
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

/**
 * 读 + 删 + 校验，一步走。
 * 返回 { payload, reason } —— payload 为 null 时 reason 说明原因，便于调用方记日志/降级
 */
export function readAndConsumeHandoff({ storage, now = Date.now(), ttl = DEFAULT_TTL_MS } = {}) {
  const s = storage || _getStorage()
  if (!s) return { payload: null, reason: 'no-storage' }
  let raw = null
  try {
    raw = s.getItem(STORAGE_KEY)
  } catch {
    return { payload: null, reason: 'read-failed' }
  }
  if (!raw) return { payload: null, reason: 'empty' }
  // 无论后续解析是否成功，都立即删除，避免下一次错误命中
  try {
    s.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
  let parsed = null
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { payload: null, reason: 'json-error' }
  }
  if (!isHandoffShapeValid(parsed)) return { payload: null, reason: 'shape-invalid' }
  if (isHandoffExpired(parsed, now, ttl)) return { payload: null, reason: 'expired' }
  return { payload: parsed, reason: 'ok' }
}

function _getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

// 测试钩子：把内部常量暴露给单元测试
export const _internals = { STORAGE_KEY, DEFAULT_TTL_MS, HTTP_GIT_RE, SSH_GIT_RE, SSH_PROTO_RE }
