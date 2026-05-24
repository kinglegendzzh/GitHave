<script setup>
/**
 * SpaceLensV2 — 空间透镜 v2
 *
 * spec-002 v2 strategy C3 ship。第一次对外（alpha）：
 * - SlAlphaBanner（顶部 + Switch back 逃生门）
 * - SlToolbar（仓库 + 扫描 + 4 次按钮）
 * - SlFileTypeBar（文件类型紧凑 / 展开）
 * - SlSunburst（D3 旭日图 + hover/click）
 * - SlBreadcrumb（底部 sticky）
 * - SlHoverBubble（跟随鼠标）
 * - 工具条次按钮触发 sheet：未实现 → SlEmptyState 占位卡 + 逃生门
 *
 * 状态来源：唯一 useSpaceLens()。
 */
import { onMounted, onBeforeUnmount, ref, computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSpaceLens } from '../composables/useSpaceLens.js'
import { readAndConsumeHandoff, writeHandoff } from '../utils/quickstartHandoff'
import SlAlphaBanner from '../components/SpaceLens/SlAlphaBanner.vue'
import SlToolbar from '../components/SpaceLens/SlToolbar.vue'
import SlFileTypeBar from '../components/SpaceLens/SlFileTypeBar.vue'
import SlSunburst from '../components/SpaceLens/SlSunburst.vue'
import SlHoverBubble from '../components/SpaceLens/SlHoverBubble.vue'
import SlNodeSheet from '../components/SpaceLens/SlNodeSheet.vue'
import SlActionSheet from '../components/SpaceLens/SlActionSheet.vue'
import SlToast from '../components/SpaceLens/SlToast.vue'
import SlDirectoryList from '../components/SpaceLens/SlDirectoryList.vue'
import SlContextMenu from '../components/SpaceLens/SlContextMenu.vue'
import SlEmptyState from '../components/SpaceLens/SlEmptyState.vue'
import AnalysisReportModal from '../components/ai/AnalysisReportModal.vue'

defineOptions({ name: 'SpaceLensV2' })

const route = useRoute()
const store = useSpaceLens()

// C8: 仅当用户主动通过 /space-v2 alias 进来时显示 banner（提示这是 v2）；
// /space 直接进则不显示 banner（已是默认）
const showAlphaBanner = computed(() => route.name === 'spaceV2')

// v2.5: AnalysisReportModal 的 v-model 桥接到 store.analysisModal.visible
// v2.7 fix: setter 在 v 与当前一致时直接返回，避免 v-dialog 过渡期间
//   重复设置触发 watch 二次启动 SSE
const analysisModalVisible = computed({
  get: () => store.analysisModal.visible,
  set: (v) => {
    const cur = !!store.analysisModal.visible
    if (cur === !!v) return // 无变化，跳过
    if (v) {
      store.analysisModal.visible = true
    } else {
      store.closeAnalysisModal()
    }
  }
})

// hover 状态（SlSunburst emit → 本组件持有 → SlHoverBubble 消费）
const hoverState = ref({ visible: false, x: 0, y: 0, node: null })

function onSunburstHover({ node, event }) {
  hoverState.value = {
    visible: true,
    x: event?.clientX || 0,
    y: event?.clientY || 0,
    node
  }
}

function onSunburstLeave() {
  hoverState.value.visible = false
}

// C6: 所有 sheet kind 都路由到 SlActionSheet（不再有 placeholder）

