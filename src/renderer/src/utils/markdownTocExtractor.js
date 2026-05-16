/**
 * 从已渲染的 markdown HTML 容器中抽取 H1-H3 目录树
 * spec-003 T11.
 *
 * 自动给每个 heading 加 id（基于 text slug + 索引去重），
 * 输出 { id, text, level } 数组，供 FpToc / scroll-spy 使用。
 */
export function extractToc(containerEl) {
  if (!containerEl) return []
  const headings = containerEl.querySelectorAll('h1, h2, h3')
  const toc = []
  const idCount = Object.create(null)

  headings.forEach((h, idx) => {
    const text = h.textContent.trim()
    if (!text) return

    // 生成 id：slugify text + 索引去重
    let baseId = slugify(text) || `heading-${idx}`
    let id = baseId
    if (idCount[baseId]) {
      id = `${baseId}-${idCount[baseId]}`
    }
    idCount[baseId] = (idCount[baseId] || 0) + 1

    // 注入 id（保留原有 id 如果存在）
    if (!h.id) h.id = id
    else id = h.id

    toc.push({
      id,
      text,
      level: parseInt(h.tagName.slice(1), 10)
    })
  })

  return toc
}

/**
 * 简单 slugify：
 * - 转小写
 * - 中文 / 字母数字保留
 * - 空格 + 特殊符号 → 连字符
 * - 截断 64 字符
 */
function slugify(str) {
  return str
    .toLowerCase()
    .replace(/[\s　]+/g, '-') // 空格
    .replace(/[^\w一-龥-]/g, '') // 仅保留字母数字下划线中文连字符
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}
