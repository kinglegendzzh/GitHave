/**
 * D3 图表主题读取与订阅工具
 * spec-001 T14。
 *
 * 用途：让 ModuleGraphs / SpaceLens 的 D3 渲染代码从 CSS 变量 (--gh-graph-*)
 * 读取色板，而非硬编码 hex/oklch 字面量。支持 light/dark 主题切换。
 *
 * 用法：
 *   import { readGraphTheme, subscribeTheme } from '@/utils/moduleGraphTheme'
 *
 *   // 一次性读取（适用于 D3 渲染入口）
 *   const theme = readGraphTheme()
 *   svg.selectAll('.node').style('fill', d => theme.nodes[d.depth % theme.nodes.length])
 *
 *   // 订阅主题切换（监听 <html data-theme> 属性变化）
 *   const unsub = subscribeTheme((newTheme) => {
 *     renderGraph(newTheme)  // 重画
 *   })
 *   // 卸载时 unsub()
 *
 * @typedef {Object} GraphTheme
 * @property {string} bg           背景色
 * @property {string} edge         边线（弱）
 * @property {string} edgeStrong   边线（强）
 * @property {string} label        label 字色（主）
 * @property {string} labelSecondary  label 字色（次）
 * @property {string[]} nodes      节点 6 阶梯度
 * @property {string} selected     选中态
 * @property {string} hoverRing    hover 高亮环
 */

/**
 * 从 :root CSS 变量读取所有 --gh-graph-* 当前生效值。
 * 自动响应 data-theme 切换（getComputedStyle 总取当前主题值）。
 *
 * @returns {GraphTheme}
 */
export function readGraphTheme() {
  if (typeof document === 'undefined') {
    // SSR 兜底
    return DEFAULT_LIGHT_THEME
  }
  const css = getComputedStyle(document.documentElement)
  const v = (name) => css.getPropertyValue(name).trim()
  return {
    bg: v('--gh-graph-bg') || DEFAULT_LIGHT_THEME.bg,
    edge: v('--gh-graph-edge') || DEFAULT_LIGHT_THEME.edge,
    edgeStrong: v('--gh-graph-edge-strong') || DEFAULT_LIGHT_THEME.edgeStrong,
    label: v('--gh-graph-label') || DEFAULT_LIGHT_THEME.label,
    labelSecondary: v('--gh-graph-label-secondary') || DEFAULT_LIGHT_THEME.labelSecondary,
    nodes: [
      v('--gh-graph-node-1'),
      v('--gh-graph-node-2'),
      v('--gh-graph-node-3'),
      v('--gh-graph-node-4'),
      v('--gh-graph-node-5'),
      v('--gh-graph-node-6')
    ].map((c, i) => c || DEFAULT_LIGHT_THEME.nodes[i]),
    selected: v('--gh-graph-selected') || DEFAULT_LIGHT_THEME.selected,
    hoverRing: v('--gh-graph-hover-ring') || DEFAULT_LIGHT_THEME.hoverRing
  }
}

/**
 * 订阅 <html data-theme> 属性变化。
 * 回调收到的是新计算的 GraphTheme 对象。
 *
 * @param {(theme: GraphTheme) => void} callback
 * @returns {() => void} unsubscribe
 */
export function subscribeTheme(callback) {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => {}
  }
  const target = document.documentElement
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.attributeName === 'data-theme' || m.attributeName === 'class') {
        callback(readGraphTheme())
        return
      }
    }
  })
  observer.observe(target, {
    attributes: true,
    attributeFilter: ['data-theme', 'class']
  })
  return () => observer.disconnect()
}

/**
 * 通过 depth 选节点色（6 阶循环）。
 * @param {GraphTheme} theme
 * @param {number} depth
 * @returns {string}
 */
export function nodeColorByDepth(theme, depth) {
  const i = Math.min(Math.max(0, depth - 1), theme.nodes.length - 1)
  return theme.nodes[i]
}

/**
 * 默认 light 主题兜底（与 tokens.css :root 块一致）
 */
const DEFAULT_LIGHT_THEME = Object.freeze({
  bg: 'oklch(97% 0.007 250)',
  edge: 'oklch(75% 0.012 250 / 0.4)',
  edgeStrong: 'oklch(60% 0.02 250 / 0.7)',
  label: 'oklch(38% 0.01 250)',
  labelSecondary: 'oklch(68% 0.005 250)',
  nodes: [
    'oklch(75% 0.10 250)',
    'oklch(65% 0.13 250)',
    'oklch(55% 0.16 250)',
    'oklch(45% 0.18 250)',
    'oklch(35% 0.16 250)',
    'oklch(25% 0.12 250)'
  ],
  selected: 'oklch(55% 0.18 250)',
  hoverRing: 'oklch(55% 0.18 250 / 0.35)'
})
