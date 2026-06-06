/**
 * 前端日志条目的「服务来源」与「等级」归一化。
 *
 * 主进程已经通过 src/main/utils/logLevel 做了一轮 normalize；这里是前端镜像，
 * 用于：
 *   - 兜底历史日志条目（旧版本可能携带 'system' / 'fm_http' / 'app' 等原始字段）
 *   - LogConsole 三档 chip 过滤 (electron / fm / botgo) 的稳定 key 映射
 *   - 在 IPC payload 里 level / type 字段命名不一致时收口到统一枚举
 *
 * 这些都是纯函数，独立可测；改了之后两侧（前端 / 主进程映射规则）需要保持兼容。
 */

const SERVICE_KEYS = Object.freeze(['electron', 'fm', 'botgo'])
const LEVEL_KEYS = Object.freeze(['info', 'warn', 'error', 'debug', 'success'])

/**
 * 把任意来源字符串归一化成 chip key。
 *
 *   ''           → 'electron'   （兜底，对应主进程 winston）
 *   'fm_http'    → 'fm'
 *   'fm'         → 'fm'
 *   'bot'        → 'botgo'
 *   'botgo'      → 'botgo'
 *   'app'        → 'electron'   （Electron 内嵌的 app 二进制）
 *   'electron-core' → 'electron'
 *   'system'     → 'electron'   （兼容 v1 winston serviceName）
 *   'electron'   → 'electron'
 *   其他          → 原值 toLowerCase
 *
 * @param {string} raw
 * @returns {'electron'|'fm'|'botgo'|string}
 */
export function mapServiceKey(raw) {
  if (!raw) return 'electron'
  const t = String(raw).toLowerCase()
  if (t.startsWith('fm')) return 'fm'
  if (t.startsWith('bot')) return 'botgo'
  if (t === 'app' || t === 'electron-core' || t === 'system' || t === 'electron') {
    return 'electron'
  }
  return t
}

/**
 * 等级字符串 → 枚举 normalize。
 *   含 'err'        → 'error'
 *   含 'warn'       → 'warn'
 *   含 'debug'      → 'debug'
 *   含 'success' / 等于 'ok' → 'success'
 *   其他 / 空        → 'info'
 *
 * @param {string} raw
 * @returns {'info'|'warn'|'error'|'debug'|'success'}
 */
export function normalizeLevel(raw) {
  if (!raw) return 'info'
  const s = String(raw).toLowerCase()
  if (s.includes('err')) return 'error'
  if (s.includes('warn')) return 'warn'
  if (s.includes('debug')) return 'debug'
  if (s.includes('success') || s === 'ok') return 'success'
  return 'info'
}

export const _internals = { SERVICE_KEYS, LEVEL_KEYS }
