/**
 * sunburstRender — D3 旭日图渲染纯函数
 *
 * spec-002 v2 C3：基于 d3.partition + d3.arc 的清洁实现。
 * 替代 v1 SpaceLens.vue 内联的 ~250 行渲染代码，去掉硬编码颜色，
 * 改用 useSpaceLens.palette 提供的色卡。
 *
 * 返回值 { update, cleanup, focus }，由调用方在 lifecycle 钩子里管理。
 *
 * @param {Object} args
 * @param {SVGElement} args.svgEl 容器 svg DOM 节点
 * @param {Object} args.data 文件树根节点（buildFileTreeAsync 产物）
 * @param {string[]} args.palette 颜色数组
 * @param {{ onHover, onLeave, onClick }} args.callbacks
 * @returns {{ update, focusTo, cleanup }}
 */
import * as d3 from 'd3'

const DEFAULT_PALETTE = [
  '#2563eb', // brand-ish blue
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#6366f1'
]

export function createSunburst({ svgEl, data, palette, callbacks = {} }) {
  if (!svgEl || !data) {
    return { update() {}, focusTo() {}, cleanup() {} }
  }

  const colors = palette && palette.length ? palette : DEFAULT_PALETTE
  const { width, height } = computeSize(svgEl)
  const radius = Math.min(width, height) / 2
  const innerRadius = radius * 0.12

  const svg = d3
    .select(svgEl)
    .attr('viewBox', [-width / 2, -height / 2, width, height])
    .attr('preserveAspectRatio', 'xMidYMid meet')
    .attr('width', width)
    .attr('height', height)

  // 清空旧渲染
  svg.selectAll('*').remove()

  const g = svg.append('g').attr('class', 'sl-sunburst-g')

  // v2.7: 鼠标滚轮缩放 + 拖拽锚点（v1 同款）
  const zoom = d3
    .zoom()
    .scaleExtent([0.4, 4])
    .filter((event) => {
      // 阻止右键触发 zoom；左键拖拽 / wheel 允许
      if (event.type === 'mousedown' && event.button !== 0) return false
      // wheel 永远允许；其它走默认 filter
      return !event.ctrlKey || event.type === 'wheel'
    })
    .on('zoom', (event) => {
      g.attr('transform', event.transform)
    })

  svg.call(zoom)

  // 双击重置缩放
  svg.on('dblclick.zoom', null) // 关闭 d3 默认 dblclick zoom
  svg.on('dblclick', () => {
    svg.transition().duration(300).call(zoom.transform, d3.zoomIdentity)
  })

  // hierarchy + partition
  const root = d3
    .hierarchy(data)
    .sum((d) => (d.children && d.children.length ? 0 : Math.max(1, d.size || 1)))
    .sort((a, b) => b.value - a.value)

  d3.partition().size([2 * Math.PI, root.height + 1])(root)

  // 给每个 root.children 分配色板基色，往下传递降明度
  assignColors(root, colors)

  let currentFocus = root

  const arc = d3
    .arc()
    .startAngle((d) => d.x0)
    .endAngle((d) => d.x1)
    .padAngle((d) => Math.min((d.x1 - d.x0) / 2, 0.005))
    .padRadius(radius * 1.5)
    .innerRadius((d) => Math.max(innerRadius, d.y0 * (radius / (root.height + 1))))
    .outerRadius((d) =>
      Math.max(d.y0 * (radius / (root.height + 1)) + 1, d.y1 * (radius / (root.height + 1)) - 1)
    )

  // v2.6: 加大文件 vs 目录视觉区分
  // - 目录 (d.children): 高饱和高 opacity，主色调
  // - 文件 (leaf, !d.children): 显著降低 opacity + 通过 saturation filter 去色，
  //   让目录在视觉上占据"主体"，文件作为"细节装饰"
  const baseOpacity = (d) => {
    if (!arcVisible(d, currentFocus)) return 0.12
    return d.children ? 0.92 : 0.42
  }
  const baseSaturation = (d) => {
    if (!d.children) return 0.45 // 文件去 60% 色
    return 1
  }
  const baseFilter = (d) => {
    if (!arcVisible(d, currentFocus)) return null
    return d.children ? null : `saturate(${baseSaturation(d)})`
  }
  const baseStrokeWidth = (d) => (d.children ? 0.5 : 0.3)
  const baseStrokeDash = (d) => (d.children ? null : '1.5 1')

  // SVG drop-shadow filter — 给 hover 的扇区加柔和外发光
  const defs = svg.append('defs')
  const filterId = `sl-hover-shadow-${Date.now().toString(36)}`
  const filter = defs
    .append('filter')
    .attr('id', filterId)
    .attr('x', '-20%')
    .attr('y', '-20%')
    .attr('width', '140%')
    .attr('height', '140%')
  filter
    .append('feDropShadow')
    .attr('dx', 0)
    .attr('dy', 2)
    .attr('stdDeviation', 4)
    .attr('flood-color', 'currentColor')
    .attr('flood-opacity', 0.45)

  // 渲染扇区
  const paths = g
    .selectAll('path.sl-arc')
    .data(root.descendants().filter((d) => d.depth > 0))
    .join('path')
    .attr('class', (d) => ['sl-arc', d.children ? 'sl-arc--dir' : 'sl-arc--file'].join(' '))
    .attr('d', arc)
    .attr('fill', (d) => d._color)
    .attr('fill-opacity', baseOpacity)
    .attr('stroke', '#ffffff')
    .attr('stroke-width', baseStrokeWidth)
    .attr('stroke-dasharray', baseStrokeDash)
    .style('filter', baseFilter)
    .style('cursor', 'pointer')
    .style(
      'transition',
      'fill-opacity 180ms ease, fill 250ms ease, transform 220ms cubic-bezier(0.22, 1.4, 0.4, 1), filter 180ms ease, stroke-width 180ms ease, stroke 180ms ease'
    )
    .style('transform-box', 'fill-box')
    .style('transform-origin', 'center')
    .on('mouseenter', function (event, d) {
      const sel = d3.select(this)
      // raise() 把 hover 元素提到最上层 — 否则被相邻扇区遮挡导致 scale 看不见
      sel
        .raise()
        .attr('fill-opacity', 1)
        .attr('stroke-width', 2)
        .attr('stroke', '#ffffff')
        .style('color', d._color || '#000')
        .style('filter', `brightness(1.1) saturate(1.2) url(#${filterId})`)
        .style('transform', 'scale(1.05)')
      callbacks.onHover?.(d, event)
    })
    .on('mousemove', function (event, d) {
      callbacks.onHover?.(d, event)
    })
    .on('mouseleave', function (event, d) {
      d3.select(this)
        .attr('fill-opacity', baseOpacity(d))
        .attr('stroke-width', baseStrokeWidth(d))
        .attr('stroke-dasharray', baseStrokeDash(d))
        .attr('stroke', '#ffffff')
        .style('filter', baseFilter(d))
        .style('transform', null)
      callbacks.onLeave?.(d, event)
    })
    .on('click', function (event, d) {
      callbacks.onClick?.(d, event)
    })
    .on('contextmenu', function (event, d) {
      event.preventDefault()
      callbacks.onContextMenu?.(d, event)
    })

  // 中心圆（点击回退一层）— 用 onDrillUp 而非 onClick 回调，避免被
  // 父组件误当作 "drillInto" 触发反向行为
  g.append('circle')
    .attr('r', innerRadius - 2)
    .attr('fill', 'var(--gh-bg-1, #ffffff)')
    .attr('stroke', 'var(--gh-border, #e5e7eb)')
    .attr('stroke-width', 1)
    .style('cursor', 'pointer')
    .on('click', () => {
      if (!currentFocus || currentFocus === root) return
      const targetDepth = currentFocus.parent?.depth ?? 0
      // 通知父组件同步 breadcrumb；父端会通过 focusController 反过来
      // 调用 instance.focusToDepth — 视觉一致
      callbacks.onDrillUp?.(targetDepth)
    })

  // 中心标签：root 时取仓库 basename（更直观）；钻取后取节点 name
  function displayName(node) {
    const raw = node?.data?.name || ''
    if (!raw || raw === '/' || raw === '\\') return 'ROOT'
    // 路径只显示 basename 不要太长
    return raw.length > 14 ? raw.slice(0, 12) + '…' : raw
  }

  const centerLabel = g
    .append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '0.35em')
    .attr('fill', 'var(--gh-text-1, #1f2937)')
    .attr('font-size', Math.max(11, innerRadius * 0.36))
    .attr('font-weight', '600')
    .style('pointer-events', 'none')
    .text(displayName(root))

  const centerHint = g
    .append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '1.6em')
    .attr('fill', 'var(--gh-text-3, #9ca3af)')
    .attr('font-size', Math.max(8, innerRadius * 0.22))
    .style('pointer-events', 'none')
    .text('双击退栈')

  // 判断 arc 是否在当前焦点圈层范围内（用于决定饱和透明度）
  // 旧版本用 d.y1 <= focus.y0 + 5 是误植 Observable example，导致 root 时全部不可见
  function arcVisible(d, focus) {
    if (!focus) return true
    if (d.x1 <= d.x0) return false
    return d.depth >= Math.max(1, focus.depth) && d.depth <= focus.depth + 4
  }

  function focusTo(node) {
    if (!node) return
    currentFocus = node

    // 清除所有 hover inline style 残留 — zoom 后被 hover 过的 arc 不应保留 scale/filter
    paths
      .style('filter', null)
      .style('transform', null)
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 0.5)

    const transition = svg.transition().duration(400).ease(d3.easeCubicInOut)

    root.each((d) => {
      d.target = {
        x0: Math.max(0, Math.min(1, (d.x0 - node.x0) / (node.x1 - node.x0))) * 2 * Math.PI,
        x1: Math.max(0, Math.min(1, (d.x1 - node.x0) / (node.x1 - node.x0))) * 2 * Math.PI,
        y0: Math.max(0, d.y0 - node.depth),
        y1: Math.max(0, d.y1 - node.depth)
      }
    })

    paths
      .transition(transition)
      .tween('data', (d) => {
        const i = d3.interpolate(d.current || d, d.target)
        return (t) => (d.current = i(t))
      })
      .attrTween('d', (d) => () => arc(d.current))
      .attr('fill-opacity', baseOpacity)
      .style('filter', baseFilter)

    centerLabel.text(displayName(node))
    centerHint.text(node === root ? '双击退栈' : '点击中心回上一级')
  }

  // 初始化 .current 状态（focusTo 用）
  root.each((d) => {
    d.current = { x0: d.x0, x1: d.x1, y0: d.y0, y1: d.y1 }
  })

  function update(newPalette) {
    if (newPalette && newPalette.length) {
      assignColors(root, newPalette)
      paths
        .transition()
        .duration(300)
        .attr('fill', (d) => d._color)
    }
  }

  /**
   * 外部 hover（如 SlDirectoryList 鼠标移到列表项）→ 高亮对应扇区。
   * v1 同款交互。fullPath 为 null 时清除高亮。
   */
  function highlightByPath(fullPath) {
    paths.each(function (d) {
      const sel = d3.select(this)
      const matches = fullPath && d.data?.fullPath === fullPath
      if (matches) {
        sel
          .raise()
          .attr('fill-opacity', 1)
          .attr('stroke-width', 2)
          .attr('stroke', '#ffffff')
          .style('color', d._color || '#000')
          .style('filter', `brightness(1.1) saturate(1.2) url(#${filterId})`)
          .style('transform', 'scale(1.05)')
      } else if (!fullPath) {
        // 清除全部高亮 — 仅当显式传 null 时
        sel
          .attr('fill-opacity', baseOpacity(d))
          .attr('stroke-width', 0.5)
          .attr('stroke', '#ffffff')
          .style('filter', null)
          .style('transform', null)
      }
    })
  }

  function cleanup() {
    svg.selectAll('*').remove()
    svg.on('.zoom', null)
  }

  /**
   * 给定 depth（0=root，1=root.children[i]，...），找到当前 currentFocus 链上
   * depth 对应的节点（沿着祖先链回到 root）。供 SlBreadcrumb 点击 drillUp 用。
   */
  function focusToDepth(depth) {
    if (depth <= 0) {
      focusTo(root)
      return
    }
    let node = currentFocus
    while (node && node.depth > depth) {
      node = node.parent
    }
    focusTo(node || root)
  }

  /**
   * 通过 fullPath 找节点并 focusTo（用于目录列表点击 / 协议跳转）。
   */
  function focusByPath(fullPath) {
    if (!fullPath) {
      focusTo(root)
      return
    }
    const target = root.descendants().find((d) => d.data?.fullPath === fullPath)
    if (target) focusTo(target)
  }

  return { update, focusTo, focusToDepth, focusByPath, highlightByPath, cleanup }
}

