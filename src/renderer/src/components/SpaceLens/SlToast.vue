<script setup>
/**
 * SlToast — 轻量 toast 通知
 *
 * spec-002 v2 C7 ship。
 *
 * 状态来源：useSpaceLens().toast。
 * 显示位置：顶部居中。自动 3 秒消失（由 composable 计时），点击立即关闭。
 */
import { computed } from 'vue'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

defineOptions({ name: 'SlToast' })

const store = useSpaceLens()

const visible = computed(() => !!store.toast)
const tone = computed(() => store.toast?.tone || 'info')
const message = computed(() => store.toast?.message || '')

const TONE_ICON = {
  info: 'mdi-information-outline',
  success: 'mdi-check-circle-outline',
  warning: 'mdi-alert-outline',
  error: 'mdi-close-circle-outline'
}

function dismiss() {
  store.hideToast()
}
</script>

<template>
  <Teleport to="body">
    <Transition name="sl-toast-fade">
      <div
        v-if="visible"
        class="sl-toast"
        :data-tone="tone"
        role="status"
        aria-live="polite"
        @click="dismiss"
      >
        <i :class="['mdi', TONE_ICON[tone]]" aria-hidden="true"></i>
        <span class="sl-toast__msg">{{ message }}</span>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sl-toast {
  position: fixed;
  top: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9500;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 480px;
  padding: 10px 16px;
  font-size: var(--gh-text-sm, 13px);
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  cursor: pointer;
  pointer-events: auto;
  color: var(--gh-text-1);
}

.sl-toast[data-tone='success'] {
  border-color: var(--gh-success);
  background-color: var(--gh-success-subtle);
}

.sl-toast[data-tone='warning'] {
  border-color: var(--gh-warning);
  background-color: var(--gh-warning-subtle);
}

.sl-toast[data-tone='error'] {
  border-color: var(--gh-error);
  background-color: var(--gh-error-subtle);
}

.sl-toast[data-tone='info'] {
  border-color: var(--gh-info);
  background-color: var(--gh-info-subtle);
}

.sl-toast .mdi {
  font-size: 18px;
}

.sl-toast[data-tone='success'] .mdi {
  color: var(--gh-success);
}
.sl-toast[data-tone='warning'] .mdi {
  color: var(--gh-warning);
}
.sl-toast[data-tone='error'] .mdi {
  color: var(--gh-error);
}
.sl-toast[data-tone='info'] .mdi {
  color: var(--gh-info);
}

.sl-toast__msg {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-toast-fade-enter-active,
.sl-toast-fade-leave-active {
  transition:
    opacity 200ms var(--gh-ease, ease),
    transform 200ms var(--gh-ease, ease);
}
.sl-toast-fade-enter-from,
.sl-toast-fade-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-8px);
}
</style>
