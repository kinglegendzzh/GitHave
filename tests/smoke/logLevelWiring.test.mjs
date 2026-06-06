/**
 * 主进程 + 渲染端 log 处理链路的端到端配线冒烟。
 *
 * 不启动 Electron，但断言四个关键文件确实从 utils 模块导入了归一化函数，
 * 避免回归时把 inline 重新写回去，造成两套不同的 fm_http→fm 映射规则。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '../..')

function read(rel) {
  return readFileSync(resolve(ROOT, rel), 'utf8')
}

// ── src/main/index.js → utils/logLevel ────────────────
test('main/index.js: import ./utils/logLevel.js（ESM，构建可内联）', () => {
  const src = read('src/main/index.js')
  // 改用静态 ESM import（运行时 require 在 ESM 主进程不会被 rollup 打进 bundle）
  assert.match(src, /import\s*\{[^}]*parseLogLevel[^}]*\}\s*from\s*['"]\.\/utils\/logLevel\.js['"]/)
  assert.match(src, /\bparseLogLevel\b/)
  assert.match(src, /\bnormalizeServiceTag\b/)
  // 不应再有运行时相对 require
  assert.doesNotMatch(src, /require\(['"]\.\/utils\/logLevel['"]\)/)
})

test('main/index.js: 不再 inline 定义 parseLogLevel / normalizeServiceTag', () => {
  const src = read('src/main/index.js')
  assert.doesNotMatch(src, /function\s+parseLogLevel\s*\(/)
  assert.doesNotMatch(src, /function\s+normalizeServiceTag\s*\(/)
})

test('main/index.js: spawnAndTrack stdout/stderr 用 parseLogLevel', () => {
  const src = read('src/main/index.js')
  // 至少 4 处调用：spawnAndTrack stdout/stderr + start-child-process-log 两处
  const matches = src.match(/parseLogLevel\(/g) || []
  assert.ok(matches.length >= 4, `parseLogLevel 调用次数应 >= 4，实际 ${matches.length}`)
})

test('main/index.js: 子进程日志走 normalizeServiceTag(proc.tag)', () => {
  const src = read('src/main/index.js')
  // 至少 4 处：spawnAndTrack 两处 + start-child-process-log 两处
  const matches = src.match(/normalizeServiceTag\(/g) || []
  assert.ok(matches.length >= 4, `normalizeServiceTag 调用次数应 >= 4，实际 ${matches.length}`)
})

// ── LogConsole.vue → utils/logServiceMap ─────────────
test('LogConsole.vue: import mapServiceKey + normalizeLevel from utils/logServiceMap', () => {
  const src = read('src/renderer/src/components/LogConsole.vue')
  assert.match(src, /from ['"]\.\.\/utils\/logServiceMap['"]/)
  assert.match(src, /\bmapServiceKey\b/)
  assert.match(src, /\bnormalizeLevel\b/)
})

test('LogConsole.vue: 不再 inline 定义 mapServiceKey / normalizeLevel', () => {
  const src = read('src/renderer/src/components/LogConsole.vue')
  assert.doesNotMatch(src, /function\s+mapServiceKey\s*\(/)
  assert.doesNotMatch(src, /function\s+normalizeLevel\s*\(/)
})

test('LogConsole.vue: SERVICES 三档（electron / fm / botgo）保留', () => {
  const src = read('src/renderer/src/components/LogConsole.vue')
  assert.match(src, /key:\s*['"]electron['"]/)
  assert.match(src, /key:\s*['"]fm['"]/)
  assert.match(src, /key:\s*['"]botgo['"]/)
})

// ── AnalysisReportModal.vue → utils/mermaidNormalizer ─
test('AnalysisReportModal.vue: import normalizeMermaidCode', () => {
  const src = read('src/renderer/src/components/ai/AnalysisReportModal.vue')
  assert.match(src, /from ['"]\.\.\/\.\.\/utils\/mermaidNormalizer['"]/)
  assert.match(src, /\bnormalizeMermaidCode\b/)
})

test('AnalysisReportModal.vue: 不再 inline 定义 normalizeMermaidCode', () => {
  const src = read('src/renderer/src/components/ai/AnalysisReportModal.vue')
  assert.doesNotMatch(src, /function\s+normalizeMermaidCode\s*\(/)
})

test('AnalysisReportModal.vue: renderMermaidOnce 流程仍调 normalizeMermaidCode', () => {
  const src = read('src/renderer/src/components/ai/AnalysisReportModal.vue')
  // 应至少有一处实际调用（不只是 import）
  const matches = src.match(/normalizeMermaidCode\s*\(/g) || []
  assert.ok(matches.length >= 1, `normalizeMermaidCode 调用次数应 >= 1，实际 ${matches.length}`)
})

// ── utils 模块导出契约 ────────────────────────────────
test('utils/logServiceMap: 公共导出齐全', async () => {
  const mod = await import(
    'file://' + resolve(ROOT, 'src/renderer/src/utils/logServiceMap.js')
  )
  assert.equal(typeof mod.mapServiceKey, 'function')
  assert.equal(typeof mod.normalizeLevel, 'function')
  assert.ok(mod._internals?.SERVICE_KEYS)
})

test('utils/mermaidNormalizer: 公共导出齐全', async () => {
  const mod = await import(
    'file://' + resolve(ROOT, 'src/renderer/src/utils/mermaidNormalizer.js')
  )
  assert.equal(typeof mod.normalizeMermaidCode, 'function')
})

test('main/utils/logLevel: 三个函数齐全（ESM）', async () => {
  const mod = await import(resolve(ROOT, 'src/main/utils/logLevel.js'))
  assert.equal(typeof mod.parseLogLevel, 'function')
  assert.equal(typeof mod.normalizeServiceTag, 'function')
  assert.equal(typeof mod.toWinstonLevel, 'function')
})
