/**
 * engineDefaults — 向量引擎配置默认值 + 校验纯函数。
 *
 * spec-006 T02。
 *
 * 与 flashmemory config/config.go:199-208 的 ZvecConfig 字段一一对应。
 * GitHave 端只暴露 6 个字段，engine 限制为 faiss / zvec（不含 memory）。
 *
 * 全部为纯函数 / 不可变常量，便于 node:test 单元测试。
 */

// ── 默认值 ─────────────────────────────────────────────

export const ENGINE_DEFAULTS = Object.freeze({
  engine: 'faiss',
  dimension: 384,
  metric_type: 'cosine',
  python_path: 'python3',
  query_threads: 4,
  optimize_on_build: false
})

export const ENGINE_WHITELIST = Object.freeze(['faiss', 'zvec'])
export const METRIC_WHITELIST = Object.freeze(['cosine', 'l2', 'ip'])

// ── 重启编排时间常量（单位 ms）─────────────────────────

export const RESTART_DRAIN_MS = 1500 // stop 之后等端口释放
export const RESTART_HEALTH_TIMEOUT_MS = 30000 // 健康检查总超时
export const RESTART_POLL_INTERVAL_MS = 1000 // 健康检查间隔

// ── 单字段校验 ─────────────────────────────────────────

function ok() {
  return { ok: true }
}
function err(msg) {
  return { ok: false, error: msg }
}

export function validateEngine(v) {
  if (typeof v !== 'string') return err('engine must be string')
  if (!ENGINE_WHITELIST.includes(v)) return err(`engine must be one of ${ENGINE_WHITELIST.join('/')}`)
  return ok()
}

export function validateDimension(v) {
  if (typeof v !== 'number' || !Number.isInteger(v)) return err('dimension must be integer')
  if (v < 1 || v > 8192) return err('dimension out of range [1, 8192]')
  return ok()
}

export function validateMetricType(v) {
  if (typeof v !== 'string') return err('metric_type must be string')
  if (!METRIC_WHITELIST.includes(v)) return err(`metric_type must be one of ${METRIC_WHITELIST.join('/')}`)
  return ok()
}

export function validatePythonPath(v) {
  if (typeof v !== 'string') return err('python_path must be string (empty allowed)')
  if (v.length >= 1024) return err('python_path too long (>= 1024 chars)')
  return ok()
}

export function validateThreads(v) {
  if (typeof v !== 'number' || !Number.isInteger(v)) return err('query_threads must be integer')
  if (v < 1 || v > 32) return err('query_threads out of range [1, 32]')
  return ok()
}

function validateOptimizeOnBuild(v) {
  if (typeof v !== 'boolean') return err('optimize_on_build must be boolean')
  return ok()
}

// ── 聚合校验 ───────────────────────────────────────────

/**
 * 校验整份 engine config。返回 { ok, errors: { field: msg } }
 *
 * @param {object} cfg
 * @returns {{ ok: boolean, errors: Record<string, string> }}
 */
export function validateConfig(cfg) {
  const errors = {}
  const c = cfg || {}
  const checks = [
    ['engine', validateEngine(c.engine)],
    ['dimension', validateDimension(c.dimension)],
    ['metric_type', validateMetricType(c.metric_type)],
    ['python_path', validatePythonPath(c.python_path)],
    ['query_threads', validateThreads(c.query_threads)],
    ['optimize_on_build', validateOptimizeOnBuild(c.optimize_on_build)]
  ]
  for (const [k, r] of checks) {
    if (!r.ok) errors[k] = r.error
  }
  return { ok: Object.keys(errors).length === 0, errors }
}

/**
 * 把任意输入对象补齐到 6 字段，缺失字段走 ENGINE_DEFAULTS；
 * 多余字段（不在白名单）被丢弃。
 *
 * 用于：
 *   - getFmConfig 后初始化 store（兼容老 yaml 只有部分字段）
 *   - PUT 前确保 zvec_config 形状一致
 *
 * @param {object|null|undefined} input
 * @returns {object}  6 字段对象
 */
export function withDefaults(input) {
  const src = input && typeof input === 'object' ? input : {}
  const out = {}
  for (const key of Object.keys(ENGINE_DEFAULTS)) {
    out[key] = Object.prototype.hasOwnProperty.call(src, key) ? src[key] : ENGINE_DEFAULTS[key]
  }
  return out
}