// 主舞台空状态：未数据
const emptyConfig = computed(() => {
  if (store.isScanning) {
    return {
      title: '正在扫描',
      hint: store.progress?.message || '请稍候…',
      icon: 'mdi-radar'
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
    hint: '从顶部下拉选仓库；扫描完成后此处将出现旭日图',
    icon: 'mdi-folder-search-outline'
  }
})

// C4: 全局 ESC — 关 sheet / 关 node sheet / drillUp 一层
function onKeydown(event) {
  if (event.key !== 'Escape') return
  // v2.5: 分析 modal 打开时 ESC 不影响 breadcrumb（modal 自己 persistent
  // 由其内部关闭按钮处理）
  if (store.analysisModal.visible) return
  if (store.contextMenu) {
    store.closeContextMenu()
    return
  }
  if (store.activeSheet) {
    store.closeSheet()
    return
  }
  if (store.activeNodeSheet) {
    store.closeNodeSheet()
    return
  }
  if (store.breadcrumb.length > 0) {
    store.drillUp(store.breadcrumb.length - 1)
  }
}

// QuickStart → /space 接管：本地路径 + quick 模式直接进 SpaceLens 自动扫描
// 协议见 utils/quickstartHandoff.js
// 注意 URL 类 handoff 由 /repo 接管（需先 clone），如这里读到 url 则原样回写让 /repo 拿
async function consumeQuickStartHandoff() {
  const { payload, reason } = readAndConsumeHandoff()
  if (!payload) {
    if (reason !== 'empty') console.log('[SpaceLensV2] handoff 跳过:', reason)
    return false
  }
  // url 类 handoff 不归 /space 管，回写让 /repo 后续读取
  if (payload.kind !== 'local') {
    writeHandoff(payload)
    return false
  }
  store.repoPath = payload.path
  console.log('[SpaceLensV2] 从快速开始接管，path=', payload.path, 'mode=', payload.mode)
  // 等待 store 一轮 reactivity 后触发扫描
  await Promise.resolve()
  try {
    await store.triggerScan({ fullScan: payload.mode === 'full' })
  } catch (err) {
    console.error('[SpaceLensV2] handoff 自动扫描失败:', err)
  }
  return true
}

onMounted(async () => {
  await store.loadRepos()

  // 优先消费快速开始 handoff；命中则不再读 route.params
  const handoffHit = await consumeQuickStartHandoff()

  if (!handoffHit) {
    const lp = route.params.localPath
    if (lp && typeof lp === 'string') {
      store.repoPath = lp
    }
  }

  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="sl-v2-page">
    <!-- C8 cutover：默认不显示 banner；如想试 legacy 见侧栏入口 -->
    <SlAlphaBanner v-if="showAlphaBanner" stage="rc" message="Feature parity 达成" />
    <SlToolbar />
    <SlFileTypeBar />

    <main class="sl-v2-page__stage">
      <div class="sl-v2-page__chart">
        <SlSunburst v-if="store.lensData" @hover="onSunburstHover" @leave="onSunburstLeave" />
        <SlEmptyState
          v-else
          :title="emptyConfig.title"
          :hint="emptyConfig.hint"
          :icon="emptyConfig.icon"
        />
      </div>
      <SlDirectoryList v-if="store.lensData" />
    </main>

    <!-- hover bubble (teleport to body) -->
    <SlHoverBubble
      :visible="hoverState.visible"
      :position="{ x: hoverState.x, y: hoverState.y }"
      :node="hoverState.node"
    />

    <!-- 节点详情 sheet (C5) -->
    <SlNodeSheet />

    <!-- 通用 Action Sheet (C6-C7)：palette/weight/report/architecture/finder/index -->
    <SlActionSheet />

    <!-- Toast (C7) -->
    <SlToast />

    <!-- 右键菜单 (v2.1 polish) -->
    <SlContextMenu />

    <!-- 分析报告 / 流程图 流式输出 modal (v2.5 polish) -->
    <AnalysisReportModal
      v-model="analysisModalVisible"
      :repo-i-d="store.analysisModal.repoID"
      :target-path="store.analysisModal.targetPath"
      :scope-text="store.analysisModal.scopeText"
      :whole-code="store.analysisModal.wholeCode"
      :api="store.analysisModal.apiType"
      :count="store.analysisModal.count"
      :config="store.analysisModal.config"
    />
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

.sl-v2-page__stage {
  position: relative;
  flex: 1 1 0;
  display: flex;
  flex-direction: row;
  align-items: stretch; /* v2.7: 强制子项垂直填满 */
  /* v2.8 fix: 必须 min-height:0 覆盖 flex item 默认 min-block-size:auto，
     否则 RecycleScroller 的 __item-wrapper(min-height) 会把 stage 直接撑高，
     连带 sl-v2-page__chart 被 stretch 拉伸，SVG 视觉上向下居中偏移 */
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.sl-v2-page__chart {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0; /* 防止 SVG 撑大父容器 */
  overflow: hidden;
}

/* v2.1 polish: 面包屑改到 SlSunburst 内部，自适应不再被截断；
   原 .sl-v2-page__breadcrumb 已移除 */

@media (max-width: 900px) {
  .sl-v2-page__stage {
    flex-direction: column;
  }
}
</style>
