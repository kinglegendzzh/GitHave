import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FM_YAML = path.resolve(__dirname, '../../bin/fm.example.yaml')

/**
 * 极简 yaml 子树读取：定位 `zvec_config:` 行，收集后续缩进相同或更深的行
 * 直到下一个顶层键。返回该子段的原始字符串。
 */
async function readZvecConfigBlock() {
  const raw = await readFile(FM_YAML, 'utf-8')
  const lines = raw.split(/\r?\n/)
  const startIdx = lines.findIndex((l) => /^zvec_config\s*:/.test(l))
  if (startIdx < 0) return null

  // 单行紧凑形式 `zvec_config: {}` 也算
  const startLine = lines[startIdx]
  const inlineMatch = startLine.match(/^zvec_config\s*:\s*(.+)$/)
  if (inlineMatch && inlineMatch[1].trim() !== '' && !inlineMatch[1].trim().startsWith('#')) {
    return { inline: inlineMatch[1].trim(), body: '' }
  }

  // 块形式：收集后续以空格/制表符开头的连续行
  const body = []
  for (let i = startIdx + 1; i < lines.length; i++) {
    const l = lines[i]
    if (/^[A-Za-z_]/.test(l)) break // 下一个顶层键
    if (l.trim() === '') continue
    body.push(l)
  }
  return { inline: '', body: body.join('\n') }
}

test('bin/fm.example.yaml::zvec_config 不再是空对象', async () => {
  const block = await readZvecConfigBlock()
  assert.ok(block, 'zvec_config not found in fm.yaml')
  const isEmptyInline = block.inline === '{}' || block.inline === '~' || block.inline === 'null'
  const hasBody = block.body.length > 0
  assert.ok(
    !isEmptyInline && hasBody,
    `zvec_config should have explicit fields, got inline=${JSON.stringify(block.inline)} body.len=${block.body.length}`
  )
})

test('bin/fm.example.yaml::zvec_config 6 字段齐全 + engine=faiss', async () => {
  const block = await readZvecConfigBlock()
  assert.ok(block, 'zvec_config not found')
  const body = block.body
  for (const k of [
    'engine',
    'dimension',
    'metric_type',
    'python_path',
    'query_threads',
    'optimize_on_build'
  ]) {
    assert.match(body, new RegExp(`^\\s+${k}\\s*:`, 'm'), `missing field: ${k}`)
  }
  // engine 值
  assert.match(
    body,
    /^\s+engine\s*:\s*['"]?faiss['"]?\s*$/m,
    'engine must be faiss (default per spec-006)'
  )
})
