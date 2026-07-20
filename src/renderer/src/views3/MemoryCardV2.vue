<script setup>
/**
 * MemoryCardV2 — 上下文索引 v2（编排骨架）
 *
 * spec-008 C1 ship（dev gate）：路由 /scan-v2 拉起，骨架 + 逃生门就位，
 * 业务逐 cut 接入（C2 表格 / C3 工具条 / C4 登录卡 / C5-6 sheet / C7 toast）。
 *
 * 三铁律：状态唯一来源 useMemoryCard()；v1 整轮不动；无假按钮。
 */
import { onMounted, onBeforeUnmount, nextTick, computed } from 'vue'
import { useRoute } from 'vue-router'
import { useMemoryCard } from '../composables/useMemoryCard.js'
import McAlphaBanner from '../components/MemoryCard/McAlphaBanner.vue'
import McToolbar from '../components/MemoryCard/McToolbar.vue'
import McLoginCard from '../components/MemoryCard/McLoginCard.vue'
import McEmptyState from '../components/MemoryCard/McEmptyState.vue'
import McRepoTable from '../components/MemoryCard/McRepoTable.vue'
import McActionSheet from '../components/MemoryCard/McActionSheet.vue'
import McToast from '../components/MemoryCard/McToast.vue'
import ExcludeFileModal from '../components/ExcludeFileModal.vue'

defineOptions({ name: 'MemoryCardV2' })

const store = useMemoryCard()
const route = useRoute()

// C8 cutover：/scan 默认即 v2（GA，无 banner）；仅 /scan-v2 alias 显示 banner
const showBanner = computed(() => route.name === 'scanV2')

// C4: 登录回调（spec-005 链路）— 注入 nextTick 供状态翻转
function onLoginSuccess(event) {
  store.handleProtocolCallback(event, { nextTick })
}

onMounted(async () => {
  store.checkGithaveLoginStatus?.()
  window.addEventListener('githave-login-success', onLoginSuccess)
  await store.fetchRepositories?.()
  // C3: 5s 自动刷新（单例保证只一份；仅在途仓库时静默重拉）
  store.startAutoRefresh?.()
})

onBeforeUnmount(() => {
  window.removeEventListener('githave-login-success', onLoginSuccess)
  store.stopAutoRefresh?.()
})
</script>

<template>
  <div class="mc-page">
    <McAlphaBanner v-if="showBanner" stage="ga" />
    <McToolbar />

    <div class="mc-page__body">
      <!-- C4: 登录卡（spec-005 token 同步）-->
      <McLoginCard />

      <!-- C5-6 sheet / C7 toast 续接 -->
      <McEmptyState
        v-if="!store.loading.value && !store.repos.value.length"
        :title="$t('pages.memoryCard.noRepoTitle')"
        :hint="$t('pages.memoryCard.noRepoHint')"
        icon="mdi-database-cog-outline"
      />
      <McRepoTable v-else />
    </div>

    <!-- C5: 统一右侧 sheet（build / C6 import·upload）-->
    <McActionSheet />

    <!-- C7: 排除规则（复用 v1 ExcludeFileModal）+ Toast 通知 -->
    <ExcludeFileModal
      v-model="store.excludeShow.value"
      :excluded-files="store.currentExcludeRepo.value ? store.currentExcludeRepo.value.excludeRule : []"
      :proj-dir="store.currentExcludeRepo.value ? store.currentExcludeRepo.value.local_path : ''"
      @update:excludedFiles="
        (files) => {
          if (store.currentExcludeRepo.value) store.currentExcludeRepo.value.excludeRule = files
        }
      "
    />
    <McToast />
  </div>
</template>

<style scoped>
.mc-page {
  display: flex;
  flex-direction: column;
  /* 匹配 app 给 v-main 内 .v-container 的高度（v1 根是 v-container 才能滚动）；
     .mc-page 是普通 div 命不中那条规则，必须显式给视口高度，否则塌成 0 不可滚 */
  height: calc(100vh - 60px);
  background: var(--gh-bg-0);
  color: var(--gh-text-1);
}
.mc-page__body {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: var(--gh-space-4, 16px);
}
</style>
