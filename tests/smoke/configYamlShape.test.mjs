import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONFIG_PATH = path.resolve(__dirname, '../../bin/config.example.yaml')

/**
 * 极简的 YAML 顶层键提取器：只识别 "key: value" 或 "key:" 形式
 * 不依赖任何 yaml lib，避免引入新依赖
 */
async function readTopLevelKeys() {
  const raw = await readFile(CONFIG_PATH, 'utf-8')
  const keys = new Set()
  for (const line of raw.split(/\r?\n/)) {
    // 顶层 = 行首无缩进、不是注释、含冒号
    if (!line || line.startsWith('#') || line.startsWith(' ') || line.startsWith('\t')) continue
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:/)
    if (m) keys.add(m[1])
  }
  return keys
}

test('bin/config.example.yaml 顶层包含 fm_http 新版鉴权 4 个字段', async () => {
  const keys = await readTopLevelKeys()
  // 对齐 flashmemory config/config.go:188-192
  // ApiToken / ApiUrl / ApiModel / ApiUrlSimple
  assert.ok(keys.has('api_token'), 'missing top-level key: api_token')
  assert.ok(keys.has('api_url'), 'missing top-level key: api_url')
  assert.ok(keys.has('api_model'), 'missing top-level key: api_model')
  assert.ok(keys.has('api_url_simple'), 'missing top-level key: api_url_simple')
})
