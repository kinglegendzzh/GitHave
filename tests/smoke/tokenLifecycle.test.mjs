import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')

async function read(p) {
  return readFile(path.resolve(ROOT, p), 'utf-8')
}

// ── T15: 登录回调路径调 syncTokenToMain / window.electron.setApiToken ─

const LOGIN_CALLBACK_SITES = [
  'src/renderer/src/views/MemoryCard.vue',
  'src/renderer/src/views3/OnboardingGuide.vue',
  'src/renderer/src/views3/ModelConfig.vue',
  'src/renderer/src/components/MainLayout.vue'
]

for (const file of LOGIN_CALLBACK_SITES) {
  test(`登录回调站点 ${path.basename(file)} 同步 token 到 main`, async () => {
    const src = await read(file)
    const hasHelperImport = /githaveTokenSync/.test(src)
    const hasDirectCall = /window\.electron\.setApiToken/.test(src)
    assert.ok(
      hasHelperImport || hasDirectCall,
      `${file}: expected import from githaveTokenSync OR direct window.electron.setApiToken call`
    )
  })
}

// ── T17: 登出路径调 clearTokenInMain / window.electron.clearApiToken ─

const LOGOUT_SITES = [
  'src/renderer/src/views/MemoryCard.vue',
  'src/renderer/src/views3/ModelConfig.vue'
]

for (const file of LOGOUT_SITES) {
  test(`登出站点 ${path.basename(file)} 清 main 进程 token`, async () => {
    const src = await read(file)
    const hasHelperImport = /clearTokenInMain|githaveTokenSync/.test(src)
    const hasDirectCall = /window\.electron\.clearApiToken/.test(src)
    assert.ok(
      hasHelperImport || hasDirectCall,
      `${file}: expected import clearTokenInMain OR direct window.electron.clearApiToken call`
    )
  })
}

// ── T19: 应用启动 restoreTokenAtStartup ─

test('App.vue 启动时调用 restoreTokenAtStartup', async () => {
  const src = await read('src/renderer/src/App.vue')
  assert.match(
    src,
    /restoreTokenAtStartup/,
    'App.vue must call restoreTokenAtStartup at startup'
  )
})
