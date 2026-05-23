/**
 * configAuthMerge — config PUT 回填鉴权字段守卫
 *
 * spec-005 T22。
 *
 * 现状：renderer 的 updateConfig / updateFmConfig 是整对象 PUT，本地表单
 * 若没声明顶层 `api_token` 等字段就会把后端已写入的 token 抹平为 undefined。
 *
 * 解决：在 PUT 之前，把后端最新值"补"到 caller 提供的 data 上。
 *   - 仅补 4 个鉴权相关字段：api_token / api_url / api_model / api_url_simple
 *   - caller 显式给定的值（包括 '' 之外的）优先
 *   - '' 视作"我没填"（因为大多数表单 schema 默认 string ''）
 *
 * 纯函数，便于 node:test 单元测试。
 */

export const AUTH_FIELD_WHITELIST = Object.freeze([
  'api_token',
  'api_url',
  'api_model',
  'api_url_simple'
])

/**
 * 把 server 中的鉴权字段叠加到 local 上。
 * caller 显式给定（非 undefined 且非 ''）的字段不会被覆盖。
 *
 * @template T
 * @param {T} local        要 PUT 的对象
 * @param {object} server  GET 回来的服务器当前对象
 * @returns {T}            合并后的新对象（不修改入参）
 */
export function mergeAuthFields(local, server) {
  const base = local && typeof local === 'object' ? { ...local } : {}
  if (!server || typeof server !== 'object') return base

  for (const key of AUTH_FIELD_WHITELIST) {
    const localVal = base[key]
    const localExplicit = typeof localVal !== 'undefined' && localVal !== ''
    if (localExplicit) continue
    if (Object.prototype.hasOwnProperty.call(server, key)) {
      base[key] = server[key]
    }
  }
  return base
}
