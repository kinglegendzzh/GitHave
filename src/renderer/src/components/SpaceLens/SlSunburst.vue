<script setup>
/**
 * SlSunburst — 空间透镜主舞台（D3 旭日图容器）
 *
 * spec-002 v2 C3 ship。
 *
 * 状态来源：唯一 useSpaceLens()。data 来自 store.lensData。
 * 右上角浮动 icon 组（🎨 调色板 / ⚙ 权重 / 🧠 AI 参考）→ openSheet。
 * 节点 hover → store 内部 activeNode + 父组件可放 SlHoverBubble；
 * 节点 click → drillInto / openNodeSheet（C5 接 sheet）。
 */
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useSpaceLens } from '../../composables/useSpaceLens.js'
import { createSunburst, nodeToPlain } from '../../utils/sunburstRender.js'
import { buildNodeContextMenuItems } from '../../utils/spaceLensContextMenu.js'
import SlBreadcrumb from './SlBreadcrumb.vue'

defineOptions({ name: 'SlSunburst' })

const store = useSpaceLens()
const router = useRouter()

const svgEl = ref(null)
const stageEl = ref(null)
let instance = null
let resizeObserver = null
let _resizeRaf = null

// hover 状态 emit 给父级 SlHoverBubble
const emit = defineEmits(['hover', 'leave'])

function buildInstance() {
  if (!svgEl.value || !store.lensData) return
  cleanupInstance() // 仅清 D3，保留 ResizeObserver
  instance = createSunburst({
    svgEl: svgEl.value,
    data: store.lensData,
    palette: store.palette,
    callbacks: {
      onHover: (node, event) => {
        const plain = nodeToPlain(node)
        emit('hover', { node: plain, event })
        // v2.5: 异步拉索引统计（带缓存，无重复请求）
        if (plain.path) {
          store.loadIndexStatus(plain.path).catch(() => {})
        }
      },
      onLeave: () => {
        emit('leave')
      },
      onClick: (node) => {
        if (!node) return
        const plain = nodeToPlain(node)
        // 单击：目录钻取；叶子（文件）→ 节点 sheet
        if (node.children) {
          // 构造完整祖先链（root → ... → 目标，不含 root）
          // node.ancestors() 返回 [node, parent, ..., root]
          const chain = node
            .ancestors()
            .slice(0, -1) // 去掉 root
            .reverse() // root 端 → leaf 端
            .map(nodeToPlain)
          store.drillInto(plain, chain)
          instance?.focusTo(node)
        } else {
          store.openNodeSheet(plain)
        }
      },
      onContextMenu: (node, event) => {
        if (!node) return
        const plain = nodeToPlain(node)
        // 异步 fire-and-forget 拉索引状态；菜单先以 cached 状态打开，
        // 状态到达后用户可看到反馈（或下次右键时已就位）
        if (plain.path) store.loadIndexStatus(plain.path).catch(() => {})
        store.openContextMenu({
          x: event.clientX,
          y: event.clientY,
          node: plain,
          items: buildNodeContextMenuItems(plain, { store, router })
        })
      },
      onDrillUp: (depth) => {
        // 中心圆点击 → store.drillUp 维护 breadcrumb + focusController
        // 反向触发 D3 zoom-out
        store.drillUp(depth)
      }
    }
  })

  // C4: 注册 focus 控制器；v2.5 polish 新增 focusByPath
  store.registerFocusController({
    focusToDepth(depth) {
      instance?.focusToDepth?.(depth)
    },
    focusByPath(fullPath) {
      instance?.focusByPath?.(fullPath)
    }
  })
}

// 仅清理 D3 实例 + focusController（buildInstance 重建前调用）
// 不动 resizeObserver — 它在 onMounted/onBeforeUnmount 单独管理
function cleanupInstance() {
  store.unregisterFocusController()
  if (instance) {
    instance.cleanup()
    instance = null
  }
}

function cleanupAll() {
  cleanupInstance()
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  if (_resizeRaf) {
    cancelAnimationFrame(_resizeRaf)
    _resizeRaf = null
  }
}

