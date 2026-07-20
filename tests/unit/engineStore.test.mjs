import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createEngineStore } from '../../src/renderer/src/composables/engineStore.js'
import { ENGINE_DEFAULTS } from '../../src/renderer/src/utils/engineDefaults.js'

// ── 测试用 mock 工厂 ───────────────────────────────────

function mkDeps(overrides = {}) {
  const state = { _lastPut: null }
  const base = {
    getFmConfig: async () => ({
      data: {
        zvec_config: { engine: 'faiss', dimension: 512 }
        // 注：故意只给 2 个字段，其余应由 withDefaults 补齐
      }
    }),
    updateFmConfig: async (cfg) => {
      state._lastPut = cfg
      return { data: 'ok' }
    },
    restartFn: async () => ({ ok: true, phase: 'poll', attempts: 1 })
  }
  // 把 state getter 挂到 deps，避免 closure / spread 问题
  const deps = { ...base, ...overrides }
  Object.defineProperty(deps, '_lastPut', {
    get: () => state._lastPut,
    set: (v) => {
      state._lastPut = v
    }
  })
  return deps
}

// ── 初始状态 ─────────────────────────────────────────

test('初始状态：current/draft 都是 ENGINE_DEFAULTS', () => {
  const store = createEngineStore(mkDeps())
  assert.deepEqual(store.getCurrent(), { ...ENGINE_DEFAULTS })
  assert.deepEqual(store.getDraft(), { ...ENGINE_DEFAULTS })
  assert.equal(store.isDirty(), false)
  assert.equal(store.isRestarting(), false)
})

// ── load ────────────────────────────────────────────

test('load: 把 server zvec_config 补全后写入 current 与 draft', async () => {
  const store = createEngineStore(mkDeps())
  await store.load()
  const cur = store.getCurrent()
  assert.equal(cur.engine, 'faiss')
  assert.equal(cur.dimension, 512) // 从 server
  // 其余字段应被 withDefaults 补齐
  assert.equal(cur.metric_type, 'cosine')
  assert.equal(cur.python_path, 'python3')
  assert.equal(cur.query_threads, 4)
  assert.equal(cur.optimize_on_build, false)
  assert.deepEqual(store.getDraft(), cur)
  assert.equal(store.isDirty(), false, 'load 后 draft = current → 不 dirty')
})

test('load: server 返回空 / null zvec_config → 用 DEFAULTS', async () => {
  const store = createEngineStore(
    mkDeps({ getFmConfig: async () => ({ data: {} }) })
  )
  await store.load()
  assert.deepEqual(store.getCurrent(), { ...ENGINE_DEFAULTS })
})

test('load: server 请求失败 → current 保持上次值，throw 让 caller 感知', async () => {
  const store = createEngineStore(
    mkDeps({
      getFmConfig: async () => {
        throw new Error('network down')
      }
    })
  )
  await assert.rejects(() => store.load(), /network down/)
  // current 仍是初始 DEFAULTS
  assert.deepEqual(store.getCurrent(), { ...ENGINE_DEFAULTS })
})

// ── setDraft / isDirty ───────────────────────────────

test('setDraft: 改任一字段 → isDirty=true', () => {
  const store = createEngineStore(mkDeps())
  store.setDraft({ engine: 'zvec' })
  assert.equal(store.isDirty(), true)
  assert.equal(store.getDraft().engine, 'zvec')
  // current 不动
  assert.equal(store.getCurrent().engine, 'faiss')
})

test('setDraft: 部分字段更新不影响其它字段', () => {
  const store = createEngineStore(mkDeps())
  store.setDraft({ dimension: 1024 })
  const d = store.getDraft()
  assert.equal(d.dimension, 1024)
  assert.equal(d.engine, ENGINE_DEFAULTS.engine)
})

test('isDirty: draft 改回 current 相同值 → 重新 false', () => {
  const store = createEngineStore(mkDeps())
  store.setDraft({ engine: 'zvec' })
  assert.equal(store.isDirty(), true)
  store.setDraft({ engine: 'faiss' })
  assert.equal(store.isDirty(), false)
})

