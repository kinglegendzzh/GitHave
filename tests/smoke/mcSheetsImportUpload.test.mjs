import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('McSheetImport 0 v-* / 0 Material 色 + 非占位', async () => {
  const src = await readFile(
    R('src/renderer/src/components/MemoryCard/sheets/McSheetImport.vue'),
    'utf-8'
  )
  assert.doesNotMatch(src, /C6 接入中|占位/)
  const tpl = src.match(/<template>[\s\S]*?<\/template>/)[0]
  assert.equal((tpl.match(/<v-[a-z]/g) || []).length, 0)
  assert.equal((src.match(/color="(purple|orange|pink|teal|indigo)"/g) || []).length, 0)
  assert.match(src, /publicIndexStatus/, '公共索引徽章')
  assert.match(src, /importIndex/, '导入动作')
})

test('McSheetUpload 3 步向导 + 0 Material 色', async () => {
  const src = await readFile(
    R('src/renderer/src/components/MemoryCard/sheets/McSheetUpload.vue'),
    'utf-8'
  )
  assert.doesNotMatch(src, /C6 接入中|占位/)
  const tpl = src.match(/<template>[\s\S]*?<\/template>/)[0]
  assert.equal((tpl.match(/<v-[a-z]/g) || []).length, 0)
  assert.equal((src.match(/color="(purple|orange|pink|teal|indigo)"/g) || []).length, 0)
  assert.match(src, /subviews\.mcSheet\.upload\.step1/)
  assert.match(src, /subviews\.mcSheet\.upload\.step2/)
  assert.match(src, /subviews\.mcSheet\.upload\.confirmUpload/)
  assert.match(src, /proceedUpload/, '推进动作')
})

test('useMemoryCard 导入/上传方法已实现', async () => {
  const src = await readFile(R('src/renderer/src/composables/useMemoryCard.js'), 'utf-8')
  assert.match(src, /function openImportSheet/)
  assert.match(src, /function checkPublicIndexStatus/)
  assert.match(src, /function exportIndexForUpload/)
  assert.match(src, /function uploadIndexToServer/)
  assert.match(src, /repositories\/upload/, '上传 API')
  assert.match(src, /code === 'EXIST'/, 'EXIST 更新回退')
  assert.match(src, /tarGzFiles/, '导出 tar.gz')
})

test('★C6: v1 9 处 orange 在 v2 上传/导入流程清零', async () => {
  for (const f of [
    'src/renderer/src/components/MemoryCard/sheets/McSheetUpload.vue',
    'src/renderer/src/components/MemoryCard/sheets/McSheetImport.vue',
    'src/renderer/src/components/MemoryCard/McToolbar.vue'
  ]) {
    const src = await readFile(R(f), 'utf-8')
    assert.equal((src.match(/orange/g) || []).length, 0, `${f} 不应含 orange`)
  }
})

test('McToolbar 含导入/上传入口', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McToolbar.vue'), 'utf-8')
  assert.match(src, /openImportSheet/)
  assert.match(src, /openUploadSheet/)
})