// 容器尺寸变化 → 重建（rAF 节流避免 resize 风暴）
function observeResize() {
  if (resizeObserver || !stageEl.value) return
  let lastW = 0
  let lastH = 0
  resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0]
    if (!entry) return
    const { width, height } = entry.contentRect
    if (Math.abs(width - lastW) < 8 && Math.abs(height - lastH) < 8) return
    lastW = width
    lastH = height
    if (_resizeRaf) cancelAnimationFrame(_resizeRaf)
    _resizeRaf = requestAnimationFrame(() => {
      _resizeRaf = null
      if (store.lensData) buildInstance()
    })
  })
  resizeObserver.observe(stageEl.value)
}

// 数据变化 → 重建（rAF 调度避免阻塞 + 跳过引用相同的重复触发）
let _rebuildHandle = null
let _lastBuiltRef = null
watch(
  () => store.lensData,
  async (newData) => {
    if (newData === _lastBuiltRef) return
    _lastBuiltRef = newData
    if (_rebuildHandle) cancelAnimationFrame(_rebuildHandle)
    _rebuildHandle = requestAnimationFrame(async () => {
      _rebuildHandle = null
      await nextTick()
      buildInstance()
    })
  }
)

// 调色板变化 → 平滑切换
watch(
  () => store.palette,
  (newPalette) => {
    instance?.update(newPalette)
  },
  { deep: true }
)

// 外部 hover（来自 SlDirectoryList）→ 高亮对应扇区
watch(
  () => store.externalHoverPath,
  (newPath) => {
    instance?.highlightByPath?.(newPath)
  }
)

onMounted(async () => {
  await nextTick()
  if (store.lensData) buildInstance()
  observeResize()
})

onBeforeUnmount(cleanupAll)

function onIconClick(kind) {
  store.openSheet(kind)
}
</script>

<template>
  <div ref="stageEl" class="sl-sb">
    <svg ref="svgEl" class="sl-sb__svg" role="img" :aria-label="$t('subviews.sl.sunburst.ariaSvg')"></svg>

    <!-- 面包屑（底部居中，浮在 SVG 上方）— v2.1 polish 从 SpaceLensV2
         移到 SlSunburst 内部，避免被 stage overflow 截掉 -->
    <div class="sl-sb__breadcrumb">
      <SlBreadcrumb />
    </div>

    <!-- 浮动 icon 组（右上角） -->
    <div class="sl-sb__floating">
      <button
        type="button"
        class="sl-sb__icon"
        :title="$t('subviews.sl.sunburst.palette')"
        :aria-label="$t('subviews.sl.sunburst.openPalette')"
        @click="onIconClick('palette')"
      >
        <i class="mdi mdi-palette-outline" aria-hidden="true"></i>
      </button>
      <button
        type="button"
        class="sl-sb__icon"
        :title="$t('subviews.sl.sunburst.weight')"
        :aria-label="$t('subviews.sl.sunburst.openWeight')"
        @click="onIconClick('weight')"
      >
        <i class="mdi mdi-tune-variant" aria-hidden="true"></i>
      </button>
      <button
        type="button"
        class="sl-sb__icon"
        :class="{ 'sl-sb__icon--active': store.aiReferenceMode }"
        :title="store.aiReferenceMode ? $t('subviews.sl.sunburst.aiRefFull') : $t('subviews.sl.sunburst.aiRefIndex')"
        :aria-label="$t('subviews.sl.sunburst.toggleAiRef')"
        @click="store.setAiReferenceMode(!store.aiReferenceMode)"
      >
        <i class="mdi mdi-brain" aria-hidden="true"></i>
      </button>
    </div>
  </div>
</template>

<style scoped>
.sl-sb {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--gh-bg-0);
  min-height: 480px;
  overflow: hidden;
}

.sl-sb__svg {
  width: 100%;
  height: 100%;
  max-width: 720px;
  max-height: 720px;
  display: block;
}

.sl-sb__breadcrumb {
  position: absolute;
  bottom: var(--gh-space-3, 12px);
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 32px);
  z-index: 4;
}

.sl-sb__floating {
  position: absolute;
  top: var(--gh-space-4, 16px);
  right: var(--gh-space-4, 16px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 5;
}

.sl-sb__icon {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-full, 999px);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    transform var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-sb__icon:hover {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

.sl-sb__icon:active {
  transform: translateY(1px);
}

.sl-sb__icon--active {
  background-color: var(--gh-brand-subtle);
  border-color: var(--gh-brand);
  color: var(--gh-brand);
}

.sl-sb__icon .mdi {
  font-size: 18px;
}
</style>
