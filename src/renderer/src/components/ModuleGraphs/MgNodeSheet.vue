<script setup>
/**
 * 脉络感知节点详情右侧 sheet
 * spec-001 T11 实现。
 *
 * 视觉锚：QuickStartTimeline 的 sheet + FileBrowser dashboard
 * 转场：280ms ease-out-quint translate（plan 设计）
 * 关闭：ESC / 点击 backdrop / 点击 close 按钮
 */
import { computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useTheme } from 'vuetify'
import { useI18n } from 'vue-i18n'

defineOptions({ name: 'MgNodeSheet' })

// Teleport to body 脱离 <v-app> 的 .v-theme--dark 作用域；
// 手动把当前主题 class 挂回 sheet 根元素，让 --gh-* token 正确解析
const vTheme = useTheme()
const themeClass = computed(() =>
  vTheme.global.current.value.dark ? 'v-theme--dark' : 'v-theme--light'
)

const props = defineProps({
  node: { type: Object, default: null },
  childrenList: { type: Array, default: () => [] },
  modules: { type: Array, default: () => [] },
  functions: { type: Array, default: () => [] },
  markdown: { type: String, default: '' }, // 已渲染的 HTML
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'jump-to-finder'])

const open = computed(() => !!props.node)
const isDir = computed(() => props.node?.type === 'directory')
const { t } = useI18n()
const nodeName = computed(() => props.node?.name || t('subviews.mg.nodeSheet.rootFallback'))
const nodePath = computed(() => props.node?.path || '')

