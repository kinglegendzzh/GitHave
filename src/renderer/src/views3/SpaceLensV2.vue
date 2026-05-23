<script setup>
/**
 * SpaceLensV2 — 空间透镜 v2（spec-002 v2 strategy）
 *
 * C1 ship：仅空骨架 + dev preview 占位卡 + useSpaceLens composable 单例消费验证。
 * 后续 cut（C2-C7）逐步装上 SlToolbar / SlSunburst / sheet 系统。
 * C8 cutover 后此文件升为 /space 默认。
 *
 * 状态来源：唯一从 useSpaceLens() 读写。**禁止**在本文件持有业务 ref。
 */
import { onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useSpaceLens } from '../composables/useSpaceLens.js'
import SlEmptyState from '../components/SpaceLens/SlEmptyState.vue'

defineOptions({ name: 'SpaceLensV2' })

const route = useRoute()
const store = useSpaceLens()

onMounted(async () => {
  // C1：仅验证 composable 可消费 + 仓库列表能加载（loadRepos 已是真实实现）
  await store.loadRepos()

  // 如果路由参数带了 localPath，预填到 repoPath（C2 才接 triggerScan）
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
      <div class="sl-v2-page__hint">
        C1 阶段：路由 + 骨架就位 · 后续 cut 将上线工具条 / 旭日图 / sheet
      </div>
    </header>

    <main class="sl-v2-page__main">
      <SlEmptyState variant="dev-preview" icon="mdi-flask-outline">
        <template #default>
          <div class="sl-v2-page__diag">
            <div class="sl-v2-page__diag-row">
              <span class="sl-v2-page__diag-label">composable</span>
              <span class="sl-v2-page__diag-value">useSpaceLens() OK</span>
            </div>
            <div class="sl-v2-page__diag-row">
              <span class="sl-v2-page__diag-label">repos loaded</span>
              <span class="sl-v2-page__diag-value">{{ store.repos.length }}</span>
            </div>
            <div class="sl-v2-page__diag-row">
              <span class="sl-v2-page__diag-label">route.localPath</span>
              <span class="sl-v2-page__diag-value">{{ route.params.localPath || '(none)' }}</span>
            </div>
            <div class="sl-v2-page__diag-row">
              <span class="sl-v2-page__diag-label">repoPath in store</span>
              <span class="sl-v2-page__diag-value">{{ store.repoPath || '(empty)' }}</span>
            </div>
          </div>
        </template>
      </SlEmptyState>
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
