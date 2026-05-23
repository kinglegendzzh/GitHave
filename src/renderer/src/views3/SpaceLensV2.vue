<script setup>
/**
 * SpaceLensV2 — 空间透镜 v2（spec-002 v2 strategy）
 *
 * C2 ship：装上 SlToolbar，扫描 IPC 接通，loading 进度可见。
 * 主舞台仍是 SlEmptyState 占位（C3 才上旭日图）。
 *
 * 状态来源：唯一从 useSpaceLens() 读写。**禁止**在本文件持有业务 ref。
 */
import { onMounted, computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSpaceLens } from '../composables/useSpaceLens.js'
import SlToolbar from '../components/SpaceLens/SlToolbar.vue'
import SlEmptyState from '../components/SpaceLens/SlEmptyState.vue'

defineOptions({ name: 'SpaceLensV2' })

const route = useRoute()
const store = useSpaceLens()

// 占位卡变体：未扫描 / 扫描中 / 扫描完成（无图，C3 接旭日图）
const stagePlaceholder = computed(() => {
  if (store.isScanning) {
    return {
      title: '正在扫描',
      hint: store.progress?.message || '请稍候…',
      icon: 'mdi-radar'
    }
  }
  if (store.lensData) {
    return {
      title: '扫描已完成',
      hint: '🚧 旭日图将在 C3 上线 — 当前数据已就绪',
      icon: 'mdi-chart-donut-variant'
    }
  }
  if (store.repoPath) {
    return {
      title: '点击「深度扫描」开始',
      hint: '选定仓库已就位，点工具栏的「深度扫描」按钮开始扫描',
      icon: 'mdi-cursor-default-click-outline'
    }
  }
  return {
    title: '先选一个仓库',
    hint: '从顶部下拉选仓库；扫描完成后此处将出现旭日图（C3）',
    icon: 'mdi-folder-search-outline'
  }
})

onMounted(async () => {
  await store.loadRepos()

  const lp = route.params.localPath
  if (lp && typeof lp === 'string') {
    store.repoPath = lp
  }
})
</script>

<template>
  <div class="sl-v2-page">
    <header class="sl-v2-page__header">
      <div class="sl-v2-page__brand">
        <i class="mdi mdi-radar" aria-hidden="true"></i>
        <span class="sl-v2-page__title">SpaceLens</span>
        <span class="sl-v2-page__badge">V2 Dev Preview</span>
      </div>
    </header>

    <SlToolbar />

    <main class="sl-v2-page__main">
      <SlEmptyState
        :title="stagePlaceholder.title"
        :hint="stagePlaceholder.hint"
        :icon="stagePlaceholder.icon"
      />
    </main>
  </div>
</template>

<style scoped>
.sl-v2-page {
  width: 100%;
  height: 100%;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background-color: var(--gh-bg-0);
  color: var(--gh-text-1);
  font-family: var(--gh-font-sans, system-ui, sans-serif);
}

.sl-v2-page__header {
  padding: var(--gh-space-6, 24px) var(--gh-space-8, 32px);
  border-bottom: 1px solid var(--gh-border-subtle);
  background-color: var(--gh-bg-1);
}

.sl-v2-page__brand {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  font-size: var(--gh-text-xl, 20px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  letter-spacing: -0.01em;
}

.sl-v2-page__brand .mdi {
  color: var(--gh-brand);
  font-size: 24px;
}

.sl-v2-page__title {
  font-size: inherit;
}

.sl-v2-page__badge {
  margin-left: var(--gh-space-2, 8px);
  padding: 2px 8px;
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-warning);
  background-color: var(--gh-warning-subtle);
  border: 1px solid var(--gh-warning);
  border-radius: var(--gh-radius-sm, 4px);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sl-v2-page__hint {
  margin-top: var(--gh-space-1, 4px);
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
}

.sl-v2-page__main {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-8, 32px);
}

.sl-v2-page__diag {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: var(--gh-space-4, 16px);
  padding: var(--gh-space-3, 12px);
  background-color: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  min-width: 320px;
}

.sl-v2-page__diag-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.sl-v2-page__diag-label {
  color: var(--gh-text-3);
}

.sl-v2-page__diag-value {
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-medium, 500);
}
</style>