// ── ESC 键关闭 ─────────────────────────────────────
function onKeydown(e) {
  if (e.key === 'Escape' && open.value) {
    emit('close')
  }
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

// ── 滚动锁 ────────────────────────────────────────
watch(open, (v) => {
  if (typeof document === 'undefined') return
  document.body.style.overflow = v ? 'hidden' : ''
})

function onJumpFinder() {
  if (props.node) emit('jump-to-finder', props.node)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="mg-sheet-fade">
      <div
        v-if="open"
        :class="['mg-sheet__backdrop', themeClass]"
        :aria-hidden="!open"
        @click="emit('close')"
      />
    </Transition>
    <Transition name="mg-sheet-slide">
      <aside
        v-if="open"
        :class="['mg-sheet', themeClass]"
        role="dialog"
        aria-modal="true"
        :aria-label="$t('subviews.mg.nodeSheet.ariaTitle', { name: nodeName })"
        @click.stop
      >
        <!-- 顶部固定 -->
        <header class="mg-sheet__head">
          <div class="mg-sheet__head-meta">
            <span class="mg-sheet__type-chip" :class="{ 'is-file': !isDir }">
              {{ isDir ? $t('subviews.mg.nodeSheet.typeDir') : $t('subviews.mg.nodeSheet.typeFile') }}
            </span>
            <h3 class="mg-sheet__title" :title="nodeName">{{ nodeName }}</h3>
          </div>
          <button type="button" class="mg-sheet__close" :aria-label="$t('subviews.mg.nodeSheet.close')" @click="emit('close')">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </header>
        <p v-if="nodePath" class="mg-sheet__path" :title="nodePath">{{ nodePath }}</p>

        <!-- 内容滚动区 -->
        <div class="mg-sheet__body">
          <!-- AI 摘要 -->
          <section v-if="markdown" class="mg-sheet__section">
            <h4 class="mg-sheet__section-title">{{ $t('subviews.mg.nodeSheet.aiSummary') }}</h4>
            <div class="mg-sheet__markdown markdown-content" v-html="markdown" />
          </section>
          <section v-else class="mg-sheet__section mg-sheet__section--empty">
            <h4 class="mg-sheet__section-title">{{ $t('subviews.mg.nodeSheet.aiSummary') }}</h4>
            <p class="mg-sheet__empty-text">{{ $t('subviews.mg.nodeSheet.noSummary') }}</p>
          </section>

          <!-- 元数据 -->
          <section class="mg-sheet__section">
            <h4 class="mg-sheet__section-title">{{ $t('subviews.mg.nodeSheet.metadata') }}</h4>
            <dl class="mg-sheet__meta-list">
              <div v-if="node?.functionCount !== undefined" class="mg-sheet__meta-row">
                <dt>{{ $t('subviews.mg.nodeSheet.metaIndexFn') }}</dt>
                <dd>{{ node.functionCount || 0 }}</dd>
              </div>
              <div v-if="node?.fileCount !== undefined" class="mg-sheet__meta-row">
                <dt>{{ $t('subviews.mg.nodeSheet.metaIndexFile') }}</dt>
                <dd>{{ node.fileCount }}</dd>
              </div>
              <div v-if="node?.size" class="mg-sheet__meta-row">
                <dt>{{ $t('subviews.mg.nodeSheet.metaSize') }}</dt>
                <dd>{{ node.size }}</dd>
              </div>
              <div v-if="node?.childrenCount" class="mg-sheet__meta-row">
                <dt>{{ $t('subviews.mg.nodeSheet.metaChildren') }}</dt>
                <dd>{{ node.childrenCount }}</dd>
              </div>
            </dl>
          </section>

          <!-- 子项（目录） -->
          <section v-if="isDir && childrenList.length" class="mg-sheet__section">
            <h4 class="mg-sheet__section-title">
              {{ $t('subviews.mg.nodeSheet.children') }} <span class="mg-sheet__count">{{ childrenList.length }}</span>
            </h4>
            <ul class="mg-sheet__items">
              <li
                v-for="child in childrenList"
                :key="child.id || child.path"
                class="mg-sheet__item"
                :class="{ 'is-file': child.type !== 'directory' }"
              >
                <span class="mg-sheet__item-icon" aria-hidden="true">
                  <svg
                    v-if="child.type === 'directory'"
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path
                      d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
                    />
                  </svg>
                  <svg
                    v-else
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <path d="M14 2v6h6" />
                  </svg>
                </span>
                <span class="mg-sheet__item-name">{{ child.name }}</span>
                <span v-if="child.size" class="mg-sheet__item-meta">{{ child.size }}</span>
              </li>
            </ul>
          </section>

          <!-- 模块信息（如果有） -->
          <section v-if="modules.length" class="mg-sheet__section">
            <h4 class="mg-sheet__section-title">
              {{ $t('subviews.mg.nodeSheet.modules') }} <span class="mg-sheet__count">{{ modules.length }}</span>
            </h4>
            <ul class="mg-sheet__items">
              <li v-for="m in modules" :key="m.name + m.path" class="mg-sheet__module">
                <div class="mg-sheet__module-head">
                  <span class="mg-sheet__module-name">{{ m.name }}</span>
                  <span class="mg-sheet__chip">{{ m.type }}</span>
                </div>
                <p class="mg-sheet__module-path">{{ m.path }}</p>
                <p v-if="m.description" class="mg-sheet__module-desc">{{ m.description }}</p>
              </li>
            </ul>
          </section>

          <!-- 函数信息（文件） -->
          <section v-if="functions.length" class="mg-sheet__section">
            <h4 class="mg-sheet__section-title">
              {{ $t('subviews.mg.nodeSheet.functions') }} <span class="mg-sheet__count">{{ functions.length }}</span>
            </h4>
            <ul class="mg-sheet__items">
              <li v-for="fn in functions" :key="fn.name + fn.start_line" class="mg-sheet__fn">
                <div class="mg-sheet__fn-head">
                  <span class="mg-sheet__fn-name">{{ fn.name }}</span>
                  <span class="mg-sheet__fn-lines">L{{ fn.start_line }}–{{ fn.end_line }}</span>
                </div>
                <p v-if="fn.package" class="mg-sheet__fn-pkg">{{ fn.package }}</p>
                <p v-if="fn.description" class="mg-sheet__fn-desc">{{ fn.description }}</p>
              </li>
            </ul>
          </section>

          <!-- Loading -->
          <div v-if="loading" class="mg-sheet__loading">{{ $t('subviews.mg.nodeSheet.loading') }}</div>
        </div>

        <!-- 底部 sticky 操作 -->
        <footer class="mg-sheet__foot">
          <button
            type="button"
            class="mg-sheet__action"
            :disabled="!nodePath"
            @click="onJumpFinder"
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
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
              <path d="M10 13l-2 2 2 2M14 13l2 2-2 2" />
            </svg>
            {{ $t('subviews.mg.nodeSheet.openInFinder') }}
          </button>
        </footer>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* ── 转场 ────────────────────────────────── */
.mg-sheet-fade-enter-active,
.mg-sheet-fade-leave-active {
  transition: opacity var(--gh-duration-normal) var(--gh-ease);
}
.mg-sheet-fade-enter-from,
.mg-sheet-fade-leave-to {
  opacity: 0;
}

.mg-sheet-slide-enter-active,
.mg-sheet-slide-leave-active {
  transition: transform 280ms var(--gh-ease-snappy);
}
.mg-sheet-slide-enter-from,
.mg-sheet-slide-leave-to {
  transform: translateX(100%);
}

/* ── Backdrop ──────────────────────────── */
.mg-sheet__backdrop {
  position: fixed;
  inset: 0;
  background: var(--gh-overlay);
  z-index: var(--gh-z-modal-backdrop);
}

/* ── Sheet 容器 ────────────────────────── */
.mg-sheet {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 480px;
  max-width: 100vw;
  background: var(--gh-bg-0);
  border-left: 1px solid var(--gh-border);
  display: flex;
  flex-direction: column;
  z-index: var(--gh-z-modal);
  box-shadow: var(--gh-shadow-xl);
  font-family: var(--gh-font-sans);
}

/* ── Head ──────────────────────────────── */
.mg-sheet__head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-4) var(--gh-space-4) var(--gh-space-2);
  flex-shrink: 0;
}

