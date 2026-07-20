<script setup>
/**
 * 脉络感知 4 视图切换容器
 * spec-001 T08 实现，T09 保留 el-tree 决策。
 *
 * 4 视图：
 *  - network       D3 力导向图（容器 #network-graph）
 *  - flat          目录树（el-tree，决策 1 保留至下一轮 spec）
 *  - hierarchical  D3 树状图（容器 #hierarchical-graph）
 *  - sunburst      D3 旭日图（容器 #sunburst-graph）
 *
 * 设计要点：
 *  - 使用 v-show（不是 v-if），避免 D3 容器重建
 *  - id 不受 scoped 影响，父组件可用 document.getElementById 接管渲染
 *  - 节点阈值滑块仅 network tab 浮在右下角
 *  - el-tree / el-tag / el-icon / el-tooltip 标 TODO 留到下一轮 spec
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Document, Folder } from '@element-plus/icons-vue'

defineOptions({ name: 'MgViewTabs' })

const { t } = useI18n()

// props 在 template 中直接引用，script 无需保留 const props
defineProps({
  active: { type: String, default: 'network' },
  flatData: { type: Array, default: () => [] },
  nodeThreshold: { type: Number, default: 3000 },
  maxNodes: { type: Number, default: 3000 },
  loading: { type: Boolean, default: false },
  expandedKeys: { type: Array, default: () => [] },
  hasData: { type: Boolean, default: false } // 是否已加载数据（控制空态）
})

const emit = defineEmits([
  'update:active',
  'update:nodeThreshold',
  'threshold-change', // 松手才触发（节流）
  'select-node',
  'node-expand',
  'node-collapse',
  'open-quick-nav'
])

const TABS = computed(() => [
  { key: 'network',      label: t('subviews.mg.viewTabs.tabNetwork'),      icon: 'graph' },
  { key: 'flat',         label: t('subviews.mg.viewTabs.tabFlatTree'),     icon: 'tree' },
  { key: 'hierarchical', label: t('subviews.mg.viewTabs.tabHierarchical'), icon: 'branches' },
  { key: 'sunburst',     label: t('subviews.mg.viewTabs.tabSunburst'),     icon: 'sun' }
])

function onSliderInput(e) {
  emit('update:nodeThreshold', Number(e.target.value))
}

function onSliderChange(e) {
  emit('threshold-change', Number(e.target.value))
}
</script>

<template>
  <div class="mg-tabs">
    <!-- ── Tab 头 segmented ─────────────────────── -->
    <nav class="mg-tabs__nav" role="tablist">
      <button
        v-for="t in TABS"
        :key="t.key"
        type="button"
        class="mg-tabs__tab"
        :class="{ 'is-active': active === t.key }"
        role="tab"
        :aria-selected="active === t.key"
        @click="emit('update:active', t.key)"
      >
        {{ t.label }}
      </button>
    </nav>

    <!-- ── Panes ──────────────────────────────── -->
    <div class="mg-tabs__panes">
      <!-- network -->
      <section v-show="active === 'network'" class="mg-tab-pane" role="tabpanel">
        <div id="network-graph" class="mg-graph-view"></div>

        <!-- 浮动控制条（仅 network） -->
        <div class="mg-tab-controls">
          <div class="mg-threshold">
            <input
              type="range"
              :min="1"
              :max="maxNodes"
              :step="1"
              :value="nodeThreshold"
              class="mg-threshold__slider"
              :aria-label="$t('subviews.mg.viewTabs.thresholdAria', { current: nodeThreshold, max: maxNodes })"
              @input="onSliderInput"
              @change="onSliderChange"
            />
            <span class="mg-threshold__label">
              {{ $t('subviews.mg.viewTabs.visibleNodes') }} <strong>{{ nodeThreshold }}</strong> / {{ maxNodes }}
            </span>
          </div>
          <button
            type="button"
            class="mg-quick-nav-btn"
            :title="$t('subviews.mg.viewTabs.quickNavTitle')"
            @click="emit('open-quick-nav')"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            {{ $t('subviews.mg.viewTabs.quickNav') }}
          </button>
        </div>
      </section>

      <!-- flat (目录树) — 决策 1：保留 el-tree 簇至下一轮 spec -->
      <section v-show="active === 'flat'" class="mg-tab-pane mg-tab-pane--flat" role="tabpanel">
        <div v-if="loading" class="mg-flat__loading">{{ $t('subviews.mg.viewTabs.loading') }}</div>
        <div v-else-if="flatData.length > 0" class="mg-flat__tree">
          <!-- TODO(spec-001 next): replace el-tree with virtual list (see plan.md 决策 1) -->
          <el-tree
            :data="flatData"
            node-key="id"
            :default-expanded-keys="expandedKeys"
            :props="{ children: 'children', label: 'name' }"
            @node-expand="(data) => emit('node-expand', data)"
            @node-collapse="(data) => emit('node-collapse', data)"
          >
            <template #default="{ data }">
              <div class="mg-flat__node" :class="{ 'has-desc': data.hasDesc }">
                <span
                  class="mg-flat__name"
                  :class="data.type === 'file' ? 'is-file' : 'is-dir'"
                  :title="data.path"
                  @click.stop="emit('select-node', data)"
                >
                  <el-icon v-if="data.type === 'directory'"><Folder /></el-icon>
                  <el-icon v-else><Document /></el-icon>
                  {{ data.name || $t('subviews.mg.viewTabs.rootFallback') }}
                  <span
                    class="mg-flat__chip"
                    :class="data.hasDesc ? 'mg-flat__chip--ok' : 'mg-flat__chip--muted'"
                  >
                    {{ data.hasDesc ? $t('subviews.mg.viewTabs.analyzed') : $t('subviews.mg.viewTabs.notAnalyzed') }}
                  </span>
                  <span
                    v-if="data.hasIndex && data.type === 'file'"
                    class="mg-flat__chip mg-flat__chip--accent"
                    >{{ $t('subviews.mg.viewTabs.indexed') }}</span
                  >
                </span>

                <span class="mg-flat__path">{{ data.path || '-' }}</span>

                <span class="mg-flat__meta">
                  <span v-if="data.size" class="mg-flat__chip mg-flat__chip--muted">
                    {{ $t('subviews.mg.viewTabs.functions', { count: data.size }) }}
                  </span>
                  <span v-if="data.childrenCount" class="mg-flat__chip mg-flat__chip--ok">
                    {{ $t('subviews.mg.viewTabs.children', { count: data.childrenCount }) }}
                  </span>
                  <button
                    type="button"
                    class="mg-flat__detail-btn"
                    :disabled="!data.hasDesc"
                    @click.stop="emit('select-node', data)"
                  >
                    {{ $t('subviews.mg.viewTabs.detail') }}
                  </button>
                </span>
              </div>
            </template>
          </el-tree>
        </div>
        <div v-else class="mg-flat__empty">
          <p>{{ $t('subviews.mg.viewTabs.pickRepoHint') }}</p>
        </div>
      </section>

      <!-- hierarchical -->
      <section v-show="active === 'hierarchical'" class="mg-tab-pane" role="tabpanel">
        <div id="hierarchical-graph" class="mg-graph-view"></div>
      </section>

      <!-- sunburst -->
      <section v-show="active === 'sunburst'" class="mg-tab-pane" role="tabpanel">
        <div id="sunburst-graph" class="mg-graph-view"></div>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* ── 容器 ────────────────────────────────────── */
