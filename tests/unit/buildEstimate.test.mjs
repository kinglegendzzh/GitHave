import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  classifyRepoSize,
  estimateBuildTime,
  buildConfirmMessage,
  buildButtonLabel
} from '../../src/renderer/src/utils/buildEstimate.js'

test('classifyRepoSize 阈值 100/500/1000/10000', () => {
  assert.deepEqual(classifyRepoSize(50), { type: '超小型仓库', canBuildFull: true })
  assert.deepEqual(classifyRepoSize(300), { type: '小型仓库', canBuildFull: true })
  assert.deepEqual(classifyRepoSize(800), { type: '中型仓库', canBuildFull: true })
  assert.deepEqual(classifyRepoSize(5000), { type: '大型仓库', canBuildFull: false })
  assert.deepEqual(classifyRepoSize(20000), { type: '超大型仓库', canBuildFull: false })
})

test('classifyRepoSize 边界 + 容错', () => {
  assert.equal(classifyRepoSize(100).type, '小型仓库') // 100 不 < 100
  assert.equal(classifyRepoSize(0).type, '超小型仓库')
  assert.equal(classifyRepoSize(null).type, '超小型仓库')
})

test('estimateBuildTime：<60s 用秒，>=60s 转分钟', () => {
  // 10*0.5=5s, 10*2=20s（都 <60 → 秒）
  assert.deepEqual(estimateBuildTime(10), { min: '5秒', max: '20秒' })
  // 200*0.5=100s≥60→'2分钟'，200*2=400s≥60→'7分钟'(round)
  const e = estimateBuildTime(200)
  assert.equal(e.min, '2分钟')
  assert.equal(e.max, '7分钟')
  // 100*0.5=50s<60→秒，100*2=200s≥60→'3分钟'
  assert.deepEqual(estimateBuildTime(100), { min: '50秒', max: '3分钟' })
})

test('buildConfirmMessage：已存在索引 → 含剩余/完整度', () => {
  const msg = buildConfirmMessage({
    exists: true,
    total: 100,
    scanned: 40,
    progress: 40,
    repoSizeType: '小型仓库',
    canBuildFull: true
  })
  assert.match(msg, /已构建40个函数/)
  assert.match(msg, /还剩60/)
  assert.match(msg, /完整度为40%/)
})

test('buildConfirmMessage：新建大仓库 → 含性能建议', () => {
  const msg = buildConfirmMessage({
    exists: false,
    total: 5000,
    repoSizeType: '大型仓库',
    canBuildFull: false
  })
  assert.match(msg, /大型仓库/)
  assert.match(msg, /云端模型|社区|空间透镜/)
})

test('buildButtonLabel：三态', () => {
  assert.equal(buildButtonLabel({ exists: false, progress: 50 }), '继续构建')
  assert.equal(buildButtonLabel({ exists: true, progress: 100 }), '更新')
  assert.equal(buildButtonLabel({ exists: false, progress: 0 }), '确认构建')
})
