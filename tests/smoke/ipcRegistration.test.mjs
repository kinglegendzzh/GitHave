import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const MAIN_PATH = path.resolve(__dirname, '../../src/main/index.js')

test("main/index.js 注册了 api-token:set / :clear / :get 三个 IPC handler", async () => {
  const src = await readFile(MAIN_PATH, 'utf-8')
  assert.match(
    src,
    /ipcMain\.handle\(\s*['"]api-token:set['"]/,
    'expected ipcMain.handle("api-token:set", ...) registration'
  )
  assert.match(
    src,
    /ipcMain\.handle\(\s*['"]api-token:clear['"]/,
    'expected ipcMain.handle("api-token:clear", ...) registration'
  )
  assert.match(
    src,
    /ipcMain\.handle\(\s*['"]api-token:get['"]/,
    'expected ipcMain.handle("api-token:get", ...) registration'
  )
})

test("main/index.js 引入 apiTokenStore 模块", async () => {
  const src = await readFile(MAIN_PATH, 'utf-8')
  assert.match(
    src,
    /from\s+['"].*lib\/apiTokenStore.*['"]/,
    'expected import { createTokenStore } from ".../lib/apiTokenStore..."'
  )
})
