<script setup>
/**
 * 图片 reader + lightbox 触发
 * spec-003 T13 实现。
 */
import { ref } from 'vue'
import FpLightbox from './FpLightbox.vue'

defineOptions({ name: 'FpImageReader' })

const props = defineProps({
  file: { type: Object, default: null },
  src: { type: String, default: '' },
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['open-external'])

const lightboxOpen = ref(false)
const loadError = ref(false)

function onImgClick() {
  if (loadError.value) return
  lightboxOpen.value = true
}

function onLoadError() {
  loadError.value = true
}

function onLoadSuccess() {
  loadError.value = false
}
</script>

<template>
  <div class="fp-img">
    <div v-if="loading" class="fp-img__loading">加载中…</div>

    <div v-else-if="loadError" class="fp-img__error">
      <svg
        width="48"
        height="48"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
        <path d="M3 16l5-5 4 4 5-5 4 4" />
        <line x1="3" y1="3" x2="21" y2="21" stroke-width="1.6" />
      </svg>
      <p>图片加载失败</p>
      <button type="button" class="fp-img__action" @click="emit('open-external', file)">
        在外部打开
      </button>
    </div>

    <div v-else class="fp-img__view">
      <img
        :src="src"
        :alt="file?.name"
        class="fp-img__main"
        @click="onImgClick"
        @error="onLoadError"
        @load="onLoadSuccess"
      />
      <div class="fp-img__caption">
        {{ file?.name }}
      </div>
    </div>

    <FpLightbox
      :open="lightboxOpen"
      :src="src"
      :alt="file?.name || ''"
      @close="lightboxOpen = false"
    />
  </div>
</template>

<style scoped>
.fp-img {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: var(--gh-space-6);
  background: var(--gh-bg-0);
  overflow: auto;
}

.fp-img__loading,
.fp-img__error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--gh-space-3);
  height: 100%;
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
}

.fp-img__error svg {
  color: var(--gh-error);
}

.fp-img__action {
  padding: var(--gh-space-2) var(--gh-space-5);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  cursor: pointer;
}
.fp-img__action:hover {
  border-color: var(--gh-border-strong);
}

.fp-img__view {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--gh-space-3);
  max-width: 100%;
}

.fp-img__main {
  max-width: 100%;
  max-height: 75vh;
  object-fit: contain;
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-md);
  cursor: zoom-in;
  transition:
    box-shadow var(--gh-duration-fast) var(--gh-ease),
    transform var(--gh-duration-fast) var(--gh-ease);
}
.fp-img__main:hover {
  box-shadow: var(--gh-shadow-lg);
  transform: translateY(-1px);
}

.fp-img__caption {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  text-align: center;
  max-width: 80%;
  word-break: break-all;
}

@media (prefers-reduced-motion: reduce) {
  .fp-img__main {
    transition: none;
  }
  .fp-img__main:hover {
    transform: none;
  }
}
</style>
