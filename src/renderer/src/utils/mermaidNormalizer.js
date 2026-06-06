/**
 * Mermaid 代码归一化 —— 修复 LLM 生成的 Mermaid 流程图常见崩溃源。
 *
 * 历史 bug：LLM 在节点标签里堆 HTML 标签 `<b>...</b>` + 嵌套 `[复杂]` 类
 *   中文短词标记，mermaid 严格模式直接 `Expecting 'SEMI'... got 'COMMA'` 解析失败。
 *   旧 normalizer 的引号补全正则会把 `<b>eval_xxx (核心, [复杂], [扇出5])</b>` 错切成
 *   `<b>eval_xxx (核心, [复杂"], [扇出5])</b>`（在嵌套 `[` 处提前断引号），雪上加霜。
 *
 * 本函数纯字符串处理，无 DOM / mermaid 依赖，可在 node 单元测试里直接跑。
 */

/**
 * @param {string} raw  原始（可能含 LLM 流式产出的）mermaid 代码
 * @returns {string}    归一化后可被 mermaid v10+ 直接 parse 的代码
 */
export function normalizeMermaidCode(raw) {
  if (!raw) return raw
  let code = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  // 零宽字符 / BOM（U+200B–U+200D + U+FEFF）
  code = code.replace(/[​-‍﻿]/g, '')
  // 行尾空格（保留换行）
  code = code.replace(/[^\S\n]+$/gm, '')
  // 全角括号 / 竖线 / 长破折号 → 半角
  code = code.replace(/（/g, '(').replace(/）/g, ')')
  code = code.replace(/｜/g, '|')
  code = code.replace(/[—–]/g, '-')
  // 节点 ID 与 `[` 之间空格收掉： `nodeA [...]` → `nodeA[...]`
  code = code.replace(/([A-Za-z0-9_:-]+)\s+\[/g, '$1[')
  // 箭头标签后的 ID 空格： `|nodeA [...]` → `|nodeA[...]`
  code = code.replace(/\|\s+([A-Za-z0-9_:-]+)\s*\[/g, '|$1[')

  // (1) 剥掉节点标签里 LLM 塞的 HTML 标签
  code = code.replace(/<\/?[a-zA-Z][^>\n]*>/g, '')

  // (2) 嵌套 `[中文]` → `(中文)`
  //   仅当前一字符不是 ID 字符时触发（避免误伤 `nodeId[label]` 的外层 `[]`）
  //   内容 ≤20、不含 `[ ] \n`，至少一个中文 (CJK Unified Ideographs U+4E00–U+9FFF)
  code = code.replace(
    /(?<![A-Za-z0-9_])\[([^\]\n[]{0,20}?[一-鿿][^\]\n[]{0,20}?)\]/g,
    '($1)'
  )

  // (3) 含半角括号的简单节点标签自动加引号
  //   排除嵌套 [、<、>，防止跨嵌套破坏（历史 bug 根源）
  code = code.replace(/\[(?!["`])([^\]\n<>[]*[()][^\]\n<>[]*)\]/g, '["$1"]')

  return code
}
