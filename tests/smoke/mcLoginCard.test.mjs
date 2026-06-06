import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('McLoginCard 0 v-* / 0 Material/Ant 色名', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McLoginCard.vue'), 'utf-8')
  const tpl = src.match(/<template>[\s\S]*?<\/template>/)[0]
  assert.equal((tpl.match(/<v-[a-z]/g) || []).length, 0, '无 Vuetify')
  assert.equal((tpl.match(/<a-[a-z]/g) || []).length, 0, '无 Ant Design 组件')
  assert.equal(
    (src.match(/color="(purple|orange|pink|teal|indigo|blue|geekblue|gold)"/g) || []).length,
    0,
    '无 Material/Ant 色名'
  )
})

test('McLoginCard 三态：已登录/过期/未登录推广', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McLoginCard.vue'), 'utf-8')
  assert.match(src, /已登录/)
  assert.match(src, /已过期|登录已过期/)
  assert.match(src, /推广|赚取 tokens|立即登录/)
  assert.match(src, /maskedToken/, 'token 脱敏显示')
})

test('★spec-005 耦合：logout 调 clearTokenInMain', async () => {
  const src = await readFile(R('src/renderer/src/composables/useMemoryCard.js'), 'utf-8')
  const fn = src.match(/async function logout\(\)[\s\S]*?\n  \}/)
  assert.ok(fn, 'logout 函数存在')
  assert.match(fn[0], /clearTokenInMain/, 'logout 必须调 clearTokenInMain')
  assert.match(fn[0], /githaveTokenSync/, '从 githaveTokenSync 引入')
  // 还要清 config api + 重启服务（spec-005 完整链路）
  assert.match(fn[0], /default_cloud_model\.api/, '清 config api')
  assert.match(fn[0], /stopApp|startApp/, '重启服务')
})

test('★spec-005 耦合：handleProtocolCallback 调 syncTokenToMain', async () => {
  const src = await readFile(R('src/renderer/src/composables/useMemoryCard.js'), 'utf-8')
  const fn = src.match(/async function handleProtocolCallback[\s\S]*?\n  \}/)
  assert.ok(fn, 'handleProtocolCallback 函数存在')
  assert.match(fn[0], /syncTokenToMain/, '必须调 syncTokenToMain')
  assert.match(fn[0], /githave_login_data/, '写 localStorage')
  assert.match(fn[0], /isProcessingLogin/, '重复触发守卫')
})

test('MemoryCardV2 注册 githave-login-success 监听 + checkGithaveLoginStatus', async () => {
  const src = await readFile(R('src/renderer/src/views3/MemoryCardV2.vue'), 'utf-8')
  assert.match(src, /githave-login-success/)
  assert.match(src, /addEventListener\('githave-login-success'/)
  assert.match(src, /removeEventListener\('githave-login-success'/, 'unmount 清监听')
  assert.match(src, /checkGithaveLoginStatus/)
})
