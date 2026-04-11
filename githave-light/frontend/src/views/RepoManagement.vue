<script setup>
// RepoManagement - Placeholder for migration from Electron version
</script>

<template>
  <div class="page-view">
    <div class="page-view__header">
      <h1 class="page-view__title">RepoManagement</h1>
      <span class="badge badge--info">迁移中</span>
    </div>
    <div class="page-view__body">
      <div class="empty-state">
        <div class="empty-state__title">页面建设中</div>
        <div class="empty-state__desc">该页面正在从 Electron 版本迁移至 Wails 架构</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page-view {
  padding: var(--space-6);
  height: 100%;
}
.page-view__header {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-6);
}
.page-view__title {
  font-size: var(--text-xl);
  font-weight: 600;
}
.page-view__body {
  height: calc(100% - 60px);
}
</style>
