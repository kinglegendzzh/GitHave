/**
 * githaveTokenSync — 把 renderer 端的 GitHave token 同步到 main 进程。
 *
 * spec-005 T16 / T18 / T20 共享 helper。
 *
 * 调用方约定：
 *   - 登录成功 / 协议回调 → syncTokenToMain(token)
 *   - 登出 / token 过期 → clearTokenInMain()
 *   - 应用启动 → restoreTokenAtStartup()
 *
 * 所有方法都 swallow electron 异常，不阻塞 UI 路径。
 */

import { readGithaveLoginData, isTokenValid } from './authHeader.js'

/**
 * 把 token 推到 main 进程（main 内存 + bin/config.yaml::api_token）。
 *
 * @param {string} token
 * @param {{ electron?: { setApiToken: (t: string) => Promise<unknown> } }} [deps]
 * @returns {Promise<boolean>}  是否实际发起了 IPC
 */
export async function syncTokenToMain(token, deps = {}) {
  if (typeof token !== 'string' || !token.trim()) return false
  const electron = deps.electron ?? (typeof window !== 'undefined' ? window.electron : null)
  if (!electron || typeof electron.setApiToken !== 'function') return false
  try {
    await electron.setApiToken(token.trim())
    return true
  } catch (err) {
    // 不抛：UI 路径不应被 IPC 失败阻塞
    if (typeof console !== 'undefined') {
      console.warn('[githaveTokenSync] setApiToken failed:', err?.message || err)
    }
    return false
  }
}

/**
 * 清掉 main 进程的 token（内存 + config.yaml）。
 *
 * @param {{ electron?: { clearApiToken: () => Promise<unknown> } }} [deps]
 * @returns {Promise<boolean>}
 */
export async function clearTokenInMain(deps = {}) {
  const electron = deps.electron ?? (typeof window !== 'undefined' ? window.electron : null)
  if (!electron || typeof electron.clearApiToken !== 'function') return false
  try {
    await electron.clearApiToken()
    return true
  } catch (err) {
    if (typeof console !== 'undefined') {
      console.warn('[githaveTokenSync] clearApiToken failed:', err?.message || err)
    }
    return false
  }
}

/**
 * 应用启动 / 主路由 mounted 时调用：
 *   - 从 localStorage 读 githave_login_data
 *   - 校验有效（token 非空 + expires 未过期）
 *   - 推到 main 进程，确保 fm_http 下次重启能拿到 token
 *
 * 返回值表示是否成功推送，方便调用方做诊断日志。
 *
 * @param {{ electron?, storage? }} [deps]
 * @returns {Promise<boolean>}
 */
export async function restoreTokenAtStartup(deps = {}) {
  const storage =
    deps.storage ??
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null)
  const data = readGithaveLoginData(storage)
  if (!isTokenValid(data)) return false
  return syncTokenToMain(data.token, { electron: deps.electron })
}
