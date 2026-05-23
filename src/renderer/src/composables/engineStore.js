/**
 * engineStore — 向量引擎配置状态机（纯函数，可在 node:test 下直接跑）。
 *
 * spec-006 T06。
 *
 * 用法：
 *   const store = createEngineStore({ getFmConfig, updateFmConfig, restartFn })
 *   await store.load()                       // 从 server 拉
 *   store.setDraft({ engine: 'zvec' })       // 改 draft
 *   if (store.isDirty()) { ... }             // 计算属性
 *   await store.saveAndRestart()             // PUT + 重启
 *
 * 状态：
 *   current  — 已与 server 对齐的值
 *   draft    — UI 表单临时值
 *   isDirty  — draft ≠ current 任一字段
 *
 * Vue 包装层（useEngineConfig.js）把以上 getter 套上 reactive ref。
 */

import { ENGINE_DEFAULTS, withDefaults, validateConfig } from '../utils/engineDefaults.js'

/**
 * 浅比较 6 字段是否一致。
 */
function equalShallow(a, b) {
  if (!a || !b) return false
  for (const k of Object.keys(ENGINE_DEFAULTS)) {
    if (a[k] !== b[k]) return false
  }
  return true
}

/**
 * @param {Object} deps
 * @param {() => Promise<{data: any}>} deps.getFmConfig
 * @param {(cfg: any) => Promise<any>} deps.updateFmConfig
 * @param {() => Promise<{ok: boolean, phase?: string, error?: string, attempts?: number}>} deps.restartFn
 * @returns {Object} store
 */
export function createEngineStore({ getFmConfig, updateFmConfig, restartFn }) {
  let current = { ...ENGINE_DEFAULTS }
  let draft = { ...ENGINE_DEFAULTS }
  let isRestarting = false
  let serverSnapshot = {} // 上次 load 收到的完整 server config，用于 PUT 时透传未知字段

  const listeners = new Set()
  const notify = () => {
    for (const cb of listeners) {
      try {
        cb()
      } catch {
        /* ignore */
      }
    }
  }

  async function load() {
    const resp = await getFmConfig()
    const serverData = resp?.data || {}
    serverSnapshot = serverData
    const merged = withDefaults(serverData.zvec_config)
    current = merged
    draft = { ...merged }
    notify()
  }

  function setDraft(partial) {
    if (!partial || typeof partial !== 'object') return
    // 只接受 ENGINE_DEFAULTS 白名单字段
    for (const k of Object.keys(ENGINE_DEFAULTS)) {
      if (Object.prototype.hasOwnProperty.call(partial, k)) {
        draft[k] = partial[k]
      }
    }
    notify()
  }

  function rollback() {
    draft = { ...current }
    notify()
  }

  async function saveAndRestart() {
    const validation = validateConfig(draft)
    if (!validation.ok) {
      return { ok: false, errors: validation.errors }
    }

    isRestarting = true
    notify()
    try {
      // PUT：透传 server 原对象的其它字段，仅替换 zvec_config 为 draft
      const putBody = { ...serverSnapshot, zvec_config: { ...draft } }
      await updateFmConfig(putBody)

      // 重启 fm_http
      const restartResult = await restartFn()
      if (!restartResult || restartResult.ok === false) {
        return { ok: false, restart: restartResult }
      }

      // 全链路成功：current = draft
      current = { ...draft }
      // serverSnapshot 也要同步，避免下次 setDraft+save 时拿到旧 snapshot
      serverSnapshot = { ...serverSnapshot, zvec_config: { ...current } }
      return { ok: true, restart: restartResult }
    } catch (err) {
      return { ok: false, error: err?.message || String(err) }
    } finally {
      isRestarting = false
      notify()
    }
  }

  return {
    getCurrent: () => current,
    getDraft: () => draft,
    isDirty: () => !equalShallow(current, draft),
    isRestarting: () => isRestarting,
    load,
    setDraft,
    rollback,
    saveAndRestart,
    // 内部 — 供 Vue 包装层订阅变化
    subscribe: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }
  }
}
