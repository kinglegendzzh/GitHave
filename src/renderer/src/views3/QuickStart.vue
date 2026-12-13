<template>
  <div class="quick-start-host" :data-quick-style="appStyle">
    <component :is="activeView" />
    <button
      type="button"
      class="quick-start-host__switch"
      :aria-label="switchLabel"
      :title="switchLabel"
      @click="toggleAppStyle"
    >
      <span aria-hidden="true">◐</span>
    </button>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { APP_STYLES, useAppStyle } from '../theme/appStyle.js'

const QuickStartArt = defineAsyncComponent(() => import('./QuickStartArt.vue'))
const QuickStartClassic = defineAsyncComponent(() => import('./QuickStartTimeline.vue'))
const { t } = useI18n()
const { appStyle, toggleAppStyle } = useAppStyle()
const activeView = computed(() =>
  appStyle.value === APP_STYLES.CLASSIC ? QuickStartClassic : QuickStartArt
)
const switchLabel = computed(
  () =>
    t('quickStart.workspace.theme') +
    ' · ' +
    t('quickStart.workspace.' + (appStyle.value === APP_STYLES.CLASSIC ? 'art' : 'classic'))
)
</script>

<style scoped>
.quick-start-host {
  position: relative;
  min-width: 0;
  height: 100%;
}

.quick-start-host__switch {
  position: fixed;
  right: 14px;
  bottom: 14px;
  z-index: 80;
  display: grid;
  width: 30px;
  height: 30px;
  padding: 0;
  place-items: center;
  border: 1px solid rgb(7 16 79 / 20%);
  border-radius: 50%;
  background: #fcf8ed;
  box-shadow: 0 8px 24px rgb(7 16 79 / 9%);
  color: #142858;
  cursor: pointer;
  font: 600 13px/1 var(--gh-font-mono);
  opacity: 0.85;
  backdrop-filter: blur(10px);
  transition:
    opacity 260ms ease,
    transform 260ms ease,
    background-color 260ms ease;
}

.quick-start-host__switch:hover,
.quick-start-host__switch:focus-visible {
  background: #fff;
  opacity: 1;
}

.quick-start-host__switch:focus-visible {
  outline: 2px solid #ff6137;
  outline-offset: 3px;
}

.quick-start-host[data-quick-style='classic'] .quick-start-host__switch {
  border-color: var(--gh-border);
  background: color-mix(in srgb, var(--gh-bg-1) 82%, transparent);
  color: var(--gh-text-2);
}

@media (prefers-reduced-motion: reduce) {
  .quick-start-host__switch {
    transition: opacity 0.01ms;
  }

  .quick-start-host__switch:hover,
  .quick-start-host__switch:focus-visible {
    transform: none;
  }
}
</style>
