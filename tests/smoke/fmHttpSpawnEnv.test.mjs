import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const MAIN_PATH = path.resolve(__dirname, '../../src/main/index.js')

/**
 * 提取 main/index.js 中 `start-fm_http` ipcMain.handle 整段函数体（粗略），
 * 然后断言：
 *   1. env 字面量含 API_TOKEN: 字样
 *   2. 取值来自 apiTokenStore.get()（而不是硬编码或裸读 process.env）
 *   3. 日志侧调用了 describeToken 做脱敏（不打全值）
 */
function extractFmHttpHandlerBody(src) {
  const start = src.indexOf("ipcMain.handle('start-fm_http'")
  if (start < 0) return ''
  // 找到对应函数体结束位置：从 start 后找下一个顶层 ipcMain.handle 或文件结尾
  const next = src.indexOf("ipcMain.handle('stop-fm_http'", start + 1)
  return next < 0 ? src.slice(start) : src.slice(start, next)
}

test('start-fm_http spawn env 包含 API_TOKEN 字段', async () => {
  const src = await readFile(MAIN_PATH, 'utf-8')
  const body = extractFmHttpHandlerBody(src)
  assert.ok(body.length > 0, 'start-fm_http handler not found')
  assert.match(body, /API_TOKEN\s*:/, 'expected API_TOKEN: in spawn env literal')
})

test('start-fm_http 使用 apiTokenStore.get() 取 token', async () => {
  const src = await readFile(MAIN_PATH, 'utf-8')
  const body = extractFmHttpHandlerBody(src)
  assert.match(body, /apiTokenStore\.get\(\)/, 'expected apiTokenStore.get() in handler body')
})

test('start-fm_http 日志使用 describeToken 脱敏（不打全值）', async () => {
  const src = await readFile(MAIN_PATH, 'utf-8')
  const body = extractFmHttpHandlerBody(src)
  assert.match(body, /describeToken\(/, 'expected describeToken(...) sanitization in logs')
})
