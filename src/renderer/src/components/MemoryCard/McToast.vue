<script setup>
/**
 * McToast — 轻量 toast 通知（替换 v1 vuex snackbar）
 *
 * spec-008 C7 ship。渲染 useMemoryCard().toasts，按 ttl 自动消失。
 * 0 Vuetify / 0 Material 色。
 */
import { watch, onBeforeUnmount } from 'vue'
import { useMemoryCard } from '../../composables/useMemoryCard.js'

defineOptions({ name: 'McToast' })

const store = useMemoryCard()
const timers = new Map()

watch(
  () => store.toasts.value,
  (list) => {
    for (const t of list) {
      if (!timers.has(t.id)) {
        const handle = setTimeout(() => {
          store.dismissToast(t.id)
          timers.delete(t.id)
        }, t.ttl || 2500)
        timers.set(t.id, handle)
      }
    }
  },
  { deep: true }
)

onBeforeUnmount(() => {
  for (const h of timers.values()) clearTimeout(h)
  timers.clear()
})
</script>

<template>
  <Teleport to="body">
    <div class="mc-toast-stack" aria-live="polite">
      <TransitionGroup name="mc-toast">
        <div
          v-for="t in store.toasts.value"
          :key="t.id"
          class="mc-toast"
          :data-tone="t.tone"
          @click="store.dismissToast(t.id)"
        >
          <i class="mdi" :class="`mdi-${t.tone === 'error' ? 'alert-circle' : t.tone === 'warning' ? 'alert' : t.tone === 'success' ? 'check-circle' : 'information'}`" aria-hidden="true"></i>
          <span class="mc-toast__msg">{{ t.message }}</span>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.mc-toast-stack {
  position: fixed;
  bottom: var(--gh-space-4, 16px);
  right: var(--gh-space-4, 16px);
  z-index: calc(var(--gh-z-modal, 1000) + 10);
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-2, 8px);
  pointer-events: none;
}
.mc-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  min-width: 240px;
  max-width: 420px;
  padding: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-left-width: 3px;
  border-radius: var(--gh-radius-md, 6px);
  box-shadow: var(--gh-shadow-md);
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  cursor: pointer;
}
.mc-toast[data-tone='success'] {
  border-left-color: var(--gh-success);
}
.mc-toast[data-tone='success'] .mdi {
  color: var(--gh-success);
}
.mc-toast[data-tone='error'] {
  border-left-color: var(--gh-error);
}
.mc-toast[data-tone='error'] .mdi {
  color: var(--gh-error);
}
.mc-toast[data-tone='warning'] {
  border-left-color: var(--gh-warning);
}
.mc-toast[data-tone='warning'] .mdi {
  color: var(--gh-warning);
}
.mc-toast[data-tone='info'] {
  border-left-color: var(--gh-brand);
}
.mc-toast[data-tone='info'] .mdi {
  color: var(--gh-brand);
}
.mc-toast__msg {
  flex: 1;
}
.mc-toast-enter-active,
.mc-toast-leave-active {
  transition:
    opacity 200ms ease,
    transform 200ms ease;
}
.mc-toast-enter-from,
.mc-toast-leave-to {
  opacity: 0;
  transform: translateX(20px);
}
@media (prefers-reduced-motion: reduce) {
  .mc-toast-enter-active,
  .mc-toast-leave-active {
    transition: none;
  }
}
</style>
