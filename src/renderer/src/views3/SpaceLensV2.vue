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
import SlAlphaBanner from '../components/SpaceLens/SlAlphaBanner.vue'
import SlToolbar from '../components/SpaceLens/SlToolbar.vue'
import SlFileTypeBar from '../components/SpaceLens/SlFileTypeBar.vue'
import SlSunburst from '../components/SpaceLens/SlSunburst.vue'
import SlBreadcrumb from '../components/SpaceLens/SlBreadcrumb.vue'
import SlHoverBubble from '../components/SpaceLens/SlHoverBubble.vue'
import SlNodeSheet from '../components/SpaceLens/SlNodeSheet.vue'
import SlEmptyState from '../components/SpaceLens/SlEmptyState.vue'

defineOptions({ name: 'SpaceLensV2' })

const route = useRoute()
const store = useSpaceLens()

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

// 未实现的 action sheet kind → 展示占位卡（C5-C7 接通后会被实际 sheet 替代）
const PLACEHOLDER_KINDS = {
  index: {
    title: '🚧 构建索引',
    hint: '这个功能将在 C7 cut 上线到 v2。当前请使用 v1 路径。',
    deepLinkLabel: '在 v1 中打开'
  },
  finder: {
    title: '🚧 代码视窗',
    hint: '此入口的 v2 sheet 还在路线图里（C7）。',
    deepLinkLabel: '在 v1 中打开'
  },
  architecture: {
    title: '🚧 解释 / 生成流程图',
    hint: '架构图 sheet 将于 C7 上线。',
    deepLinkLabel: '在 v1 中打开'
  },
  report: {
    title: '🚧 生成代码分析报告',
    hint: '报告生成 sheet 将于 C7 上线。',
    deepLinkLabel: '在 v1 中打开'
  },
  palette: {
    title: '🎨 配色方案',
    hint: '色卡选择 sheet 将于 C6 上线。',
    deepLinkLabel: '在 v1 中打开'
  },
  weight: {
    title: '⚙ 权重配置',
    hint: '权重 sheet 将于 C6 上线。',
    deepLinkLabel: '在 v1 中打开'
  }
}

const placeholderConfig = computed(() => {
  const k = store.activeSheet
  if (!k) return null
  const cfg = PLACEHOLDER_KINDS[k]
  if (!cfg) return null
  const lp = store.repoPath || ''
  return {
    ...cfg,
    deepLink: lp
      ? `/space/${encodeURIComponent(lp)}?ref=v2&action=${k}`
      : `/space?ref=v2&action=${k}`
  }
})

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

onMounted(async () => {
  await store.loadRepos()

  const lp = route.params.localPath
  if (lp && typeof lp === 'string') {
    store.repoPath = lp
  }

  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="sl-v2-page">
    <SlAlphaBanner stage="beta" message="节点详情已就绪" />
    <SlToolbar />
    <SlFileTypeBar />

    <main class="sl-v2-page__stage">
      <SlSunburst v-if="store.lensData" @hover="onSunburstHover" @leave="onSunburstLeave" />
      <SlEmptyState
        v-else
        :title="emptyConfig.title"
        :hint="emptyConfig.hint"
        :icon="emptyConfig.icon"
      />

      <!-- 面包屑（底部 sticky） -->
      <div v-if="store.lensData" class="sl-v2-page__breadcrumb">
        <SlBreadcrumb />
      </div>
    </main>

    <!-- hover bubble (teleport to body) -->
    <SlHoverBubble
      :visible="hoverState.visible"
      :position="{ x: hoverState.x, y: hoverState.y }"
      :node="hoverState.node"
    />

    <!-- 节点详情 sheet (C5) -->
    <SlNodeSheet />

    <!-- C3-C6: 占位 sheet（未实现的 kind 渲染 SlEmptyState 逃生门）。
         C5+ 会被真实 sheet 取代。-->
    <div v-if="placeholderConfig" class="sl-v2-page__placeholder-sheet">
      <div class="sl-v2-page__placeholder-backdrop" @click="store.closeSheet()"></div>
      <div class="sl-v2-page__placeholder-panel">
        <button
          type="button"
          class="sl-v2-page__placeholder-close"
          aria-label="关闭"
          @click="store.closeSheet()"
        >
          <i class="mdi mdi-close" aria-hidden="true"></i>
        </button>
        <SlEmptyState
          :title="placeholderConfig.title"
          :hint="placeholderConfig.hint"
          :deep-link="placeholderConfig.deepLink"
          :deep-link-label="placeholderConfig.deepLinkLabel"
          icon="mdi-construction"
        />
      </div>
    </div>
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
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 480px;
}

.sl-v2-page__breadcrumb {
  position: absolute;
  bottom: var(--gh-space-4, 16px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  max-width: calc(100% - 32px);
}

/* C3 占位 sheet（C5+ 用真实 SlNodeSheet/SlActionSheet 取代） */
.sl-v2-page__placeholder-sheet {
  position: fixed;
  inset: 0;
  z-index: 8000;
  display: flex;
  justify-content: flex-end;
}

.sl-v2-page__placeholder-backdrop {
  position: absolute;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.3);
  cursor: pointer;
}

.sl-v2-page__placeholder-panel {
  position: relative;
  width: 480px;
  max-width: 90vw;
  background-color: var(--gh-bg-0);
  border-left: 1px solid var(--gh-border);
  box-shadow: -8px 0 24px rgba(0, 0, 0, 0.12);
  display: flex;
  flex-direction: column;
  padding: var(--gh-space-6, 24px);
  animation: sl-sheet-slide-in 220ms var(--gh-ease, ease) both;
}

@keyframes sl-sheet-slide-in {
  from {
    transform: translateX(100%);
    opacity: 0.4;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

.sl-v2-page__placeholder-close {
  position: absolute;
  top: var(--gh-space-3, 12px);
  right: var(--gh-space-3, 12px);
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: 50%;
  color: var(--gh-text-3);
  cursor: pointer;
  transition: all var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-v2-page__placeholder-close:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.sl-v2-page__placeholder-close .mdi {
  font-size: 16px;
}
</style>