.mg-tabs {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-lg);
  overflow: hidden;
}

/* ── Tab 头 segmented ─────────────────────────── */
.mg-tabs__nav {
  display: flex;
  align-items: center;
  gap: 0;
  padding: 0 var(--gh-space-4);
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
  flex-shrink: 0;
}

.mg-tabs__tab {
  position: relative;
  height: 40px;
  padding: 0 var(--gh-space-4);
  background: transparent;
  border: none;
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-3);
  cursor: pointer;
  transition: color var(--gh-duration-fast) var(--gh-ease);
}

.mg-tabs__tab:hover {
  color: var(--gh-text-2);
}

.mg-tabs__tab.is-active {
  color: var(--gh-text-1);
}

.mg-tabs__tab.is-active::after {
  content: '';
  position: absolute;
  bottom: -1px;
  left: var(--gh-space-3);
  right: var(--gh-space-3);
  height: 2px;
  background: var(--gh-brand);
  border-radius: 1px;
}

/* ── Panes 容器 ──────────────────────────────── */
.mg-tabs__panes {
  flex: 1;
  position: relative;
  min-height: 0;
}

.mg-tab-pane {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
}

.mg-graph-view {
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 360px;
  background: var(--gh-graph-bg);
}

/* ── Network 浮动控制条 ─────────────────────── */
.mg-tab-controls {
  position: absolute;
  top: var(--gh-space-3);
  right: var(--gh-space-4);
  z-index: var(--gh-z-sticky);
  display: flex;
  align-items: center;
  gap: var(--gh-space-3);
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-sm);
}

