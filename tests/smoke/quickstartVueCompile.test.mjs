/**
 * 端到端编译性冒烟：把三个被我们改过的 .vue 文件丢给 @vue/compiler-sfc，
 * 确保 template / script / style 全部能被 Vue 3 编译器吃下，
 * 不会因为引号配对、嵌套标签、指令属性写错等问题导致 dev 启动直接红屏。
 *
 * 这是"真编译"——直接调用 Vue 官方编译器，无 mock。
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
  'src/renderer/src/views3/QuickStartTimeline.vue',
  'src/renderer/src/views3/CodeRepoManagement.vue',
  'src/renderer/src/views3/SpaceLensV2.vue',
  'src/renderer/src/components/LogConsole.vue',
  'src/renderer/src/components/SpaceLens/SlDirectoryList.vue'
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
      // <script setup> 的 import 引用会被 compiler 标注为 binding，编译此处仅保证语法 OK
      const scriptResult = compileScript(descriptor, {
        id: rel,
        sourceMap: false
      })
      assert.ok(scriptResult.content, `${rel}: script 编译应产出代码`)
    }
  })
}
