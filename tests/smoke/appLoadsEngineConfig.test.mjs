import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APP_VUE = path.resolve(__dirname, '../../src/renderer/src/App.vue')

test('App.vue 引入 useEngineConfig', async () => {
  const src = await readFile(APP_VUE, 'utf-8')
  assert.match(
    src,
    /from\s+['"][^'"]*useEngineConfig[^'"]*['"]/,
    'App.vue must import useEngineConfig'
  )
})

test('App.vue mounted 时调 load()', async () => {
  const src = await readFile(APP_VUE, 'utf-8')
  assert.match(
    src,
    /useEngineConfig\(\)[\s\S]{0,200}\.load\(\)/,
    'expected useEngineConfig().load() call (likely inside mounted)'
  )
})
