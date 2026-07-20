/**
 * useEngineConfig — Vue 组合式 API 包装层。
 *
 * spec-006 T06。
 *
 * 单例模式（模块级 store + 模块级 reactive state），所有组件 / api.js
 * 共享同一份配置。
 *
 * 内部把 createEngineStore 的 getter 结果同步到一组 ref，订阅 store
 * 变化时刷新。组件可直接读 ref / 调 setDraft 等方法。
 *
 * 测试用例不直接覆盖此文件（它依赖 Vue runtime 与 window.electron）；
 * 纯逻辑由 createEngineStore 在 tests/unit/engineStore.test.mjs 验证。
 */

import { ref, computed, readonly } from 'vue'
import { fm_config } from '../service/api'
import { createEngineStore } from './engineStore.js'
import { restartFmHttp, PHASES } from './restartFmHttp.js'
import { ENGINE_DEFAULTS } from '../utils/engineDefaults.js'

// ── 模块级单例（仅初始化一次） ──────────────────────────

let _store = null
let _state = null

function ensureStore() {
  if (_store) return _store

  // axios helpers（与 service/api.js 的 getFmConfig/updateFmConfig 等价，
  // 但避免循环引用，这里直接用 fm_config 实例）
  const getFmConfigDirect = () => fm_config.get('/config')
  const updateFmConfigDirect = (data) => fm_config.put('/config', data)

  // 重启编排：绑定 window.electron 的 IPC
  const restartFn = async () => {
    if (typeof window === 'undefined' || !window.electron) {
      return { ok: false, phase: PHASES.start, attempts: 0, error: 'window.electron unavailable' }
    }
    const electron = window.electron

    // configPath 取自现有 IPC（fmConfig 已暴露 configPath）
    let configPath = ''
    try {
      const r = await electron.fmConfig?.()
      configPath = r?.configPath || ''
    } catch {
      /* fall through with empty configPath */
    }

    return restartFmHttp({
      stopFn: () => electron.stopFmHttp(),
      startFn: () => electron.startFmHttp(configPath),
      healthFn: async () => {
        try {
          const h = await electron.checkFmHttpHealth()
          return { healthy: h?.healthy === true || h?.ok === true }
        } catch {
          return { healthy: false }
        }
      },
      sleepFn: (ms) => new Promise((r) => setTimeout(r, ms)),
      now: () => Date.now()
    })
  }

  _store = createEngineStore({
    getFmConfig: getFmConfigDirect,
    updateFmConfig: updateFmConfigDirect,
    restartFn
  })

  // ── reactive 镜像 ──
  _state = {
    current: ref({ ...ENGINE_DEFAULTS }),
    draft: ref({ ...ENGINE_DEFAULTS }),
    isRestarting: ref(false)
  }

  // 每次 store 变化时刷新 ref
  const syncFromStore = () => {
    _state.current.value = { ..._store.getCurrent() }
    _state.draft.value = { ..._store.getDraft() }
    _state.isRestarting.value = _store.isRestarting()
  }
  _store.subscribe(syncFromStore)
  syncFromStore()

  return _store
}

/**
 * 取得（或初始化）全局 engine config composable。
 */
export function useEngineConfig() {
  const store = ensureStore()

  const isDirty = computed(() => {
    const c = _state.current.value
    const d = _state.draft.value
    return Object.keys(ENGINE_DEFAULTS).some((k) => c[k] !== d[k])
  })

  return {
    // 状态（只读 ref）
    current: readonly(_state.current),
    draft: _state.draft, // draft 可直接 v-model 改字段；setDraft 用于 partial update
    isDirty,
    isRestarting: readonly(_state.isRestarting),

    // 动作
    load: () => store.load(),
    setDraft: (partial) => {
      store.setDraft(partial)
      // 由于 subscribe 已自动刷新 _state.draft，这里不再手动赋值
    },
    rollback: () => store.rollback(),
    saveAndRestart: () => store.saveAndRestart(),

    // 便捷读取（同步，供 service/api.js 这种非 setup 场景使用）
    getCurrentSync: () => store.getCurrent()
  }
}

/**
 * 给 service/api.js 等非 setup 上下文用的 helper：
 * 同步读当前已保存的 engine（字符串）。若未 load 过，返回 ENGINE_DEFAULTS.engine。
 */
export function getCurrentEngine() {
  const store = ensureStore()
  return store.getCurrent().engine
}
