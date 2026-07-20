<script setup>
/**
 * SlEmptyState — 空间透镜通用空状态卡
 *
 * spec-002 v2 C1 ship。两种使用模式：
 * 1. 预设变体：传 variant ∈ {'no-repo','no-index','no-data'}，用内置文案
 * 2. 自定义：传 title / hint / deepLink / deepLinkLabel，覆盖预设
 *
 * 当 deepLink 存在时，按钮 click → router.push(deepLink)，
 * 用于 v2 未实现入口的"在 v1 中打开此功能"逃生门。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

defineOptions({ name: 'SlEmptyState' })

const { t } = useI18n()

const props = defineProps({
  // 预设变体
  variant: {
    type: String,
    default: '',
    validator: (v) => ['', 'no-repo', 'no-index', 'no-data', 'dev-preview'].includes(v)
  },
  // 自定义文案（提供时覆盖 variant 默认值）
  title: { type: String, default: '' },
  hint: { type: String, default: '' },
  icon: { type: String, default: '' }, // mdi class name, e.g. 'mdi-flask-outline'
  // 逃生门（C3 起占位卡常用）
  deepLink: { type: String, default: '' },
  deepLinkLabel: { type: String, default: '' },
  // 密度
  density: {
    type: String,
    default: 'comfortable',
    validator: (v) => ['comfortable', 'compact'].includes(v)
  }
})

const emit = defineEmits(['action', 'deep-link'])

const router = useRouter()

const presetMap = computed(() => ({
  'no-repo': {
    title: t('subviews.sl.emptyState.preset.noRepoTitle'),
    hint: t('subviews.sl.emptyState.preset.noRepoHint'),
    action: t('subviews.sl.emptyState.preset.noRepoAction')
  },
  'no-index': {
    title: t('subviews.sl.emptyState.preset.noIndexTitle'),
    hint: t('subviews.sl.emptyState.preset.noIndexHint'),
    action: t('subviews.sl.emptyState.preset.noIndexAction')
  },
  'no-data': {
    title: t('subviews.sl.emptyState.preset.noDataTitle'),
    hint: t('subviews.sl.emptyState.preset.noDataHint'),
    action: t('subviews.sl.emptyState.preset.noDataAction')
  },
  'dev-preview': {
    title: t('subviews.sl.emptyState.preset.devTitle'),
    hint: t('subviews.sl.emptyState.preset.devHint'),
    action: ''
  }
}))

const effectiveTitle = computed(() => props.title || presetMap.value[props.variant]?.title || t('subviews.sl.emptyState.fallbackTitle'))
const effectiveHint = computed(() => props.hint || presetMap.value[props.variant]?.hint || '')
const effectiveActionLabel = computed(
  () => props.deepLinkLabel || presetMap.value[props.variant]?.action || ''
)
const showAction = computed(() => !!(props.deepLink || effectiveActionLabel.value))

function onAction() {
  if (props.deepLink) {
    emit('deep-link', props.deepLink)
    router.push(props.deepLink).catch(() => {
      /* ignore nav duplicates */
    })
  } else {
    emit('action')
  }
}
</script>

<template>
  <div class="sl-empty" :data-density="density">
    <div class="sl-empty__icon" aria-hidden="true">
      <i v-if="icon" :class="['mdi', icon]"></i>
      <svg
        v-else
        width="56"
        height="56"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="11" cy="11" r="8" />
        <path d="M21 21l-4.35-4.35" />
      </svg>
    </div>
    <h3 class="sl-empty__title">{{ effectiveTitle }}</h3>
    <p v-if="effectiveHint" class="sl-empty__desc">{{ effectiveHint }}</p>
    <button v-if="showAction" type="button" class="sl-empty__action" @click="onAction">
      <i v-if="deepLink" class="mdi mdi-arrow-right-circle-outline" aria-hidden="true"></i>
      <span>{{ effectiveActionLabel || $t('subviews.sl.emptyState.fallbackAction') }}</span>
    </button>
    <slot />
  </div>
</template>

<style scoped>
.sl-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-16, 64px) var(--gh-space-8, 32px);
  margin: var(--gh-space-8, 32px) auto;
  max-width: 480px;
  text-align: center;
  background-color: var(--gh-bg-1);
  border: 1px dashed var(--gh-border);
  border-radius: var(--gh-radius-lg, 12px);
  color: var(--gh-text-2);
}

.sl-empty[data-density='compact'] {
  padding: var(--gh-space-6, 24px) var(--gh-space-4, 16px);
  margin: var(--gh-space-4, 16px) auto;
}

.sl-empty__icon {
  width: 72px;
  height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--gh-radius-full, 999px);
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
  margin-bottom: var(--gh-space-5, 20px);
}

.sl-empty__icon .mdi {
  font-size: 40px;
}

.sl-empty__title {
  font-size: var(--gh-text-lg, 18px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-2, 8px);
  letter-spacing: -0.01em;
}

.sl-empty__desc {
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
  line-height: var(--gh-leading-normal, 1.5);
  margin: 0 0 var(--gh-space-6, 24px);
  max-width: 38ch;
}

.sl-empty__action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: var(--gh-space-2, 8px) var(--gh-space-5, 20px);
  background-color: var(--gh-bg-2);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  font-family: var(--gh-font-sans, inherit);
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-empty__action:hover {
  border-color: var(--gh-border-strong);
  background-color: var(--gh-bg-3);
}

.sl-empty__action:active {
  transform: translateY(1px);
}

.sl-empty__action .mdi {
  font-size: 16px;
  color: var(--gh-brand);
}
</style>
