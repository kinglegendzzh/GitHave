<script setup>
/**
 * 图片 lightbox 浮层（Teleport to body）
 * spec-003 T14 实现。
 *
 * 支持 ESC 关闭 / +- 缩放 / 0 重置 / 点击 backdrop 关闭。
 */
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'

defineOptions({ name: 'FpLightbox' })

const props = defineProps({
  open: { type: Boolean, default: false },
  src: { type: String, default: '' },
  alt: { type: String, default: '' }
})

const emit = defineEmits(['close'])

const scale = ref(1)

function close() {
  emit('close')
}

function zoomIn() {
  scale.value = Math.min(scale.value * 1.2, 5)
}

function zoomOut() {
  scale.value = Math.max(scale.value / 1.2, 0.3)
}

function resetZoom() {
  scale.value = 1
}

function onKeydown(e) {
  if (!props.open) return
  if (e.key === 'Escape') close()
  else if (e.key === '+' || e.key === '=') zoomIn()
  else if (e.key === '-') zoomOut()
  else if (e.key === '0') resetZoom()
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

// 打开时重置缩放 + 锁滚动
watch(
  () => props.open,
  (v) => {
    if (v) {
      scale.value = 1
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
  }
)
</script>

<template>
  <Teleport to="body">
    <Transition name="fp-lb-fade">
      <div v-if="open" class="fp-lb" @click="close">
        <div class="fp-lb__viewport" @click.stop>
          <img :src="src" :alt="alt" class="fp-lb__img" :style="{ transform: `scale(${scale})` }" />
        </div>

        <!-- 顶部工具条 -->
        <div class="fp-lb__toolbar" @click.stop>
          <span class="fp-lb__filename">{{ alt }}</span>
          <span class="fp-lb__spacer" />
          <button type="button" class="fp-lb__btn" title="缩小 (-)" @click="zoomOut">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M5 12h14" />
            </svg>
          </button>
          <span class="fp-lb__scale">{{ Math.round(scale * 100) }}%</span>
          <button type="button" class="fp-lb__btn" title="放大 (+)" @click="zoomIn">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <button type="button" class="fp-lb__btn" title="重置 (0)" @click="resetZoom">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M3 12a9 9 0 0 1 15.5-6.4L21 8M21 3v5h-5" />
            </svg>
          </button>
          <button type="button" class="fp-lb__btn" title="关闭 (Esc)" @click="close">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.fp-lb-fade-enter-active,
.fp-lb-fade-leave-active {
  transition: opacity var(--gh-duration-normal) var(--gh-ease);
}
.fp-lb-fade-enter-from,
.fp-lb-fade-leave-to {
  opacity: 0;
}

.fp-lb {
  position: fixed;
  inset: 0;
  z-index: var(--gh-z-modal);
  background: oklch(0% 0 0 / 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: zoom-out;
}

.fp-lb__viewport {
  max-width: 92vw;
  max-height: 86vh;
  cursor: default;
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
}

.fp-lb__img {
  max-width: 92vw;
  max-height: 86vh;
  object-fit: contain;
  display: block;
  transition: transform var(--gh-duration-fast) var(--gh-ease);
}

.fp-lb__toolbar {
  position: fixed;
  top: var(--gh-space-4);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: var(--gh-space-1);
  padding: var(--gh-space-2) var(--gh-space-3);
  background: oklch(15% 0.01 250 / 0.92);
  border: 1px solid oklch(30% 0.01 250 / 0.5);
  border-radius: var(--gh-radius-md);
  cursor: default;
  min-width: 320px;
}

.fp-lb__filename {
  flex: 1;
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: oklch(85% 0.005 250);
  max-width: 320px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fp-lb__spacer {
  flex: 0 0 var(--gh-space-3);
}

.fp-lb__btn {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  color: oklch(80% 0.005 250);
  cursor: pointer;
  transition:
    background var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}
.fp-lb__btn:hover {
  background: oklch(25% 0.01 250 / 0.8);
  color: white;
}

.fp-lb__scale {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  color: oklch(75% 0.005 250);
  min-width: 38px;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  .fp-lb-fade-enter-active,
  .fp-lb-fade-leave-active,
  .fp-lb__img,
  .fp-lb__btn {
    transition: none;
  }
}
</style>