.mg-threshold {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
}

.mg-threshold__slider {
  appearance: none;
  width: 180px;
  height: 4px;
  background: var(--gh-bg-3);
  border-radius: var(--gh-radius-full);
  outline: none;
}

.mg-threshold__slider::-webkit-slider-thumb {
  appearance: none;
  width: 14px;
  height: 14px;
  background: var(--gh-brand);
  border: 2px solid var(--gh-bg-0);
  border-radius: 50%;
  cursor: pointer;
  box-shadow: var(--gh-shadow-sm);
}

.mg-threshold__slider:focus-visible::-webkit-slider-thumb {
  outline: 2px solid var(--gh-brand-muted);
  outline-offset: 2px;
}

.mg-threshold__label {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  white-space: nowrap;
}

.mg-threshold__label strong {
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-semibold);
}

.mg-quick-nav-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  height: 28px;
  padding: 0 var(--gh-space-3);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast) var(--gh-ease),
    color var(--gh-duration-fast) var(--gh-ease);
}

.mg-quick-nav-btn:hover {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

/* ── 目录树 flat ──────────────────────────────── */
.mg-tab-pane--flat {
  overflow: auto;
  padding: var(--gh-space-3);
}

.mg-flat__loading,
.mg-flat__empty {
  padding: var(--gh-space-12);
  text-align: center;
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
}

.mg-flat__tree {
  /* 用 token 接管 el-tree 主题，自动响应 light/dark 切换 */
  --el-fill-color-blank: transparent;
  --el-fill-color-light: var(--gh-bg-2);
  --el-tree-node-hover-bg-color: var(--gh-bg-2);
  --el-tree-text-color: var(--gh-text-1);
  --el-tree-expand-icon-color: var(--gh-text-3);
  background: transparent;
}

/* 兜底覆写 el-tree 节点 hover / current 在暗黑模式下的浅色背景 */
.mg-flat__tree :deep(.el-tree),
.mg-flat__tree :deep(.el-tree-node) {
  background: transparent;
  color: var(--gh-text-1);
}

.mg-flat__tree :deep(.el-tree-node__content) {
  height: auto;
  min-height: 28px;
  background: transparent;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}

.mg-flat__tree :deep(.el-tree-node__content:hover) {
  background: var(--gh-bg-2) !important;
}

.mg-flat__tree :deep(.el-tree-node.is-current > .el-tree-node__content),
.mg-flat__tree :deep(.el-tree-node:focus > .el-tree-node__content),
.mg-flat__tree :deep(.el-tree-node__content:focus) {
  background: var(--gh-brand-subtle) !important;
  color: var(--gh-brand);
}

.mg-flat__tree :deep(.el-tree-node__expand-icon) {
  color: var(--gh-text-3);
}

.mg-flat__tree :deep(.el-tree__empty-block) {
  background: transparent;
  color: var(--gh-text-3);
}

.mg-flat__node {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-1) 0;
  width: 100%;
}

.mg-flat__name {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  flex-shrink: 0;
}

.mg-flat__name.is-dir {
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-medium);
}

.mg-flat__name.is-file {
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono);
}

.mg-flat__path {
  flex: 1;
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mg-flat__meta {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  flex-shrink: 0;
}

.mg-flat__chip {
  display: inline-block;
  padding: 1px var(--gh-space-2);
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  border-radius: var(--gh-radius-sm);
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
}

.mg-flat__chip--ok {
  background: var(--gh-success-subtle);
  color: var(--gh-success);
}

.mg-flat__chip--muted {
  background: var(--gh-bg-3);
  color: var(--gh-text-3);
}

.mg-flat__chip--accent {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
}

.mg-flat__detail-btn {
  height: 22px;
  padding: 0 var(--gh-space-2);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  cursor: pointer;
  transition: border-color var(--gh-duration-fast) var(--gh-ease);
}

.mg-flat__detail-btn:hover:not(:disabled) {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}

.mg-flat__detail-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .mg-tabs__tab,
  .mg-quick-nav-btn,
  .mg-flat__detail-btn {
    transition: none;
  }
}
</style>