// ── rollback ─────────────────────────────────────────

test('rollback: draft 还原为 current', () => {
  const store = createEngineStore(mkDeps())
  store.setDraft({ engine: 'zvec', dimension: 999 })
  store.rollback()
  assert.deepEqual(store.getDraft(), store.getCurrent())
  assert.equal(store.isDirty(), false)
})

// ── saveAndRestart 成功 ─────────────────────────────

test('saveAndRestart 成功：PUT → restart → current = draft', async () => {
  const deps = mkDeps()
  const store = createEngineStore(deps)
  await store.load()
  store.setDraft({ engine: 'zvec' })
  const result = await store.saveAndRestart()
  assert.equal(result.ok, true)
  assert.equal(store.getCurrent().engine, 'zvec')
  assert.equal(store.isDirty(), false)
  assert.equal(store.isRestarting(), false)
  // PUT 时应 merge：caller 提供 zvec_config 全字段
  assert.deepEqual(deps._lastPut?.zvec_config, store.getCurrent())
})

// ── saveAndRestart 校验失败 ─────────────────────────

test('saveAndRestart 校验失败：返回 ok=false，不调 PUT/restart', async () => {
  const deps = mkDeps()
  const store = createEngineStore(deps)
  store.setDraft({ engine: 'memory' }) // 非法
  const result = await store.saveAndRestart()
  assert.equal(result.ok, false)
  assert.ok(result.errors?.engine)
  assert.equal(deps._lastPut, null, 'PUT must NOT be called')
})

// ── saveAndRestart 重启失败 ─────────────────────────

test('saveAndRestart 重启失败：current 不变，dirty 仍 true', async () => {
  const deps = mkDeps({
    restartFn: async () => ({ ok: false, phase: 'start', error: 'spawn failed' })
  })
  const store = createEngineStore(deps)
  await store.load()
  store.setDraft({ engine: 'zvec' })
  const result = await store.saveAndRestart()
  assert.equal(result.ok, false)
  assert.equal(store.getCurrent().engine, 'faiss', 'current must NOT change on restart fail')
  assert.equal(store.isDirty(), true, 'isDirty stays true')
  assert.equal(store.isRestarting(), false)
})

// ── isRestarting 生命周期 ────────────────────────────

test('isRestarting：saveAndRestart 期间 true，结束 false', async () => {
  let resolveStart
  const restartPromise = new Promise((resolve) => {
    resolveStart = resolve
  })
  const deps = mkDeps({
    restartFn: () => restartPromise
  })
  const store = createEngineStore(deps)
  store.setDraft({ engine: 'zvec' })
  const p = store.saveAndRestart()
  // 等到 updateFmConfig + restartFn 都被调用（restartFn 进入 pending 才说明 isRestarting=true 设置已生效）
  // 让出几个 microtask
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(store.isRestarting(), true, 'should be restarting while restartFn pending')
  resolveStart({ ok: true, phase: 'poll', attempts: 1 })
  await p
  assert.equal(store.isRestarting(), false, 'should be false after await completes')
})

// ── PUT body 包含未知字段透传（保留 server 端其它字段）─────

test('saveAndRestart PUT: 透传 server 原对象的其它字段（不抹平）', async () => {
  const deps = mkDeps({
    getFmConfig: async () => ({
      data: {
        zvec_config: { engine: 'faiss' },
        other_field: 'preserve_me',
        nested: { keep: true }
      }
    })
  })
  const store = createEngineStore(deps)
  await store.load()
  store.setDraft({ engine: 'zvec' })
  await store.saveAndRestart()
  // PUT body 应包含 server 原其它字段
  assert.equal(deps._lastPut.other_field, 'preserve_me')
  assert.deepEqual(deps._lastPut.nested, { keep: true })
  // zvec_config 被更新
  assert.equal(deps._lastPut.zvec_config.engine, 'zvec')
})
