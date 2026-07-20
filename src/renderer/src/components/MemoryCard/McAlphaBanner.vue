<script setup>
/**
 * McAlphaBanner — v2 顶部 alpha/beta/rc 提示横条（+ 反馈 / 切回 v1 逃生门）
 *
 * spec-008 C1 ship。视觉锚与 SlAlphaBanner 一致。C8 cutover 后可撤除。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

defineOptions({ name: 'McAlphaBanner' })

const props = defineProps({
  stage: {
    type: String,
    default: 'dev',
    validator: (v) => ['dev', 'alpha', 'beta', 'rc', 'ga'].includes(v)
  },
  message: { type: String, default: '' }
})

const router = useRouter()
const { t } = useI18n()

const stageMeta = computed(() => ({
  dev:   { label: 'Dev',   tone: 'warning', default: t('subviews.mc.banner.stageDevDefault') },
  alpha: { label: 'Alpha', tone: 'warning', default: t('subviews.mc.banner.stageAlphaDefault') },
  beta:  { label: 'Beta',  tone: 'info',    default: t('subviews.mc.banner.stageBetaDefault') },
  rc:    { label: 'RC',    tone: 'success', default: t('subviews.mc.banner.stageRcDefault') },
  ga:    { label: 'GA',    tone: 'success', default: t('subviews.mc.banner.stageGaDefault') }
}))

const meta = computed(() => stageMeta.value[props.stage] || stageMeta.value.dev)
const message = computed(() => props.message || meta.value.default)

function switchToLegacy() {
  router.push({ name: 'scanLegacy' }).catch(() => {
    router.push({ name: 'scan' }).catch(() => {})
  })
}
</script>

<template>
  <div class="mc-banner" :data-tone="meta.tone">
    <div class="mc-banner__main">
      <i class="mdi mdi-creation" aria-hidden="true"></i>
      <span class="mc-banner__label">{{ $t('subviews.mc.banner.title', { label: meta.label }) }}</span>
      <span class="mc-banner__sep">·</span>
      <span class="mc-banner__message">{{ message }}</span>
    </div>
    <div class="mc-banner__actions">
      <button type="button" class="mc-banner__action mc-banner__action--exit" @click="switchToLegacy">
        <i class="mdi mdi-backup-restore" aria-hidden="true"></i>
        {{ $t('subviews.mc.banner.backToV1') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.mc-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--gh-space-2, 8px) var(--gh-space-4, 16px);
  font-size: var(--gh-text-sm, 13px);
  border-bottom: 1px solid;
}
.mc-banner[data-tone='warning'] {
  background-color: var(--gh-warning-subtle);
  border-color: var(--gh-warning);
  color: var(--gh-text-1);
}
.mc-banner[data-tone='info'] {
  background-color: var(--gh-info-subtle);
  border-color: var(--gh-info);
  color: var(--gh-text-1);
}
.mc-banner[data-tone='success'] {
  background-color: var(--gh-success-subtle);
  border-color: var(--gh-success);
  color: var(--gh-text-1);
}
.mc-banner__main {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.mc-banner__main .mdi {
  font-size: 16px;
  color: var(--gh-brand);
}
.mc-banner__label {
  font-weight: var(--gh-weight-semibold, 600);
}
.mc-banner__sep {
  color: var(--gh-text-3);
}
.mc-banner__message {
  color: var(--gh-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mc-banner__actions {
  display: inline-flex;
  gap: 8px;
  flex-shrink: 0;
}
.mc-banner__action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  font-family: inherit;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm, 4px);
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}
.mc-banner__action--exit {
  color: var(--gh-brand);
  border-color: var(--gh-brand);
}
.mc-banner__action--exit:hover {
  background-color: var(--gh-brand-subtle);
  border-color: var(--gh-brand-hover, var(--gh-brand));
}
.mc-banner__action .mdi {
  font-size: 14px;
}
</style>
