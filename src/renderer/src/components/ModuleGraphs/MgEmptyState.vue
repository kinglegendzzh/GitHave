<script setup>
/**
 * 脉络感知空状态卡（未选仓库 / 未构建索引）
 * spec-001 T05 落地。提供两种 variant：'no-repo' | 'no-index'
 * 此组件即为可用版本（非 stub），后续仅做样式精调。
 */
defineOptions({ name: 'MgEmptyState' })

defineProps({
  variant: {
    type: String,
    default: 'no-repo', // 'no-repo' | 'no-index'
    validator: (v) => ['no-repo', 'no-index'].includes(v)
  }
})

defineEmits(['action'])
</script>

<template>
  <div class="mg-empty">
    <div class="mg-empty__icon" aria-hidden="true">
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
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    </div>
    <h3 class="mg-empty__title">
      {{ variant === 'no-repo' ? $t('subviews.mg.empty.titleNoRepo') : $t('subviews.mg.empty.titleNoIndex') }}
    </h3>
    <p class="mg-empty__desc">
      {{ variant === 'no-repo' ? $t('subviews.mg.empty.hintNoRepo') : $t('subviews.mg.empty.hintNoIndex') }}
    </p>
    <button class="mg-empty__action" @click="$emit('action')">
      {{ variant === 'no-repo' ? $t('subviews.mg.empty.actionNoRepo') : $t('subviews.mg.empty.actionNoIndex') }}
    </button>
  </div>
</template>

<style scoped>
.mg-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-16) var(--gh-space-8);
  margin: var(--gh-space-8) auto;
  max-width: 480px;
  text-align: center;
}
.mg-empty__icon {
  width: 64px;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--gh-radius-full);
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
  margin-bottom: var(--gh-space-5);
}
.mg-empty__title {
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-2);
  letter-spacing: -0.01em;
}
.mg-empty__desc {
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
  line-height: var(--gh-leading-normal);
  margin: 0 0 var(--gh-space-6);
}
.mg-empty__action {
  padding: var(--gh-space-2) var(--gh-space-5);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  cursor: pointer;
  transition: border-color var(--gh-duration-normal) var(--gh-ease);
}
.mg-empty__action:hover {
  border-color: var(--gh-border-strong);
}
</style>
