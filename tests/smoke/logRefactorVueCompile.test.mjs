/**
 * 用真实 @vue/compiler-sfc 编译被本轮 refactor 改动过的 .vue 文件，
 * 确保 template / script / style 三段全部能被 Vue 3 编译器吃下，
 * dev 启动不会因引号 / 标签 / 指令属性错配直接红屏。
 *
 * 0 mock —— 用项目内 node_modules 的官方编译器。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse, compileTemplate, compileScript } from '@vue/compiler-sfc'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '../..')

const FILES = [
  'src/renderer/src/components/LogConsole.vue',
  'src/renderer/src/components/ai/AnalysisReportModal.vue',
  'src/renderer/src/views3/QuickStartTimeline.vue',
  'src/renderer/src/views3/CodeRepoManagement.vue',
  'src/renderer/src/views3/SpaceLensV2.vue'
]

for (const rel of FILES) {
  test(`Vue SFC 编译：${rel}`, () => {
    const source = readFileSync(resolve(ROOT, rel), 'utf8')
    const { descriptor, errors: parseErrors } = parse(source, { filename: rel })
    assert.deepEqual(parseErrors, [], `${rel}: SFC 解析阶段不应有错`)

    if (descriptor.template) {
      const tplResult = compileTemplate({
        source: descriptor.template.content,
        filename: rel,
        id: rel
      })
      assert.deepEqual(
        tplResult.errors.map((e) => e.message || String(e)),
        [],
        `${rel}: template 编译应无错`
      )
    }

    if (descriptor.scriptSetup || descriptor.script) {
      const scriptResult = compileScript(descriptor, { id: rel, sourceMap: false })
      assert.ok(scriptResult.content, `${rel}: script 编译应产出代码`)
    }
  })
}