function computeSize(el) {
  const rect = el.getBoundingClientRect()
  // 最少 400x400，否则用容器大小（保持正方形）
  const side = Math.max(400, Math.min(rect.width || 600, rect.height || 600))
  return { width: side, height: side }
}

/**
 * 给 hierarchy 每个节点附加 _color：
 * - depth=1 用 palette[i % palette.length]
 * - depth>1 继承父级颜色但降低明度
 */
function assignColors(root, palette) {
  if (!root.children) return
  root.children.forEach((child, i) => {
    child._color = palette[i % palette.length]
    cascadeColor(child)
  })
}

function cascadeColor(node) {
  if (!node.children) return
  const baseColor = d3.color(node._color)
  node.children.forEach((c, i) => {
    if (!baseColor) {
      c._color = node._color
    } else {
      // 子节点稍微调暗 + 略偏色
      const hsl = d3.hsl(baseColor)
      hsl.l = Math.max(0.25, hsl.l * (1 - (i + 1) * 0.05))
      hsl.s = Math.max(0.25, hsl.s * 0.95)
      c._color = hsl.formatHex()
    }
    cascadeColor(c)
  })
}

/**
 * 把 d3.hierarchy 节点转换为简单 { name, path, size, count } 对象，供 sheet 用。
 */
export function nodeToPlain(node) {
  if (!node) return null
  return {
    name: node.data?.name || node.name || '',
    path: node.data?.fullPath || node.fullPath || '',
    size: node.value || node.data?.size || 0,
    count: node.data?.count || 0,
    children: node.data?.children?.length || 0,
    isDirectory: !!node.data?.isDirectory,
    depth: node.depth
  }
}
