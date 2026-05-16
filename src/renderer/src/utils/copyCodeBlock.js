/**
 * 给容器内所有 <pre> 注入「复制」按钮
 * spec-003 T11.
 *
 * 使用方式：
 *   import { attachCopyButtons } from '@/utils/copyCodeBlock'
 *   const cleanup = attachCopyButtons(containerEl)
 *   // 卸载时：
 *   cleanup()
 *
 * 按钮 class = .fp-md-copy（样式在 markdown-reader.css）
 */
export function attachCopyButtons(containerEl) {
  if (!containerEl) return () => {}
  const pres = containerEl.querySelectorAll('pre')
  const handlers = []

  pres.forEach((pre) => {
    // 避免重复注入
    if (pre.querySelector('.fp-md-copy')) return

    pre.style.position = pre.style.position || 'relative'

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'fp-md-copy'
    btn.setAttribute('aria-label', '复制代码')
    btn.innerHTML = `
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
      <span>复制</span>
    `

    const onClick = async (e) => {
      e.stopPropagation()
      const code = pre.querySelector('code')
      const text = code ? code.innerText : pre.innerText
      try {
        await navigator.clipboard.writeText(text)
        btn.dataset.copied = 'true'
        btn.querySelector('span').textContent = '已复制'
        setTimeout(() => {
          btn.dataset.copied = 'false'
          btn.querySelector('span').textContent = '复制'
        }, 1600)
      } catch (err) {
        console.warn('[copyCodeBlock] 复制失败', err)
        btn.querySelector('span').textContent = '失败'
      }
    }

    btn.addEventListener('click', onClick)
    pre.appendChild(btn)
    handlers.push({ btn, onClick })
  })

  return () => {
    handlers.forEach(({ btn, onClick }) => {
      btn.removeEventListener('click', onClick)
      btn.remove()
    })
  }
}
