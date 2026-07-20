import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  ENGINE_DEFAULTS,
  ENGINE_WHITELIST,
  METRIC_WHITELIST,
  RESTART_DRAIN_MS,
  RESTART_HEALTH_TIMEOUT_MS,
  RESTART_POLL_INTERVAL_MS,
  validateEngine,
  validateDimension,
  validateMetricType,
  validatePythonPath,
  validateThreads,
  validateConfig,
  withDefaults
} from '../../src/renderer/src/utils/engineDefaults.js'

// ── 常量 ────────────────────────────────────────────────

test('ENGINE_DEFAULTS 含 6 个字段且 engine 默认 faiss', () => {
  assert.equal(ENGINE_DEFAULTS.engine, 'faiss')
  assert.equal(ENGINE_DEFAULTS.dimension, 384)
  assert.equal(ENGINE_DEFAULTS.metric_type, 'cosine')
  assert.equal(ENGINE_DEFAULTS.python_path, 'python3')
  assert.equal(ENGINE_DEFAULTS.query_threads, 4)
  assert.equal(ENGINE_DEFAULTS.optimize_on_build, false)
})

test('ENGINE_WHITELIST = [faiss, zvec]', () => {
  assert.deepEqual([...ENGINE_WHITELIST].sort(), ['faiss', 'zvec'].sort())
})

test('METRIC_WHITELIST = [cosine, l2, ip]', () => {
  assert.deepEqual([...METRIC_WHITELIST].sort(), ['cosine', 'ip', 'l2'])
})

test('时间常量存在且合理', () => {
  assert.equal(typeof RESTART_DRAIN_MS, 'number')
  assert.ok(RESTART_DRAIN_MS > 0 && RESTART_DRAIN_MS <= 5000)
  assert.equal(typeof RESTART_HEALTH_TIMEOUT_MS, 'number')
  assert.ok(RESTART_HEALTH_TIMEOUT_MS >= 10000)
  assert.equal(typeof RESTART_POLL_INTERVAL_MS, 'number')
  assert.ok(RESTART_POLL_INTERVAL_MS > 0)
})

// ── validateEngine ─────────────────────────────────────

test('validateEngine: faiss/zvec 合法，其它非法', () => {
  assert.equal(validateEngine('faiss').ok, true)
  assert.equal(validateEngine('zvec').ok, true)
  assert.equal(validateEngine('memory').ok, false)
  assert.equal(validateEngine('').ok, false)
  assert.equal(validateEngine(null).ok, false)
  assert.equal(validateEngine(undefined).ok, false)
  assert.equal(validateEngine(123).ok, false)
})

// ── validateDimension ──────────────────────────────────

test('validateDimension: 范围 [1, 8192]', () => {
  assert.equal(validateDimension(1).ok, true)
  assert.equal(validateDimension(384).ok, true)
  assert.equal(validateDimension(1024).ok, true)
  assert.equal(validateDimension(8192).ok, true)
  assert.equal(validateDimension(0).ok, false)
  assert.equal(validateDimension(-1).ok, false)
  assert.equal(validateDimension(8193).ok, false)
  assert.equal(validateDimension(1.5).ok, false)
  assert.equal(validateDimension('384').ok, false) // 严格 number
  assert.equal(validateDimension(null).ok, false)
})

// ── validateMetricType ─────────────────────────────────

test('validateMetricType: cosine/l2/ip 合法', () => {
  assert.equal(validateMetricType('cosine').ok, true)
  assert.equal(validateMetricType('l2').ok, true)
  assert.equal(validateMetricType('ip').ok, true)
  assert.equal(validateMetricType('').ok, false)
  assert.equal(validateMetricType('manhattan').ok, false)
  assert.equal(validateMetricType(null).ok, false)
})

// ── validatePythonPath ─────────────────────────────────

