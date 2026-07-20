import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const API_PATH = path.resolve(__dirname, '../../src/renderer/src/service/api.js')

test('service/api.js 引入 authHeader helper', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  assert.match(
    src,
    /from\s+['"][^'"]*authHeader[^'"]*['"]/,
    'expected import from .../utils/authHeader'
  )
})

test('service/api.js 给 fm / fm_long / fm_config 各调用一次 interceptor 安装', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  // 允许 helper 形式（attachGithaveAuthInterceptor(fm)）或直接 fm.interceptors.request.use
  for (const name of ['fm', 'fm_long', 'fm_config']) {
    const helperCall = new RegExp(`attachGithaveAuthInterceptor\\(\\s*${name}\\s*\\)`)
    const directCall = new RegExp(`${name}\\.interceptors\\.request\\.use`)
    const hit = helperCall.test(src) || directCall.test(src)
    assert.ok(
      hit,
      `expected interceptor install for ${name} (helper or direct .interceptors.request.use)`
    )
  }
})

test('service/api.js 有 request 与 response 拦截器调用', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  assert.match(src, /\.interceptors\.request\.use/, 'expected .interceptors.request.use(...)')
  assert.match(src, /\.interceptors\.response\.use/, 'expected .interceptors.response.use(...)')
})

test('service/api.js interceptor 使用 readBearerOrEmpty / bearerOrEmpty', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  assert.match(
    src,
    /readBearerOrEmpty|bearerOrEmpty/,
    'expected interceptor to call readBearerOrEmpty / bearerOrEmpty'
  )
})

test('service/api.js 401 处理派发 githave-login-expired 事件', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  assert.match(
    src,
    /['"]githave-login-expired['"]/,
    'expected 401 handler to dispatch githave-login-expired CustomEvent'
  )
})
