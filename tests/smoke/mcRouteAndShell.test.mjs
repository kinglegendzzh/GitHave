import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('router 含 /scan-v2 → MemoryCardV2', async () => {
  const src = await readFile(R('src/renderer/src/router/index.js'), 'utf-8')
  assert.match(src, /['"]\/scan-v2['"]/, 'expected /scan-v2 path')
  assert.match(src, /MemoryCardV2/, 'expected MemoryCardV2 component import')
})

test('MemoryCardV2.vue 存在且引入 useMemoryCard', async () => {
  const src = await readFile(R('src/renderer/src/views3/MemoryCardV2.vue'), 'utf-8')
  assert.match(src, /useMemoryCard/, 'expected useMemoryCard import/usage')
  assert.match(src, /McEmptyState|McAlphaBanner/, 'expected at least skeleton subcomponents')
})

test('McEmptyState 含逃生门（在 v1 打开）', async () => {
  const src = await readFile(
    R('src/renderer/src/components/MemoryCard/McEmptyState.vue'),
    'utf-8'
  )
  assert.match(src, /scan-legacy|v1|legacy/i, 'expected escape hatch to v1')
})

test('v1 MemoryCard.vue 未被改动（仍含 v-data-table 等 v1 标志）', async () => {
  const src = await readFile(R('src/renderer/src/views/MemoryCard.vue'), 'utf-8')
  // v1 必须保持原样（不能误删）；这里只断言它还在且是 v1 形态
  assert.match(src, /v-data-table|importIndexFromGithave|uploadIndexToGithave/, 'v1 must stay intact')
})
