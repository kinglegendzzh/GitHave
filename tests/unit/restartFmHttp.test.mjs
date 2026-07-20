import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  restartFmHttp,
  PHASES
} from '../../src/renderer/src/composables/restartFmHttp.js'

// ── 测试用 mock 工厂 ───────────────────────────────────

function mkSleepRecorder() {
  const sleeps = []
  const fn = (ms) => {
    sleeps.push(ms)
    return Promise.resolve()
  }
  return { fn, sleeps }
}

function mkClock(startAt = 1000) {
  let t = startAt
  return {
    now: () => t,
    advance: (ms) => {
      t += ms
    }
  }
}

// ── 成功路径 ───────────────────────────────────────────

test('成功：stop → drain → start → 第 1 次 poll 即 healthy', async () => {
  const stopFn = async () => ({ ok: true })
  const startFn = async () => ({ ok: true })
  const healthFn = async () => ({ healthy: true })
  const { fn: sleepFn, sleeps } = mkSleepRecorder()
  const clock = mkClock()

  const phasesObserved = []
  const result = await restartFmHttp({
    stopFn,
    startFn,
    healthFn,
    sleepFn,
    now: clock.now,
    drainMs: 1500,
    timeoutMs: 30000,
    pollIntervalMs: 1000,
    onPhase: (p) => phasesObserved.push(p)
  })

  assert.equal(result.ok, true)
  assert.equal(result.phase, PHASES.poll)
  assert.equal(result.attempts, 1)
  assert.deepEqual(sleeps, [1500], 'should sleep exactly drainMs between stop and start')
  // phases observed in order
  assert.deepEqual(phasesObserved, ['stop', 'drain', 'start', 'poll'])
})

// ── 启动失败 ───────────────────────────────────────────

test('启动失败：startFn 返回 ok=false → 不进入 poll', async () => {
  const stopFn = async () => ({ ok: true })
  const startFn = async () => ({ ok: false, error: 'spawn failed' })
  const healthFn = async () => {
    throw new Error('should NOT be called when start failed')
  }
  const { fn: sleepFn } = mkSleepRecorder()

  const result = await restartFmHttp({
    stopFn,
    startFn,
    healthFn,
    sleepFn,
    now: mkClock().now,
    drainMs: 1500,
    timeoutMs: 30000,
    pollIntervalMs: 1000
  })

  assert.equal(result.ok, false)
  assert.equal(result.phase, PHASES.start)
  assert.match(result.error || '', /spawn failed/)
})

// ── 健康检查超时 ───────────────────────────────────────

test('健康检查超时：healthFn 一直 unhealthy → 超时返回 fail', async () => {
  const stopFn = async () => ({ ok: true })
  const startFn = async () => ({ ok: true })
  let healthCalls = 0
  const healthFn = async () => {
    healthCalls++
    return { healthy: false }
  }

  const clock = mkClock(0)
  // 让 sleep 推进虚拟时钟
  const sleepFn = (ms) => {
    clock.advance(ms)
    return Promise.resolve()
  }

  const result = await restartFmHttp({
    stopFn,
    startFn,
    healthFn,
    sleepFn,
    now: clock.now,
    drainMs: 0,
    timeoutMs: 3000,
    pollIntervalMs: 1000
  })

  assert.equal(result.ok, false)
  assert.equal(result.phase, PHASES.poll)
  // 至少应轮询 1 次（首次 poll 在 sleep 之前）
  assert.ok(healthCalls >= 1, `expected ≥1 healthFn calls, got ${healthCalls}`)
  // 不应无限循环
  assert.ok(healthCalls <= 5, `expected ≤5 healthFn calls, got ${healthCalls}`)
})

// ── 健康检查最终成功 ───────────────────────────────────

test('健康检查：第 3 次 poll 才 healthy → ok=true, attempts=3', async () => {
  let healthCalls = 0
  const healthFn = async () => {
    healthCalls++
    return { healthy: healthCalls >= 3 }
  }
  const clock = mkClock(0)
  const sleepFn = (ms) => {
    clock.advance(ms)
    return Promise.resolve()
  }

  const result = await restartFmHttp({
    stopFn: async () => ({ ok: true }),
    startFn: async () => ({ ok: true }),
    healthFn,
    sleepFn,
    now: clock.now,
    drainMs: 0,
    timeoutMs: 10000,
    pollIntervalMs: 100
  })

  assert.equal(result.ok, true)
  assert.equal(result.phase, PHASES.poll)
  assert.equal(result.attempts, 3)
})

// ── stop 抛异常 ───────────────────────────────────────

test('stopFn 抛异常：吞错继续后续步骤（stop 不阻塞重启）', async () => {
  // stop 失败不应卡住整个重启 —— flashmemory 子进程可能已挂了
  const stopFn = async () => {
    throw new Error('stop failed: process already dead')
  }
  const startFn = async () => ({ ok: true })
  const healthFn = async () => ({ healthy: true })
  const { fn: sleepFn } = mkSleepRecorder()

  const result = await restartFmHttp({
    stopFn,
    startFn,
    healthFn,
    sleepFn,
    now: mkClock().now,
    drainMs: 500,
    timeoutMs: 5000,
    pollIntervalMs: 100
  })

  // 整体应该成功（容忍 stop 阶段失败）
  assert.equal(result.ok, true)
  assert.equal(result.phase, PHASES.poll)
})

// ── start 抛异常 ──────────────────────────────────────

test('startFn 抛异常 → ok=false, phase=start', async () => {
  const result = await restartFmHttp({
    stopFn: async () => ({ ok: true }),
    startFn: async () => {
      throw new Error('exec failed')
    },
    healthFn: async () => ({ healthy: true }),
    sleepFn: () => Promise.resolve(),
    now: mkClock().now,
    drainMs: 0,
    timeoutMs: 5000,
    pollIntervalMs: 100
  })

  assert.equal(result.ok, false)
  assert.equal(result.phase, PHASES.start)
  assert.match(result.error || '', /exec failed/)
})

// ── 默认参数 ──────────────────────────────────────────

test('默认 drainMs/timeoutMs/pollIntervalMs 来自 engineDefaults', async () => {
  // 不传时间参数，仅观察 sleep 调用值
  const { fn: sleepFn, sleeps } = mkSleepRecorder()
  const result = await restartFmHttp({
    stopFn: async () => ({ ok: true }),
    startFn: async () => ({ ok: true }),
    healthFn: async () => ({ healthy: true }),
    sleepFn,
    now: mkClock().now
  })
  assert.equal(result.ok, true)
  // drainMs 默认应该匹配 RESTART_DRAIN_MS（1500）
  assert.deepEqual(sleeps, [1500])
})

// ── PHASES 常量 ────────────────────────────────────────

test('PHASES 含 4 个阶段名', () => {
  assert.equal(PHASES.stop, 'stop')
  assert.equal(PHASES.drain, 'drain')
  assert.equal(PHASES.start, 'start')
  assert.equal(PHASES.poll, 'poll')
})
