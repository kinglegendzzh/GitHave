<script setup>
/**
 * McActionSheet — 通用右侧 sheet（合并 v1 3 个 dialog: build/import/upload）
 *
 * spec-008 C5 ship。视觉/转场锚 SlActionSheet（Teleport + 280ms slide + ESC +
 * backdrop）。kind 分发到子 section（C5 build / C6 import·upload）。
 *
 * 状态唯一来源 useMemoryCard().activeSheet / sheetData。
 */
import { computed, onMounted, onBeforeUnmount, watch, defineAsyncComponent } from 'vue'
import { useTheme } from 'vuetify'
import { useI18n } from 'vue-i18n'
import { useMemoryCard } from '../../composables/useMemoryCard.js'

defineOptions({ name: 'McActionSheet' })

const store = useMemoryCard()
const vTheme = useTheme()
const { t } = useI18n()
const themeClass = computed(() =>
  vTheme.global.current.value.dark ? 'v-theme--dark' : 'v-theme--light'
)

const open = computed(() => !!store.activeSheet.value)
const kind = computed(() => store.activeSheet.value)

const title = computed(() => {
  const k = kind.value
  if (!k) return ''
  return t(`subviews.mc.actionSheet.${k}`)
})

// 已迁入的 section（懒加载）
const SECTIONS = {
  build: defineAsyncComponent(() => import('./sheets/McSheetBuild.vue')),
  import: defineAsyncComponent(() => import('./sheets/McSheetImport.vue')),
  upload: defineAsyncComponent(() => import('./sheets/McSheetUpload.vue'))
}
const section = computed(() => SECTIONS[kind.value] || null)

function close() {
  store.closeSheet()
}

function onKeydown(e) {
  if (e.key === 'Escape' && open.value) close()
}
onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  if (typeof document !== 'undefined') document.body.style.overflow = ''
})
watch(open, (v) => {
  if (typeof document === 'undefined') return
  document.body.style.overflow = v ? 'hidden' : ''
})
</script>

<template>
  <Teleport to="body">
    <Transition name="mc-as-fade">
      <div v-if="open" :class="['mc-as__backdrop', themeClass]" @click="close" />
    </Transition>
    <Transition name="mc-as-slide">
      <aside
        v-if="open"
        :class="['mc-as', themeClass]"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        @click.stop
      >
        <header class="mc-as__head">
          <h3 class="mc-as__title">{{ title }}</h3>
          <button type="button" class="mc-as__close" :aria-label="$t('subviews.mc.actionSheet.close')" @click="close">
            <i class="mdi mdi-close" aria-hidden="true"></i>
          </button>
        </header>
        <div class="mc-as__body">
          <component :is="section" v-if="section" />
          <div v-else class="mc-as__fallback">{{ $t('subviews.mc.actionSheet.fallback') }}</div>
        </div>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
.mc-as__backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  z-index: var(--gh-z-modal, 1000);
}
.mc-as {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(520px, 100vw);
  background: var(--gh-bg-1);
  border-left: 1px solid var(--gh-border-subtle);
  box-shadow: var(--gh-shadow-lg);
  z-index: calc(var(--gh-z-modal, 1000) + 1);
  display: flex;
  flex-direction: column;
  font-family: var(--gh-font-sans);
}
.mc-as__head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  padding: var(--gh-space-4, 16px);
  border-bottom: 1px solid var(--gh-border-subtle);
}
.mc-as__title {
  flex: 1;
  margin: 0;
  font-size: var(--gh-text-base, 14px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
}
.mc-as__close {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  color: var(--gh-text-3);
  cursor: pointer;
  border-radius: var(--gh-radius-sm, 4px);
}
.mc-as__close:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
}
.mc-as__body {
  flex: 1;
  overflow-y: auto;
  padding: var(--gh-space-4, 16px);
}
.mc-as__fallback {
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm, 13px);
}
.mc-as-fade-enter-active,
.mc-as-fade-leave-active {
  transition: opacity 200ms ease;
}
.mc-as-fade-enter-from,
.mc-as-fade-leave-to {
  opacity: 0;
}
.mc-as-slide-enter-active,
.mc-as-slide-leave-active {
  transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
}
.mc-as-slide-enter-from,
.mc-as-slide-leave-to {
  transform: translateX(100%);
}
</style>