test('validatePythonPath: 允许空（走 PATH 查找），长度 < 1024', () => {
  assert.equal(validatePythonPath('').ok, true) // 空允许，意味"用系统 PATH"
  assert.equal(validatePythonPath('python3').ok, true)
  assert.equal(validatePythonPath('/usr/bin/python3.11').ok, true)
  assert.equal(validatePythonPath('C:\\Python39\\python.exe').ok, true)
  assert.equal(validatePythonPath('a'.repeat(1024)).ok, false) // 太长
  assert.equal(validatePythonPath(null).ok, false)
  assert.equal(validatePythonPath(undefined).ok, false)
  assert.equal(validatePythonPath(42).ok, false)
})

// ── validateThreads ────────────────────────────────────

test('validateThreads: 范围 [1, 32]，整数', () => {
  assert.equal(validateThreads(1).ok, true)
  assert.equal(validateThreads(4).ok, true)
  assert.equal(validateThreads(32).ok, true)
  assert.equal(validateThreads(0).ok, false)
  assert.equal(validateThreads(33).ok, false)
  assert.equal(validateThreads(1.5).ok, false)
  assert.equal(validateThreads('4').ok, false)
  assert.equal(validateThreads(null).ok, false)
})

// ── validateConfig（聚合）──────────────────────────────

test('validateConfig: 全合法 → ok=true，errors 空', () => {
  const result = validateConfig({
    engine: 'faiss',
    dimension: 384,
    metric_type: 'cosine',
    python_path: 'python3',
    query_threads: 4,
    optimize_on_build: false
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.errors, {})
})

test('validateConfig: 多字段失败 → errors 含每个失败字段', () => {
  const result = validateConfig({
    engine: 'memory',
    dimension: 0,
    metric_type: 'manhattan',
    python_path: 'a'.repeat(2000),
    query_threads: 100,
    optimize_on_build: 'yes'
  })
  assert.equal(result.ok, false)
  assert.ok(result.errors.engine)
  assert.ok(result.errors.dimension)
  assert.ok(result.errors.metric_type)
  assert.ok(result.errors.python_path)
  assert.ok(result.errors.query_threads)
  assert.ok(result.errors.optimize_on_build)
})

test('validateConfig: optimize_on_build 必须 boolean', () => {
  assert.equal(validateConfig({ ...ENGINE_DEFAULTS, optimize_on_build: true }).ok, true)
  assert.equal(validateConfig({ ...ENGINE_DEFAULTS, optimize_on_build: false }).ok, true)
  assert.equal(validateConfig({ ...ENGINE_DEFAULTS, optimize_on_build: 'true' }).ok, false)
  assert.equal(validateConfig({ ...ENGINE_DEFAULTS, optimize_on_build: 1 }).ok, false)
})

// ── withDefaults：补全缺失字段 ─────────────────────────

test('withDefaults: 空对象 → 全 DEFAULTS', () => {
  assert.deepEqual(withDefaults({}), { ...ENGINE_DEFAULTS })
})

test('withDefaults: 部分覆盖 → 已有字段优先，缺失字段走 DEFAULTS', () => {
  const out = withDefaults({ engine: 'zvec', dimension: 1024 })
  assert.equal(out.engine, 'zvec')
  assert.equal(out.dimension, 1024)
  assert.equal(out.metric_type, ENGINE_DEFAULTS.metric_type)
  assert.equal(out.python_path, ENGINE_DEFAULTS.python_path)
})

test('withDefaults: null / undefined → 全 DEFAULTS', () => {
  assert.deepEqual(withDefaults(null), { ...ENGINE_DEFAULTS })
  assert.deepEqual(withDefaults(undefined), { ...ENGINE_DEFAULTS })
})

test('withDefaults: 非 ENGINE_DEFAULTS 上的额外字段被丢弃（白名单）', () => {
  const out = withDefaults({ engine: 'faiss', foo: 'bar' })
  assert.equal(out.foo, undefined, 'extra fields must be dropped')
  assert.equal(Object.keys(out).length, 6)
})
