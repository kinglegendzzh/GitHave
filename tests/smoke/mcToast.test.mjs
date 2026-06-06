import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('McToast 渲染 toasts + 自动消失 + 0 v-*/Material', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McToast.vue'), 'utf-8')
  const tpl = src.match(/<template>[\s\S]*?<\/template>/)[0]
  assert.equal((tpl.match(/<v-[a-z]/g) || []).length, 0)
  assert.equal((src.match(/color="(purple|orange|pink)"/g) || []).length, 0)
  assert.match(src, /store\.toasts/, '渲染 toasts')
  assert.match(src, /dismissToast/, '可消除')
  assert.match(src, /setTimeout/, 'ttl 自动消失')
})

test('McRepoTable 行操作齐全（导出/排除/重置/删除）', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McRepoTable.vue'), 'utf-8')
  assert.match(src, /exportIndex\(repo\)/, '导出')
  assert.match(src, /openExclude\(repo\)/, '排除规则')
  assert.match(src, /resetIndex\(repo\)/, '重置')
  assert.match(src, /deleteIndex\(repo\)/, '删除')
  assert.doesNotMatch(src, /在 v1 操作|更多（v1）/, 'C7 后无 v1 逃生门残留')
})

test('useMemoryCard C7 行操作实现', async () => {
  const src = await readFile(R('src/renderer/src/composables/useMemoryCard.js'), 'utf-8')
  for (const [fn, sig] of [
    ['exportIndex', /tarGzFiles/],
    ['deleteIndex', /deleteIndexApi/],
    ['resetIndex', /resetIndexApi/],
    ['openExclude', /getExcludeApi/]
  ]) {
    const m = src.match(new RegExp(`async function ${fn}\\(repo\\)[\\s\\S]*?\\n  \\}`))
    assert.ok(m, `${fn} 实现存在`)
    assert.match(m[0], sig, `${fn} 调对应 API`)
  }
})

test('MemoryCardV2 挂载 McToast + ExcludeFileModal', async () => {
  const src = await readFile(R('src/renderer/src/views3/MemoryCardV2.vue'), 'utf-8')
  assert.match(src, /<McToast/)
  assert.match(src, /<ExcludeFileModal/, '复用 v1 ExcludeFileModal')
  assert.match(src, /excludeShow/)
})
