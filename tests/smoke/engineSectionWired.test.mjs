import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SEC = path.resolve(
  __dirname,
  '../../src/renderer/src/views3/sections/EngineConfigSection.vue'
)

test('EngineConfigSection.vue 存在且引入 useEngineConfig', async () => {
  const src = await readFile(SEC, 'utf-8')
  assert.match(src, /from\s+['"][^'"]*useEngineConfig[^'"]*['"]/)
  assert.match(src, /useEngineConfig\s*\(\s*\)/, 'expected useEngineConfig() call in setup')
})

test('EngineConfigSection.vue 含 6 字段控件标识', async () => {
  const src = await readFile(SEC, 'utf-8')
  // engine 单选
  assert.match(src, /v-radio-group|v-btn-toggle/, 'expected radio/toggle for engine')
  // metric_type 选择
  assert.match(src, /v-select/, 'expected v-select for metric_type')
  // dimension / query_threads / python_path
  assert.match(src, /v-text-field|v-number-input/, 'expected text/number inputs')
  // optimize_on_build
  assert.match(src, /v-switch/, 'expected v-switch for optimize_on_build')
})

test('EngineConfigSection.vue 含红横幅条件渲染 (isDirty)', async () => {
  const src = await readFile(SEC, 'utf-8')
  assert.match(
    src,
    /v-alert[\s\S]{0,200}(isDirty|engine\s*!==|needRebuild)/,
    'expected conditional <v-alert> warning tied to isDirty / engine 差异'
  )
})

test('EngineConfigSection.vue 含保存按钮 + 调 saveAndRestart', async () => {
  const src = await readFile(SEC, 'utf-8')
  assert.match(src, /saveAndRestart/, 'expected saveAndRestart call from save button handler')
})

test('EngineConfigSection.vue 含取消/回滚按钮', async () => {
  const src = await readFile(SEC, 'utf-8')
  assert.match(src, /rollback/, 'expected rollback() handler for cancel button')
})
