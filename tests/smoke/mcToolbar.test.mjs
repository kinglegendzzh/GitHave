import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('McToolbar 0 v-* / 0 Material 色', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McToolbar.vue'), 'utf-8')
  const tpl = src.match(/<template>[\s\S]*?<\/template>/)[0]
  assert.equal((tpl.match(/<v-[a-z]/g) || []).length, 0)
  assert.equal((src.match(/color="(purple|orange|pink|teal|indigo)"/g) || []).length, 0)
})

test('McToolbar 含跳仓库/搜索/刷新', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McToolbar.vue'), 'utf-8')
  assert.match(src, /jumpToRepo/)
  assert.match(src, /searchQuery/)
  assert.match(src, /fetchRepositories\(true\)/, '刷新调 fetchRepositories(true)')
})

test('MemoryCardV2 接入 McToolbar + startAutoRefresh', async () => {
  const src = await readFile(R('src/renderer/src/views3/MemoryCardV2.vue'), 'utf-8')
  assert.match(src, /McToolbar/)
  assert.match(src, /startAutoRefresh/)
  assert.match(src, /stopAutoRefresh/, 'unmount 停轮询')
})
