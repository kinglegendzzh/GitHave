/**
 * 前端日志条目归一化单元测试（mapServiceKey + normalizeLevel）。
 *
 * 全真操作 —— 直接 import 真实 utils/logServiceMap，覆盖：
 *   - 与主进程 normalizeServiceTag 的双向兼容映射
 *   - 历史遗留字段（system / app / fm_http / electron-core）
 *   - 大小写 + null + 非字符串边界
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { mapServiceKey, normalizeLevel, _internals } from '../../src/renderer/src/utils/logServiceMap.js'

// ── mapServiceKey: chip key 三档 ──────────────────────
test('mapServiceKey: fm_http → fm', () => {
  assert.equal(mapServiceKey('fm_http'), 'fm')
})
test('mapServiceKey: fm → fm', () => {
  assert.equal(mapServiceKey('fm'), 'fm')
})
test('mapServiceKey: bot → botgo', () => {
  assert.equal(mapServiceKey('bot'), 'botgo')
})
test('mapServiceKey: botgo → botgo', () => {
  assert.equal(mapServiceKey('botgo'), 'botgo')
})
test('mapServiceKey: app → electron', () => {
  assert.equal(mapServiceKey('app'), 'electron')
})
test('mapServiceKey: electron-core → electron', () => {
  assert.equal(mapServiceKey('electron-core'), 'electron')
})
test('mapServiceKey: system → electron（v1 兼容）', () => {
  assert.equal(mapServiceKey('system'), 'electron')
})
test('mapServiceKey: electron → electron', () => {
  assert.equal(mapServiceKey('electron'), 'electron')
})

// ── mapServiceKey: 大小写 ─────────────────────────────
test('mapServiceKey: 大小写不敏感', () => {
  assert.equal(mapServiceKey('FM_HTTP'), 'fm')
  assert.equal(mapServiceKey('Bot'), 'botgo')
  assert.equal(mapServiceKey('APP'), 'electron')
  assert.equal(mapServiceKey('System'), 'electron')
})

// ── mapServiceKey: 边界 ───────────────────────────────
test('mapServiceKey: 空 / null / undefined → electron（兜底）', () => {
  assert.equal(mapServiceKey(''), 'electron')
  assert.equal(mapServiceKey(null), 'electron')
  assert.equal(mapServiceKey(undefined), 'electron')
  assert.equal(mapServiceKey(0), 'electron')
})
test('mapServiceKey: 未知 → 透传 toLowerCase', () => {
  assert.equal(mapServiceKey('faiss'), 'faiss')
  assert.equal(mapServiceKey('My-Custom-Svc'), 'my-custom-svc')
})

// ── normalizeLevel ────────────────────────────────────
test('normalizeLevel: 含 err → error', () => {
  assert.equal(normalizeLevel('error'), 'error')
  assert.equal(normalizeLevel('ERR'), 'error')
  assert.equal(normalizeLevel('errno'), 'error')
})
test('normalizeLevel: 含 warn → warn', () => {
  assert.equal(normalizeLevel('warn'), 'warn')
  assert.equal(normalizeLevel('warning'), 'warn')
  assert.equal(normalizeLevel('WARN'), 'warn')
})
test('normalizeLevel: 含 debug → debug', () => {
  assert.equal(normalizeLevel('debug'), 'debug')
  assert.equal(normalizeLevel('DEBUG'), 'debug')
})
test('normalizeLevel: success / ok → success', () => {
  assert.equal(normalizeLevel('success'), 'success')
  assert.equal(normalizeLevel('SUCCESS'), 'success')
  assert.equal(normalizeLevel('ok'), 'success')
  assert.equal(normalizeLevel('OK'), 'success')
})
test('normalizeLevel: info → info', () => {
  assert.equal(normalizeLevel('info'), 'info')
  assert.equal(normalizeLevel('INFO'), 'info')
})
test('normalizeLevel: 未知 → info（兜底）', () => {
  assert.equal(normalizeLevel('verbose'), 'info')
  assert.equal(normalizeLevel('trace'), 'info') // 当前实现：'trace' 不含 debug 关键字 → info
  assert.equal(normalizeLevel('random'), 'info')
})
test('normalizeLevel: 空 / null / undefined → info', () => {
  assert.equal(normalizeLevel(''), 'info')
  assert.equal(normalizeLevel(null), 'info')
  assert.equal(normalizeLevel(undefined), 'info')
})

// ── 内部常量 ───────────────────────────────────────────
test('_internals: SERVICE_KEYS = [electron, fm, botgo]', () => {
  assert.deepEqual([..._internals.SERVICE_KEYS], ['electron', 'fm', 'botgo'])
})
test('_internals: LEVEL_KEYS 含 5 个', () => {
  assert.deepEqual(
    [..._internals.LEVEL_KEYS].sort(),
    ['debug', 'error', 'info', 'success', 'warn']
  )
})

// ── 与主进程 normalizeServiceTag 联动 ─────────────────
// 主进程输出的 4 种 tag 都应映射到 LogConsole 三档 chip
test('双向兼容：主进程所有可能输出都能被 chip 捕获', () => {
  // 这些是 src/main/utils/logLevel.normalizeServiceTag 可能产出的全部值
  const mainProcessOutputs = ['fm', 'botgo', 'electron-core', 'system', 'electron']
  const chipKeys = new Set(['electron', 'fm', 'botgo'])
  for (const tag of mainProcessOutputs) {
    const key = mapServiceKey(tag)
    assert.ok(chipKeys.has(key), `${tag} 应能映射到三档 chip 之一，实际 ${key}`)
  }
})
