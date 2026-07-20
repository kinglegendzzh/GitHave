import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const MODEL_CONFIG = path.resolve(__dirname, '../../src/renderer/src/views3/ModelConfig.vue')

test('ModelConfig.vue 引入 EngineConfigSection', async () => {
  const src = await readFile(MODEL_CONFIG, 'utf-8')
  assert.match(
    src,
    /from\s+['"][^'"]*sections\/EngineConfigSection[^'"]*['"]/,
    'expected import from ./sections/EngineConfigSection.vue'
  )
})

test('ModelConfig.vue 在 template 中使用 EngineConfigSection 组件', async () => {
  const src = await readFile(MODEL_CONFIG, 'utf-8')
  assert.match(
    src,
    /<EngineConfigSection\b|<engine-config-section\b/,
    'expected <EngineConfigSection /> usage in template'
  )
})