.mg-sheet__head-meta {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  flex: 1;
  min-width: 0;
}

.mg-sheet__type-chip {
  flex-shrink: 0;
  padding: 2px var(--gh-space-2);
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
  border-radius: var(--gh-radius-sm);
}
.mg-sheet__type-chip.is-file {
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
}

.mg-sheet__title {
  flex: 1;
  margin: 0;
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mg-sheet__close {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--gh-radius-sm);
  color: var(--gh-text-3);
  cursor: pointer;
  transition:
    color var(--gh-duration-fast) var(--gh-ease),
    background var(--gh-duration-fast) var(--gh-ease);
}
.mg-sheet__close:hover {
  background: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.mg-sheet__path {
  padding: 0 var(--gh-space-4) var(--gh-space-3);
  margin: 0;
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  word-break: break-all;
  flex-shrink: 0;
  border-bottom: 1px solid var(--gh-border-subtle);
}

/* ── Body ──────────────────────────────── */
.mg-sheet__body {
  flex: 1;
  overflow-y: auto;
  padding: var(--gh-space-4);
}

.mg-sheet__section {
  margin-bottom: var(--gh-space-6);
}

.mg-sheet__section-title {
  margin: 0 0 var(--gh-space-2);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.mg-sheet__count {
  margin-left: var(--gh-space-1);
  font-weight: var(--gh-weight-normal);
  color: var(--gh-text-4);
  font-family: var(--gh-font-mono);
  text-transform: none;
  letter-spacing: 0;
}

.mg-sheet__empty-text {
  margin: 0;
  font-size: var(--gh-text-sm);
  color: var(--gh-text-3);
}

.mg-sheet__markdown {
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  line-height: var(--gh-leading-normal);
}

/* 元数据列表 */
.mg-sheet__meta-list {
  margin: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--gh-space-3) var(--gh-space-4);
}

.mg-sheet__meta-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mg-sheet__meta-row dt {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-4);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.mg-sheet__meta-row dd {
  margin: 0;
  font-size: var(--gh-text-sm);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-1);
}

/* 项目列表 */
.mg-sheet__items {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mg-sheet__item {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  padding: var(--gh-space-1) var(--gh-space-2);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-2);
  border-radius: var(--gh-radius-sm);
}
.mg-sheet__item:hover {
  background: var(--gh-bg-2);
}
.mg-sheet__item-icon {
  color: var(--gh-brand);
  display: inline-flex;
  flex-shrink: 0;
}
.mg-sheet__item.is-file .mg-sheet__item-icon {
  color: var(--gh-text-3);
}
.mg-sheet__item-name {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--gh-font-mono);
}
.mg-sheet__item-meta {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
  flex-shrink: 0;
}

/* 模块卡 */
.mg-sheet__module,
.mg-sheet__fn {
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
  list-style: none;
}

.mg-sheet__module-head,
.mg-sheet__fn-head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  margin-bottom: 2px;
}
.mg-sheet__module-name,
.mg-sheet__fn-name {
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-1);
}
.mg-sheet__fn-lines {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
}
.mg-sheet__chip {
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  padding: 1px var(--gh-space-2);
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
  border-radius: var(--gh-radius-sm);
}
.mg-sheet__module-path,
.mg-sheet__fn-pkg {
  margin: 0;
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  word-break: break-all;
}
.mg-sheet__module-desc,
.mg-sheet__fn-desc {
  margin: var(--gh-space-1) 0 0;
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  line-height: var(--gh-leading-snug);
}

.mg-sheet__loading {
  text-align: center;
  padding: var(--gh-space-8);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
}

/* ── Foot ──────────────────────────────── */
.mg-sheet__foot {
  display: flex;
  gap: var(--gh-space-2);
  padding: var(--gh-space-3) var(--gh-space-4);
  border-top: 1px solid var(--gh-border-subtle);
  background: var(--gh-bg-1);
  flex-shrink: 0;
}

.mg-sheet__action {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--gh-space-1);
  height: 32px;
  padding: 0 var(--gh-space-3);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  cursor: pointer;
  transition: border-color var(--gh-duration-fast) var(--gh-ease);
}
.mg-sheet__action:hover:not(:disabled) {
  border-color: var(--gh-border-strong);
}
.mg-sheet__action:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .mg-sheet-fade-enter-active,
  .mg-sheet-fade-leave-active,
  .mg-sheet-slide-enter-active,
  .mg-sheet-slide-leave-active {
    transition: none;
  }
}
</style>
