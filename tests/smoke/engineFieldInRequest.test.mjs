import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const API_PATH = path.resolve(__dirname, '../../src/renderer/src/service/api.js')

test('service/api.js 不再含 faiss: true 字面量', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  assert.doesNotMatch(
    src,
    /faiss:\s*true/,
    'all `faiss: true` should be removed (server ignores the field anyway)'
  )
})

test('service/api.js 引入 getCurrentEngine 或 useEngineConfig', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  assert.match(
    src,
    /from\s+['"][^'"]*useEngineConfig[^'"]*['"]/,
    'expected import from .../composables/useEngineConfig'
  )
  assert.match(
    src,
    /getCurrentEngine\s*\(/,
    'expected calls to getCurrentEngine() inside request bodies'
  )
})

test('buildIndex / searchCode / incrementalIndex 函数体含 engine 字段', async () => {
  const src = await readFile(API_PATH, 'utf-8')
  for (const fn of ['buildIndex', 'searchCode', 'incrementalIndex']) {
    const m = src.match(new RegExp(`export\\s+function\\s+${fn}\\s*\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`))
    assert.ok(m, `${fn} not found`)
    assert.match(
      m[0],
      /engine:/,
      `${fn} body must inject engine: in request payload`
    )
  }
})
