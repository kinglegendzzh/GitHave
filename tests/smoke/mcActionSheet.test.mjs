import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('McActionSheet Teleport + ESC + kind 分发', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McActionSheet.vue'), 'utf-8')
  assert.match(src, /<Teleport\s+to="body"/)
  assert.match(src, /Escape/, 'ESC 关闭')
  assert.match(src, /defineAsyncComponent/, '懒加载 section')
  for (const k of ['build', 'import', 'upload']) {
    assert.match(src, new RegExp(`${k}:`), `kind ${k} 路由`)
  }
})

test('McSheetBuild 0 v-* / 0 Material 色（清 purple/pink/primary chip）', async () => {
  const src = await readFile(
    R('src/renderer/src/components/MemoryCard/sheets/McSheetBuild.vue'),
    'utf-8'
  )
  const tpl = src.match(/<template>[\s\S]*?<\/template>/)[0]
  assert.equal((tpl.match(/<v-[a-z]/g) || []).length, 0)
  assert.equal((src.match(/color="(purple|orange|pink|teal|indigo)"/g) || []).length, 0)
  assert.match(src, /mc-badge/, 'token 徽章替换 chip')
  assert.match(src, /data-tone/, 'tone 驱动')
})

test('useMemoryCard.prepareBuild/buildIndex 已实现', async () => {
  const src = await readFile(R('src/renderer/src/composables/useMemoryCard.js'), 'utf-8')
  assert.match(src, /classifyRepoSize/, 'prepareBuild 用规模分类')
  assert.match(src, /openSheet\('build'/, '打开 build sheet')
  const fn = src.match(/async function buildIndex\(\)[\s\S]*?\n  \}/)
  assert.ok(fn, 'buildIndex 实现')
  assert.match(fn[0], /updateExcludeApi/, 'updateExcludeApi')
  assert.match(fn[0], /buildIndexApi/, '调构建 API')
})

test('★C5: v1 14 处 Material 色中 purple/pink 已在 v2 表格清零', async () => {
  // 仓库状态徽章(已全量构建 purple / 开始构建 pink) → token tone
  const status = await readFile(R('src/renderer/src/utils/memoryCardStatus.js'), 'utf-8')
  assert.equal((status.match(/'purple'|'pink'/g) || []).length, 0)
  const table = await readFile(R('src/renderer/src/components/MemoryCard/McRepoTable.vue'), 'utf-8')
  assert.equal((table.match(/color="(purple|pink)"/g) || []).length, 0)
})

test('McRepoTable 构建按钮走 prepareBuild（不再纯 v1 逃生门）', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McRepoTable.vue'), 'utf-8')
  assert.match(src, /prepareBuild\(repo\)/, '构建按钮调 prepareBuild')
})
