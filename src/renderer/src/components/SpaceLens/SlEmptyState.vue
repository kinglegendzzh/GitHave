<script setup>
/**
 * 空间透镜空状态卡
 * spec-002 T32 实现。可用版本（非 stub）。
 */
defineOptions({ name: 'SlEmptyState' })

defineProps({
  variant: {
    type: String,
    default: 'no-repo', // 'no-repo' | 'no-index' | 'no-data'
    validator: (v) => ['no-repo', 'no-index', 'no-data'].includes(v)
  }
})

defineEmits(['action'])

const titleMap = {
  'no-repo': '选择一个仓库开始空间透镜',
  'no-index': '当前仓库尚未构建索引',
  'no-data': '暂无空间分布数据'
}
const descMap = {
  'no-repo': '从顶部下拉选择项目目录，或前往「仓库」页面添加新仓库',
  'no-index': '建议先为项目构建索引，以解锁完整的空间分布可视化',
  'no-data': '请尝试重新深度扫描，或选择其他仓库'
}
const actionMap = {
  'no-repo': '前往仓库管理',
  'no-index': '前往构建索引',
  'no-data': '重新扫描'
}
</script>

<template>
  <div class="sl-empty">
    <div class="sl-empty__icon" aria-hidden="true">
      <svg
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
    <h3 class="sl-empty__title">{{ titleMap[variant] }}</h3>
    <p class="sl-empty__desc">{{ descMap[variant] }}</p>
    <button class="sl-empty__action" @click="$emit('action')">
      {{ actionMap[variant] }}
    </button>
  </div>
</template>

<style scoped>
.sl-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-16) var(--gh-space-8);
  margin: var(--gh-space-8) auto;
  max-width: 480px;
  text-align: center;
}
.sl-empty__icon {
  width: 72px;
  height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--gh-radius-full);
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
  margin-bottom: var(--gh-space-5);
}
.sl-empty__title {
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  margin: 0 0 var(--gh-space-2);
  letter-spacing: -0.01em;
}
.sl-empty__desc {
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
  line-height: var(--gh-leading-normal);
  margin: 0 0 var(--gh-space-6);
}
.sl-empty__action {
  padding: var(--gh-space-2) var(--gh-space-5);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  cursor: pointer;
  transition: border-color var(--gh-duration-normal) var(--gh-ease);
}
.sl-empty__action:hover {
  border-color: var(--gh-border-strong);
}
</style>
