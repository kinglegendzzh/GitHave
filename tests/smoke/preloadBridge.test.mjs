import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PRELOAD_PATH = path.resolve(__dirname, '../../src/preload/index.js')

test('preload/index.js 暴露 setApiToken / clearApiToken / getApiToken', async () => {
  const src = await readFile(PRELOAD_PATH, 'utf-8')
  // 三个方法都应作为 contextBridge / window.electron 顶层属性出现
  assert.match(src, /setApiToken\s*:/, 'expected setApiToken method')
  assert.match(src, /clearApiToken\s*:/, 'expected clearApiToken method')
  assert.match(src, /getApiToken\s*:/, 'expected getApiToken method')

  // 验证 channel 名拼写正确
  assert.match(src, /['"]api-token:set['"]/, 'expected api-token:set channel string')
  assert.match(src, /['"]api-token:clear['"]/, 'expected api-token:clear channel string')
  assert.match(src, /['"]api-token:get['"]/, 'expected api-token:get channel string')
})
