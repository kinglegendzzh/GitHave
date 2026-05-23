/**
 * authHeader — renderer 端 GitHave API token 读取 helper。
 *
 * spec-005 T12。
 *
 * 用于 axios 拦截器 / 启动期 token 还原 / 401 处理。
 *
 * 纯函数 + 显式依赖注入（storage 参数），便于在 node 环境下做单元测试，
 * 不依赖 window.localStorage 全局。
 */

export const GITHAVE_LOGIN_KEY = 'githave_login_data'

/**
 * 把 token 包装为 `Bearer <token>` 字符串；空 / 非法返回 ''。
 *
 * @param {unknown} token
 * @returns {string}
 */
export function bearerOrEmpty(token) {
  if (typeof token !== 'string') return ''
  const t = token.trim()
  if (!t) return ''
  return `Bearer ${t}`
}

/**
 * 判断 login data 是否有效（token 非空 + expires 在未来）。
 *
 * @param {{ token?: string, expires?: number } | null | undefined} loginData
 * @returns {boolean}
 */
export function isTokenValid(loginData) {
  if (!loginData || typeof loginData !== 'object') return false
  const { token, expires } = loginData
  if (typeof token !== 'string' || !token.trim()) return false
  if (typeof expires !== 'number' || expires <= 0) return false
  return expires > Date.now()
}

/**
 * 从 storage 读取 githave_login_data。storage 默认走 window.localStorage，
 * 测试时可注入 mock。
 *
 * @param {Storage | { getItem: (k: string) => string|null }} [storage]
 * @returns {{ token: string, expires: number } | null}
 */
export function readGithaveLoginData(storage) {
  const s =
    storage ||
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null)
  if (!s) return null
  try {
    const raw = s.getItem(GITHAVE_LOGIN_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * 便捷封装：从 localStorage 读 token，若有效返回 `Bearer ...`，否则 ''.
 *
 * @param {Storage} [storage]
 * @returns {string}
 */
export function readBearerOrEmpty(storage) {
  const data = readGithaveLoginData(storage)
  if (!isTokenValid(data)) return ''
  return bearerOrEmpty(data.token)
}
