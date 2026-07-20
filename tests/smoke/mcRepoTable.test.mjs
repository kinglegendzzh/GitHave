import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const R = (p) => path.resolve(__dirname, '../../', p)

test('McRepoTable 0 个 Vuetify v-* / 0 Material 色', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McRepoTable.vue'), 'utf-8')
  const tpl = src.match(/<template>[\s\S]*?<\/template>/)[0]
  assert.equal((tpl.match(/<v-[a-z]/g) || []).length, 0, '不应含 v-* 组件')
  assert.equal(
    (src.match(/color="(purple|orange|pink|teal|indigo)"/g) || []).length,
    0,
    '不应含 Material 色名'
  )
})

test('McRepoTable 含状态/进度/操作列 + token 徽章', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McRepoTable.vue'), 'utf-8')
  assert.match(src, /subviews\.mc\.table\.colStatus/, '状态列表头走 i18n key')
  assert.match(src, /subviews\.mc\.table\.colProgress/, '进度列表头走 i18n key')
  assert.match(src, /repoStatus/, '用 repoStatus 纯函数')
  assert.match(src, /repoProgressPercent/, '用 repoProgressPercent')
  assert.match(src, /mc-badge/, 'token 徽章')
  assert.match(src, /data-tone/, 'tone 属性驱动')
})

test('McRepoTable 行操作全接入（C7：构建/导出/排除/重置/删除）', async () => {
  const src = await readFile(R('src/renderer/src/components/MemoryCard/McRepoTable.vue'), 'utf-8')
  assert.match(src, /prepareBuild\(repo\)/, '构建走 sheet')
  assert.match(src, /exportIndex\(repo\)/, '导出')
  assert.match(src, /resetIndex\(repo\)/, '重置')
  assert.match(src, /deleteIndex\(repo\)/, '删除')
  // C7 后不再有 v1 逃生门
  assert.doesNotMatch(src, /openInLegacy|在 v1 操作/, 'C7 后无逃生门')
})

test('useMemoryCard.fetchRepositories 已实现（非空 stub）', async () => {
  const src = await readFile(R('src/renderer/src/composables/useMemoryCard.js'), 'utf-8')
  assert.match(src, /listRepos\(\)/, 'fetchRepositories 调 listRepos')
  assert.match(src, /checkMemoryFlashStatus/, '检查索引状态')
  assert.match(src, /repos\.value = await Promise\.all/, '写入 repos')
})
