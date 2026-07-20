<script setup>
/**
 * Reader 空状态卡（未选任何文件 / tab 全关）
 * spec-003 T14 实现。即可用版本。
 */
defineOptions({ name: 'FpEmptyState' })

defineProps({
  hint: {
    type: String,
    default: '从左侧选择一个文件开始预览'
  }
})

const isMac = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')
const fsKey = isMac ? '⌘ \\' : 'Ctrl \\'
</script>

<template>
  <div class="fp-empty">
    <div class="fp-empty__icon" aria-hidden="true">
      <svg
        width="56"
        height="56"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M16 13H8M16 17H8M10 9H8" />
      </svg>
    </div>
    <h3 class="fp-empty__title">{{ hint }}</h3>
    <p class="fp-empty__desc">
      <span class="fp-empty__hint-row">
        <kbd class="fp-empty__kbd">单击</kbd> 预览模式（替换）
      </span>
      <span class="fp-empty__hint-row"> <kbd class="fp-empty__kbd">双击</kbd> 钉住为永久 tab </span>
      <span class="fp-empty__hint-row">
        <kbd class="fp-empty__kbd">{{ fsKey }}</kbd> 切换全屏
      </span>
    </p>
  </div>
</template>

<style scoped>
.fp-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-16) var(--gh-space-8);
  height: 100%;
  text-align: center;
  font-family: var(--gh-font-sans);
}
.fp-empty__icon {
  color: var(--gh-text-4);
  margin-bottom: var(--gh-space-4);
}
.fp-empty__title {
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-5);
  letter-spacing: -0.01em;
}
.fp-empty__desc {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-2);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
  margin: 0;
}
.fp-empty__hint-row {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-2);
}
.fp-empty__kbd {
  display: inline-block;
  min-width: 48px;
  padding: 2px 6px;
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
  text-align: center;
}
</style>
