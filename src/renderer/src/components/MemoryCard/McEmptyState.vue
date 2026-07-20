<script setup>
/**
 * McEmptyState — 空状态 / 占位卡（含逃生门）
 *
 * spec-008 C1 ship。三铁律之"无假按钮"：任何尚未实现的 kind 用此卡占位，
 * 始终提供"在 v1（旧版上下文索引）打开"逃生门，绝不出现死按钮。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

defineOptions({ name: 'McEmptyState' })

const props = defineProps({
  title: { type: String, default: '' },
  hint: { type: String, default: '' },
  icon: { type: String, default: 'mdi-folder-search-outline' },
  /** 是否显示"在 v1 打开"逃生门 */
  showEscapeHatch: { type: Boolean, default: true }
})

const { t } = useI18n()
const effectiveTitle = computed(() => props.title || t('subviews.mc.empty.defaultTitle'))

const router = useRouter()

function openLegacy() {
  // C8 cutover 前 v1 在 /scan；cutover 后在 /scan-legacy。两者都尝试。
  router.push({ name: 'scanLegacy' }).catch(() => {
    router.push({ name: 'scan' }).catch(() => {})
  })
}
</script>

<template>
  <div class="mc-empty">
    <div class="mc-empty__icon" aria-hidden="true">
      <i :class="['mdi', icon]"></i>
    </div>
    <h3 class="mc-empty__title">{{ effectiveTitle }}</h3>
    <p v-if="hint" class="mc-empty__hint">{{ hint }}</p>
    <button v-if="showEscapeHatch" type="button" class="mc-empty__escape" @click="openLegacy">
      <i class="mdi mdi-backup-restore" aria-hidden="true"></i>
      {{ $t('subviews.mc.empty.openInV1') }}
    </button>
  </div>
</template>

<style scoped>
.mc-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: var(--gh-space-16, 64px) var(--gh-space-8, 32px);
  margin: var(--gh-space-8, 32px) auto;
  max-width: 480px;
}
.mc-empty__icon {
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
.mc-empty__icon .mdi {
  font-size: 32px;
}
.mc-empty__title {
  margin: 0 0 var(--gh-space-2, 8px);
  font-size: var(--gh-text-lg, 16px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
}
.mc-empty__hint {
  margin: 0 0 var(--gh-space-6, 24px);
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
  line-height: var(--gh-leading-normal, 1.5);
}
.mc-empty__escape {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: var(--gh-space-2, 8px) var(--gh-space-4, 16px);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 6px);
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-2);
  cursor: pointer;
  transition: border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}
.mc-empty__escape:hover {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}
.mc-empty__escape .mdi {
  font-size: 16px;
}
</style>
