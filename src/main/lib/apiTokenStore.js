/**
 * apiTokenStore — main 进程内 GitHave API token 状态机。
 *
 * spec-005 T04。
 *
 * 职责：
 *   1. 内存持有当前登录 token（供 spawn fm_http 时注入 env.API_TOKEN）
 *   2. 订阅式通知（IPC / spawn 链路在 token 变化时拿到新值）
 *   3. 把 token 持久化到 bin/config.yaml::api_token 字段（顶层），作为
 *      fm_http 启动时 cfg.ApiToken 兜底
 *
 * 所有写文件操作都是 best-effort：失败时只记 warn，不抛，确保不会因为
 * 配置文件不可写就把渲染层登录流程卡死。
 *
 * 安全：
 *   - 不在 console / winston 打 token 全值，只打长度
 *   - 写 yaml 用最小侵入的行级正则（不破坏其它字段顺序与注释）
 *
 * 测试：tests/unit/apiTokenStore.test.mjs
 */

import { readFile, writeFile } from 'node:fs/promises'

/**
 * 创建一个 token store 实例。
 * @returns {{ get: () => string, set: (v: string|null|undefined) => void, has: () => boolean, clear: () => void, subscribe: (cb: (v: string) => void) => () => void }}
 */
export function createTokenStore() {
  let current = ''
  const subs = new Set()

  function notify(v) {
    for (const cb of subs) {
      try {
        cb(v)
      } catch {
        /* ignore subscriber errors */
      }
    }
  }

  return {
    get: () => current,
    has: () => current.length > 0,
    set(v) {
      const next = typeof v === 'string' ? v.trim() : ''
      if (next === current) return
      current = next
      notify(current)
    },
    clear() {
      if (current === '') return
      current = ''
      notify(current)
    },
    subscribe(cb) {
      subs.add(cb)
      return () => subs.delete(cb)
    }
  }
}

/**
 * 判断字符串"看起来像"一个 JWT（不验证签名，仅形状）。
 * 用于日志侧的轻量校验，避免把非 token 字段误打长度日志。
 *
 * @param {unknown} s
 * @returns {boolean}
 */
export function isLikelyJwt(s) {
  if (typeof s !== 'string') return false
  const parts = s.split('.')
  if (parts.length !== 3) return false
  return parts.every((p) => p.length > 0 && /^[A-Za-z0-9_-]+$/.test(p))
}

/**
 * 把指定 yaml 文件顶层的 `api_token` 字段改写为新值（带双引号）。
 * 如果文件里不存在 `api_token` 行，则在文件开头插入一行。
 *
 * 仅做行级正则替换，不解析整个 yaml，避免引入新依赖、并保留注释 / 顺序。
 *
 * @param {string} filePath  绝对路径
 * @param {string} newValue  新 token，空字符串则把字段置空
 * @returns {Promise<{ ok: boolean, action: 'replaced'|'inserted'|'noop', error?: string }>}
 */
export async function patchYamlApiToken(filePath, newValue) {
  const safe = typeof newValue === 'string' ? newValue : ''
  let src
  try {
    src = await readFile(filePath, 'utf-8')
  } catch (err) {
    return { ok: false, action: 'noop', error: `read failed: ${err.message}` }
  }

  // 匹配顶层（行首无缩进）的 api_token: ... 行
  const lineRe = /^api_token\s*:\s*.*$/m
  const replacement = `api_token: "${safe}"`

  let next
  let action
  if (lineRe.test(src)) {
    next = src.replace(lineRe, replacement)
    action = 'replaced'
  } else {
    next = `${replacement}\n${src}`
    action = 'inserted'
  }

  if (next === src) {
    return { ok: true, action: 'noop' }
  }

  try {
    await writeFile(filePath, next, 'utf-8')
    return { ok: true, action }
  } catch (err) {
    return { ok: false, action, error: `write failed: ${err.message}` }
  }
}

/**
 * 格式化 token 用于日志（脱敏）。
 * 仅打印长度与首末 4 字节摘要，便于排查"是否拿到 token"但不泄露全值。
 *
 * @param {string} token
 * @returns {string}
 */
export function describeToken(token) {
  if (!token) return '<empty>'
  if (token.length <= 8) return `<len=${token.length}>`
  return `<len=${token.length}, head=${token.slice(0, 4)}…, tail=…${token.slice(-4)}>`
}
