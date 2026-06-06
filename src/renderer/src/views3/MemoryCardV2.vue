<script setup>
/**
 * MemoryCardV2 — 上下文索引 v2（编排骨架）
 *
 * spec-008 C1 ship（dev gate）：路由 /scan-v2 拉起，骨架 + 逃生门就位，
 * 业务逐 cut 接入（C2 表格 / C3 工具条 / C4 登录卡 / C5-6 sheet / C7 toast）。
 *
 * 三铁律：状态唯一来源 useMemoryCard()；v1 整轮不动；无假按钮。
 */
import { onMounted, onBeforeUnmount } from 'vue'
import { useMemoryCard } from '../composables/useMemoryCard.js'
import McAlphaBanner from '../components/MemoryCard/McAlphaBanner.vue'
import McEmptyState from '../components/MemoryCard/McEmptyState.vue'

defineOptions({ name: 'MemoryCardV2' })

const store = useMemoryCard()

onMounted(() => {
  // C2 起接 fetchRepositories；C3 起接 startAutoRefresh
  store.fetchRepositories?.()
})

onBeforeUnmount(() => {
  store.stopAutoRefresh?.()
})
</script>

<template>
  <div class="mc-page">
    <McAlphaBanner stage="dev" />

    <div class="mc-page__body">
      <!-- C2: McToolbar / McLoginCard / McRepoTable 逐步接入；
           当前仅骨架占位，提供逃生门，绝不出现假按钮 -->
      <McEmptyState
        title="上下文索引 v2 正在搭建中"
        hint="骨架已就位，仓库列表 / 构建 / 登录 / 导入上传 将逐步接入。现在可切回 v1 使用全部功能。"
        icon="mdi-database-cog-outline"
      />
    </div>
  </div>
</template>

<style scoped>
.mc-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--gh-bg-0);
  color: var(--gh-text-1);
}
.mc-page__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--gh-space-4, 16px);
}
</style>
