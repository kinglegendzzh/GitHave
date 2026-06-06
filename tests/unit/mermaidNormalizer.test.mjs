/**
 * Mermaid 代码归一化单元测试。
 *
 * 全真操作 —— 直接 import 真实 utils/mermaidNormalizer，覆盖：
 *   - 历史 bug 复现样本（LLM 输出的 `<b>eval (核心, [复杂], [扇出5])</b>`）
 *   - 所有 7 条 normalize 规则的正/反例
 *   - 边界：空、null、长字符串、混合全/半角
 *
 * 关键验证：所有输出能通过 mermaid 语法的基本形状检查（无嵌套未配对 [ ]、
 * 无 HTML 残留、引号匹配）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { normalizeMermaidCode } from '../../src/renderer/src/utils/mermaidNormalizer.js'

// ── 历史 bug 复现样本 ────────────────────────────────
test('历史 bug：<b>eval_xxx (核心, [复杂], [扇出5])</b> 不再被错切', () => {
  const buggy = `graph TB
    node_interface2[<b>eval_sequence_in_chunks (核心, [复杂], [扇出5])</b>]`
  const out = normalizeMermaidCode(buggy)
  // 不应出现 `[复杂"]` 这种错切产物
  assert.doesNotMatch(out, /\[复杂"\]/, '不应包含 [复杂"] 错切引号')
  // HTML 标签必须剥掉
  assert.doesNotMatch(out, /<b>|<\/b>/, '<b>/</b> 应被剥掉')
  // 嵌套 [复杂] [扇出5] 应转成 (复杂) (扇出5)
  assert.match(out, /\(复杂\)/)
  assert.match(out, /\(扇出5\)/)
})

test('用户原始崩溃样本：完整 5 行 node_interface', () => {
  const sample = `graph TB
    node_interface[<b>接口层：RWKVModel (核心)</b>]
    node_interface2[<b>eval_sequence_in_chunks (核心, [复杂], [扇出5])</b>]
    node_interface3[<b>eval_sequence (核心, [复杂], [扇出5])</b>]
    node_interface4[<b>eval (核心, [复杂], [扇出5])</b>]
    node_interface5[<b>free (核心)</b>]`
  const out = normalizeMermaidCode(sample)
  assert.doesNotMatch(out, /<b>|<\/b>/, '所有 <b> 应被剥掉')
  assert.doesNotMatch(out, /\[复杂"\]/, '不应出现错切引号')
  // 节点形态：方括号内应是带引号的完整 label
  assert.match(out, /node_interface2\["[^"]*\(核心, \(复杂\), \(扇出5\)\)"\]/)
})

// ── 各 normalize 规则 ────────────────────────────────
test('CRLF / CR → LF', () => {
  assert.equal(normalizeMermaidCode('a\r\nb\rc'), 'a\nb\nc')
})

test('行尾空格被吃掉，换行保留', () => {
  assert.equal(normalizeMermaidCode('foo   \nbar\t\n'), 'foo\nbar\n')
})

test('全角括号 → 半角', () => {
  assert.equal(normalizeMermaidCode('A（核心）'), 'A(核心)')
})

test('全角竖线 → 半角', () => {
  assert.equal(normalizeMermaidCode('A｜B'), 'A|B')
})

test('长破折号 / em-dash → 半角连字符', () => {
  assert.equal(normalizeMermaidCode('A—B'), 'A-B')
  assert.equal(normalizeMermaidCode('A–B'), 'A-B')
})

test('节点 ID 与 [ 之间空格被收掉', () => {
  assert.equal(normalizeMermaidCode('nodeA [label]'), 'nodeA[label]')
})

test('箭头标签后 |id [...] → |id[...]', () => {
  const input = 'A -->|note| nodeB [label]'
  const out = normalizeMermaidCode(input)
  assert.match(out, /nodeB\[label\]/)
})

test('HTML 标签 <b>/<i>/<span> 全部剥掉', () => {
  const input = 'A[<b>bold</b> <i>italic</i> <span class="x">span</span>]'
  const out = normalizeMermaidCode(input)
  assert.doesNotMatch(out, /<\/?[a-zA-Z]/)
  assert.match(out, /A\["?bold italic span"?\]/)
})

test('嵌套 [中文] → (中文)（前置非 ID 字符场景）', () => {
  // 注意：normalize 会先把 "ID + 空格 + [" 收成 "ID["，
  // 此时若前置字符是字母（hello），嵌套替换会被守卫规则忽略——避免误改外层节点定义。
  // 测试样本两个 [中文] 前置字符都是空格/标点，确保都能命中。
  const input = '注释 [复杂], 提示 [扇出5]'
  const out = normalizeMermaidCode(input)
  assert.match(out, /\(复杂\)/)
  assert.match(out, /\(扇出5\)/)
})

test('节点定义外层 [label] 不被误改成 (label)', () => {
  // 节点 ID 紧跟 [，前一字符是字母，不应触发嵌套替换
  const input = 'nodeA[复杂]'
  const out = normalizeMermaidCode(input)
  // 必须保留 nodeA[...]，但内部"复杂"含半角括号 0 → 不触发引号规则
  // 不能变成 nodeA(复杂)
  assert.match(out, /nodeA\[/)
  assert.doesNotMatch(out, /nodeA\(复杂\)/)
})

test('节点标签含半角括号 → 自动加引号', () => {
  const input = 'A[some (label) text]'
  const out = normalizeMermaidCode(input)
  assert.match(out, /A\["some \(label\) text"\]/)
})

test('节点标签嵌套 [、<、> → 不加引号（避免历史错切）', () => {
  const input = 'A[xxx [yyy], [zzz]]'
  const out = normalizeMermaidCode(input)
  // 不应出现错切的引号在 [yyy 前
  assert.doesNotMatch(out, /A\["xxx \[yyy"\]/)
})

test('多行混合 LLM 流式输出实战样本', () => {
  const input = `graph TB
  A[<b>start</b>]
  B[<b>middle (核心)</b>]
  A -.->|箭头说明| B
  end_node[<b>end (核心, [复杂])</b>]`
  const out = normalizeMermaidCode(input)
  assert.doesNotMatch(out, /<\/?[a-zA-Z]/, '不应残留 HTML')
  assert.match(out, /A\[start\]/, '简单节点保留方括号')
  assert.match(out, /B\["middle \(核心\)"\]/, '带括号节点加引号')
  assert.match(out, /\(复杂\)/, '嵌套 [复杂] 转 (复杂)')
})

// ── 边界 ──────────────────────────────────────────────
test('空字符串原样返回', () => {
  assert.equal(normalizeMermaidCode(''), '')
})

test('null / undefined 原样返回', () => {
  assert.equal(normalizeMermaidCode(null), null)
  assert.equal(normalizeMermaidCode(undefined), undefined)
})

test('没有任何 normalize 触发条件的纯文本不变', () => {
  const input = 'graph TB\nA --> B'
  assert.equal(normalizeMermaidCode(input), input)
})

test('零宽字符 / BOM 被去掉', () => {
  const input = 'graph​ TB‌\nA﻿--> B'
  const out = normalizeMermaidCode(input)
  assert.doesNotMatch(out, /[​-‍﻿]/)
  assert.match(out, /graph TB/)
})

test('节点 ID 含连字符 / 冒号 / 数字', () => {
  const input = 'node-1 [label]\nnode:2 [label2]\nnode_3 [label3]'
  const out = normalizeMermaidCode(input)
  assert.match(out, /node-1\[label\]/)
  assert.match(out, /node:2\[label2\]/)
  assert.match(out, /node_3\[label3\]/)
})

test('幂等：normalize(normalize(x)) === normalize(x)', () => {
  const input = `graph TB
  A[<b>foo (核心, [复杂])</b>]
  B[bar]`
  const first = normalizeMermaidCode(input)
  const second = normalizeMermaidCode(first)
  assert.equal(first, second, 'normalize 应是幂等的')
})

test('大型输入（1000 节点）性能 & 不崩', () => {
  const lines = ['graph TB']
  for (let i = 0; i < 1000; i++) lines.push(`n${i}[<b>label ${i}</b>]`)
  const input = lines.join('\n')
  const start = Date.now()
  const out = normalizeMermaidCode(input)
  const elapsed = Date.now() - start
  assert.doesNotMatch(out, /<\/?[a-zA-Z]/, '1000 节点也应全部剥 HTML')
  assert.ok(elapsed < 1000, `1000 节点应在 1 秒内处理完，实际 ${elapsed}ms`)
})
