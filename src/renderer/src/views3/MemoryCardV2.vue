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
import McToolbar from '../components/MemoryCard/McToolbar.vue'
import McEmptyState from '../components/MemoryCard/McEmptyState.vue'
import McRepoTable from '../components/MemoryCard/McRepoTable.vue'

defineOptions({ name: 'MemoryCardV2' })

const store = useMemoryCard()

onMounted(async () => {
  await store.fetchRepositories?.()
  // C3: 5s 自动刷新（单例保证只一份；仅在途仓库时静默重拉）
  store.startAutoRefresh?.()
})

onBeforeUnmount(() => {
  store.stopAutoRefresh?.()
})
</script>

<template>
  <div class="mc-page">
    <McAlphaBanner stage="alpha" />
    <McToolbar />

    <div class="mc-page__body">
      <!-- C2: 仓库列表表格已接入；C3 工具条 / C4 登录卡 / C5-6 sheet / C7 toast 续接 -->
      <McEmptyState
        v-if="!store.loading.value && !store.repos.value.length"
        title="还没有仓库"
        hint="先在「仓库」页添加代码仓库，再回到这里构建上下文索引。"
        icon="mdi-database-cog-outline"
      />
      <McRepoTable v-else />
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
