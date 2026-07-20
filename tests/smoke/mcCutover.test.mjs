import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('★C8 cutover：/scan → MemoryCardV2', async () => {
  const src = await readFile(R('src/renderer/src/router/index.js'), 'utf-8')
  // /scan 块的 component 应指向 MemoryCardV2
  const scanBlock = src.match(/path:\s*'\/scan'[\s\S]{0,200}?component:[^\n]+/)
  assert.ok(scanBlock, '/scan 路由块存在')
  assert.match(scanBlock[0], /MemoryCardV2/, '/scan 默认 v2')
})

test('★C8: /scan-legacy → v1 MemoryCard 保留回退', async () => {
  const src = await readFile(R('src/renderer/src/router/index.js'), 'utf-8')
  assert.match(src, /name:\s*'scanLegacy'/, '保留 scanLegacy 路由')
  const legacyBlock = src.match(/path:\s*'\/scan-legacy'[\s\S]{0,200}?component:[^\n]+/)
  assert.ok(legacyBlock, '/scan-legacy 块存在')
  assert.match(legacyBlock[0], /views\/MemoryCard\.vue/, 'v1 在 scan-legacy')
})

test('C8: banner 仅在 /scan-v2 alias 显示（GA 默认无 banner）', async () => {
  const src = await readFile(R('src/renderer/src/views3/MemoryCardV2.vue'), 'utf-8')
  assert.match(src, /showBanner/, '条件 banner')
  assert.match(src, /route\.name === 'scanV2'/, '仅 alias 显示')
  assert.match(src, /v-if="showBanner"/, 'banner 条件渲染')
})

test('★最终：v1 MemoryCard.vue 整轮零改动（仍是 v1 形态）', async () => {
  const src = await readFile(R('src/renderer/src/views/MemoryCard.vue'), 'utf-8')
  // v1 标志仍在
  assert.match(src, /v-data-table/, 'v1 v-data-table 保留')
  assert.match(src, /importIndexFromGithave/, 'v1 函数保留')
  assert.match(src, /uploadIndexToServer/, 'v1 上传保留')
})
