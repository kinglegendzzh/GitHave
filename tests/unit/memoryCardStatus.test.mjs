import { test } from 'node:test'
import assert from 'node:assert/strict'

import { repoStatus, repoProgressPercent } from '../../src/renderer/src/utils/memoryCardStatus.js'

test('repoStatus 优先级：moduleAnalyzing > indexing > full > built > none', () => {
  assert.equal(repoStatus({ moduleAnalyzing: true, indexing: true }).key, 'analyzing')
  assert.equal(repoStatus({ indexing: true, hasFullIndex: true }).key, 'indexing')
  assert.equal(repoStatus({ hasFullIndex: true, hasMemoryFlash: true }).key, 'full')
  assert.equal(repoStatus({ hasMemoryFlash: true }).key, 'built')
  assert.equal(repoStatus({}).key, 'none')
})

test('repoStatus tone 映射 token（无 Material 色名）', () => {
  assert.equal(repoStatus({ moduleAnalyzing: true }).tone, 'info')
  assert.equal(repoStatus({ indexing: true }).tone, 'warning')
  assert.equal(repoStatus({ hasFullIndex: true }).tone, 'brand')
  assert.equal(repoStatus({ hasMemoryFlash: true }).tone, 'success')
  assert.equal(repoStatus({}).tone, 'muted')
  // tone 不能是 Material 色名
  for (const r of [{}, { indexing: true }, { hasFullIndex: true }, { hasMemoryFlash: true }]) {
    assert.ok(!['purple', 'orange', 'pink', 'teal', 'indigo'].includes(repoStatus(r).tone))
  }
})

test('repoStatus clickable 仅 analyzing', () => {
  assert.equal(repoStatus({ moduleAnalyzing: true }).clickable, true)
  assert.equal(repoStatus({ indexing: true }).clickable, false)
  assert.equal(repoStatus({}).clickable, false)
})

test('repoStatus 容错 null/非对象', () => {
  assert.equal(repoStatus(null).key, 'none')
  assert.equal(repoStatus(undefined).key, 'none')
  assert.equal(repoStatus(42).key, 'none')
})

test('repoProgressPercent：模块分析优先 + clamp 0-100', () => {
  assert.equal(repoProgressPercent({ moduleAnalyzing: true, taskData: { percent: 73 } }), 73)
  assert.equal(repoProgressPercent({ indexProgress: 45 }), 45)
  assert.equal(repoProgressPercent({ indexProgress: 150 }), 100)
  assert.equal(repoProgressPercent({ indexProgress: -5 }), 0)
  assert.equal(repoProgressPercent(null), 0)
})
