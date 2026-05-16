<script setup>
/**
 * Docx reader（占位 - 不支持预览，引导外部打开）
 * spec-003 T14 实现。即可用版本（非 stub）。
 */
defineOptions({ name: 'FpDocxReader' })

const props = defineProps({
  file: { type: Object, default: null }
})

const emit = defineEmits(['open-external'])

function onOpenExternal() {
  if (props.file) emit('open-external', props.file)
}
</script>

<template>
  <div class="fp-docx">
    <div class="fp-docx__icon" aria-hidden="true">
      <svg
        width="64"
        height="64"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M8 13h8M8 17h6M8 9h2" />
      </svg>
    </div>
    <h3 class="fp-docx__title">{{ file?.name || 'Word 文档' }}</h3>
    <p class="fp-docx__desc">暂不支持在 reader 内预览 Word 文档</p>
    <button type="button" class="fp-docx__action" @click="onOpenExternal">在外部应用打开</button>
  </div>
</template>

<style scoped>
.fp-docx {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-16) var(--gh-space-8);
  text-align: center;
  height: 100%;
}
.fp-docx__icon {
  color: var(--gh-text-4);
  margin-bottom: var(--gh-space-4);
}
.fp-docx__title {
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-2);
  letter-spacing: -0.01em;
  word-break: break-all;
  max-width: 480px;
}
.fp-docx__desc {
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
  margin: 0 0 var(--gh-space-6);
}
.fp-docx__action {
  padding: var(--gh-space-2) var(--gh-space-5);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  cursor: pointer;
  transition: border-color var(--gh-duration-fast) var(--gh-ease);
}
.fp-docx__action:hover {
  border-color: var(--gh-border-strong);
}
</style>
