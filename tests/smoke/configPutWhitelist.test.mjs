import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const API_PATH = path.resolve(__dirname, '../../src/renderer/src/service/api.js')
const MERGE_PATH = path.resolve(__dirname, '../../src/renderer/src/utils/configAuthMerge.js')

/**
 * 验收：updateConfig 和 updateFmConfig 必须在 PUT 前做"鉴权字段回填"，
 * 即把 api_token / api_url / api_model / api_url_simple 这 4 个顶层字段
 * 从后端最新配置补上 data，避免 caller 漏传时把 token 抹平。
 *
 * 这里通过文件级 grep 验证一个名为 mergeAuthFieldsBeforePut 的辅助函数
 * 被调用，且 4 个字段名出现在 api.js 中作为白名单常量。
 */
test('service/api.js 含 mergeAuthFieldsBeforePut helper', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  assert.match(
    src,
    /mergeAuthFieldsBeforePut/,
    'expected helper function mergeAuthFieldsBeforePut(...)'
  )
})

test('configAuthMerge.js 白名单含 4 个鉴权字段', async () => {
  const src = await readFile(MERGE_PATH, 'utf-8')
  for (const k of ['api_token', 'api_url', 'api_model', 'api_url_simple']) {
    assert.match(src, new RegExp(`['"\`]${k}['"\`]`), `expected ${k} in whitelist`)
  }
})

test('updateConfig / updateFmConfig 调用 mergeAuthFieldsBeforePut', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  // updateConfig
  const cfg = src.match(/export\s+(?:async\s+)?function\s+updateConfig\s*\([^)]*\)\s*\{[\s\S]*?\n\}/)
  assert.ok(cfg, 'updateConfig function block not found')
  assert.match(cfg[0], /mergeAuthFieldsBeforePut/, 'updateConfig must call mergeAuthFieldsBeforePut')

  // updateFmConfig
  const fmCfg = src.match(/export\s+(?:async\s+)?function\s+updateFmConfig\s*\([^)]*\)\s*\{[\s\S]*?\n\}/)
  assert.ok(fmCfg, 'updateFmConfig function block not found')
  assert.match(
    fmCfg[0],
    /mergeAuthFieldsBeforePut/,
    'updateFmConfig must call mergeAuthFieldsBeforePut'
  )
})
