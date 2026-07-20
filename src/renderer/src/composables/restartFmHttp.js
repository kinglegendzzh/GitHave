/**
 * restartFmHttp — fm_http 重启编排（纯函数，依赖注入）。
 *
 * spec-006 T04。
 *
 * 流程：
 *   1. stop   — 调 stopFn；失败容忍（子进程可能已挂）
 *   2. drain  — sleep drainMs 等端口释放（默认 RESTART_DRAIN_MS=1500）
 *   3. start  — 调 startFn；失败立即返回（无法继续）
 *   4. poll   — 每 pollIntervalMs 调一次 healthFn，直到 healthy 或超时
 *
 * 所有外部依赖（stop/start/health/sleep/now）都通过参数注入，
 * 让此模块在 node:test 下不依赖 window.electron。
 */

import {
  RESTART_DRAIN_MS,
  RESTART_HEALTH_TIMEOUT_MS,
  RESTART_POLL_INTERVAL_MS
} from '../utils/engineDefaults.js'

export const PHASES = Object.freeze({
  stop: 'stop',
  drain: 'drain',
  start: 'start',
  poll: 'poll'
})

/**
 * @typedef {Object} RestartResult
 * @property {boolean} ok
 * @property {'stop'|'drain'|'start'|'poll'} phase  最后处于的阶段
 * @property {number} attempts                       poll 调用次数（0 表示未进入 poll）
 * @property {string} [error]                        失败原因（仅 ok=false 时有）
 */

/**
 * @param {Object} deps
 * @param {() => Promise<{ok: boolean, error?: string}>} deps.stopFn
 * @param {() => Promise<{ok: boolean, error?: string}>} deps.startFn
 * @param {() => Promise<{healthy: boolean}>} deps.healthFn
 * @param {(ms: number) => Promise<void>} deps.sleepFn
 * @param {() => number} deps.now
 * @param {number} [deps.drainMs]
 * @param {number} [deps.timeoutMs]
 * @param {number} [deps.pollIntervalMs]
 * @param {(phase: string) => void} [deps.onPhase]  进度回调
 * @returns {Promise<RestartResult>}
 */
export async function restartFmHttp({
  stopFn,
  startFn,
  healthFn,
  sleepFn,
  now,
  drainMs = RESTART_DRAIN_MS,
  timeoutMs = RESTART_HEALTH_TIMEOUT_MS,
  pollIntervalMs = RESTART_POLL_INTERVAL_MS,
  onPhase
}) {
  const notify = (p) => {
    if (typeof onPhase === 'function') {
      try {
        onPhase(p)
      } catch {
        /* ignore observer errors */
      }
    }
  }

  // ── 1. stop（容忍失败） ────────────────────────────
  notify(PHASES.stop)
  try {
    await stopFn()
  } catch {
    // 子进程可能已挂；继续后续步骤
  }

  // ── 2. drain ───────────────────────────────────────
  notify(PHASES.drain)
  if (drainMs > 0) {
    await sleepFn(drainMs)
  }

  // ── 3. start ───────────────────────────────────────
  notify(PHASES.start)
  let startResult
  try {
    startResult = await startFn()
  } catch (err) {
    return {
      ok: false,
      phase: PHASES.start,
      attempts: 0,
      error: err?.message || String(err)
    }
  }
  if (!startResult || startResult.ok === false) {
    return {
      ok: false,
      phase: PHASES.start,
      attempts: 0,
      error: startResult?.error || 'startFn returned ok=false'
    }
  }

  // ── 4. poll ────────────────────────────────────────
  notify(PHASES.poll)
  const startTs = now()
  const deadline = startTs + timeoutMs
  let attempts = 0
  // 至少跑一次 poll（即便 timeoutMs 为 0 也给一次机会）
  // eslint-disable-next-line no-constant-condition
  while (true) {
    attempts++
    let res
    try {
      res = await healthFn()
    } catch {
      res = { healthy: false }
    }
    if (res && res.healthy) {
      return { ok: true, phase: PHASES.poll, attempts }
    }
    if (now() >= deadline) {
      return {
        ok: false,
        phase: PHASES.poll,
        attempts,
        error: `health check timed out after ${timeoutMs}ms (${attempts} attempts)`
      }
    }
    await sleepFn(pollIntervalMs)
  }
}
