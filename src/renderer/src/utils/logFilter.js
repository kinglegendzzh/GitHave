/**
 * 日志过滤与高亮工具
 * spec-004 T01。
 *
 * 提供 3 个纯函数 + 时间格式化 helper：
 * - filterLogs：按服务 / level / 全文搜索三维过滤
 * - highlightQuery：substring 关键字 <mark> 高亮（XSS-safe）
 * - formatLogTime：timestamp → 'HH:mm:ss.SSS'
 * - escapeHtml：HTML 实体转义
 *
 * @typedef {Object} LogEntry
 * @property {string} id
 * @property {number} time         timestamp (ms)
 * @property {'info'|'warn'|'error'|'debug'} level
 * @property {string} source       e.g. 'Electron-Core' | 'BotGo-Core' | 'FlashMemory-Core'
 * @property {'system'|'childProcess'} service
 * @property {string} message      主消息（单行）
 * @property {string} [detail]     stack trace / 多行详情
 */

/**
 * 按三维条件过滤日志数组。
 *
 * @param {LogEntry[]} logs
 * @param {Object} opts
 * @param {Set<string>} [opts.services]  空 Set / undefined = 全部
 * @param {Set<string>} [opts.levels]    空 Set / undefined = 全部
 * @param {string} [opts.query]          空字符串 = 不过滤
 * @returns {LogEntry[]}
 */
export function filterLogs(logs, { services, levels, query } = {}) {
  if (!Array.isArray(logs) || !logs.length) return logs || []
  const q = (query || '').trim().toLowerCase()
  const useSvc = services && services.size > 0
  const useLvl = levels && levels.size > 0
  if (!useSvc && !useLvl && !q) return logs

  return logs.filter((log) => {
    if (useSvc && !services.has(log.service)) return false
    if (useLvl && !levels.has(log.level)) return false
    if (q && !logMatchesQuery(log, q)) return false
    return true
  })
}

/**
 * 日志是否匹配查询字符串（substring，跨字段）。
 * 字段：message / source / level / formatted time
 *
 * @param {LogEntry} log
 * @param {string} qLower  已 toLowerCase 的查询
 * @returns {boolean}
 */
function logMatchesQuery(log, qLower) {
  if (log.message && log.message.toLowerCase().includes(qLower)) return true
  if (log.source && log.source.toLowerCase().includes(qLower)) return true
  if (log.level && log.level.includes(qLower)) return true
  if (log.time && formatLogTime(log.time).includes(qLower)) return true
  if (log.detail && log.detail.toLowerCase().includes(qLower)) return true
  return false
}

/**
 * 关键字 substring 高亮。返回 HTML 字符串，所有非匹配文本都已 escape。
 * 用于 v-html，避免 XSS。
 *
 * 仅高亮第一个匹配位置（多次高亮影响性能且视觉混乱，单匹配足够导航）。
 *
 * @param {string} text
 * @param {string} query
 * @returns {string} HTML
 */
export function highlightQuery(text, query) {
  const safeText = escapeHtml(String(text ?? ''))
  if (!query) return safeText
  const q = String(query).trim()
  if (!q) return safeText
  const idx = safeText.toLowerCase().indexOf(q.toLowerCase())
  if (idx < 0) return safeText
  const head = safeText.slice(0, idx)
  const hit = safeText.slice(idx, idx + q.length)
  const tail = safeText.slice(idx + q.length)
  return `${head}<mark class="gh-log-hl">${hit}</mark>${tail}`
}

/**
 * timestamp → 'HH:mm:ss.SSS'
 *
 * @param {number|Date} ts
 * @returns {string}
 */
export function formatLogTime(ts) {
  if (!ts) return ''
  const d = ts instanceof Date ? ts : new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  const ms = String(d.getMilliseconds()).padStart(3, '0')
  return `${hh}:${mm}:${ss}.${ms}`
}

/**
 * HTML 实体转义（防 XSS）
 *
 * @param {string} s
 * @returns {string}
 */
export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 推入新日志并保持 FIFO 上限。
 * 原地修改 logs 数组（性能 > immutable）。
 *
 * @param {LogEntry[]} logs       现有日志（直接 mutate）
 * @param {LogEntry} entry        新日志
 * @param {number} maxLogs        上限
 * @returns {LogEntry[]}          同一引用
 */
export function pushLogFifo(logs, entry, maxLogs = 5000) {
  logs.push(entry)
  if (logs.length > maxLogs) {
    // 一次性多删（极端高吞吐场景可能 push 多次后才裁剪）
    logs.splice(0, logs.length - maxLogs)
  }
  return logs
}
