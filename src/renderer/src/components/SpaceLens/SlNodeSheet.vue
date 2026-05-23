<script setup>
/**
 * SlNodeSheet — 节点详情右侧 sheet
 *
 * spec-002 v2 C5 ship。
 *
 * 状态来源：useSpaceLens().activeNodeSheet（设置 = 显示）。
 * 内容：路径 / 大小 / 类型 / 子项数 / 跳代码视窗 / 跳 IDE。
 *
 * AI 摘要在 C7 接 IPC（这里先留 placeholder，按需放）。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

defineOptions({ name: 'SlNodeSheet' })

const router = useRouter()
const store = useSpaceLens()

const open = computed(() => !!store.activeNodeSheet)
const node = computed(() => store.activeNodeSheet)

const sizeText = computed(() => {
  const kb = node.value?.size || 0
  if (kb < 1024) return `${kb} KB`
  return `${(kb / 1024).toFixed(2)} MB`
})

function close() {
  store.closeNodeSheet()
}

function jumpToFinder() {
  if (!node.value?.path) return
  router
    .push({
      name: 'finder',
      params: { localPath: encodeURIComponent(node.value.path) }
    })
    .catch(() => {})
  close()
}

function jumpToIDE() {
  if (!node.value?.path) return
  router
    .push({
      name: 'ide',
      params: { localPath: encodeURIComponent(node.value.path) }
    })
    .catch(() => {})
  close()
}

function copyPath() {
  if (!node.value?.path) return
  if (navigator?.clipboard?.writeText) {
    navigator.clipboard.writeText(node.value.path).catch(() => {})
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="sl-ns-slide">
      <div v-if="open" class="sl-ns">
        <div class="sl-ns__backdrop" @click="close"></div>
        <aside class="sl-ns__panel" role="dialog" aria-label="节点详情">
          <header class="sl-ns__header">
            <div class="sl-ns__header-icon">
              <i
                :class="[
                  'mdi',
                  node?.isDirectory ? 'mdi-folder-open-outline' : 'mdi-file-document-outline'
                ]"
                aria-hidden="true"
              ></i>
            </div>
            <div class="sl-ns__header-text">
              <h2 class="sl-ns__title">{{ node?.name || '(未命名)' }}</h2>
              <p class="sl-ns__subtitle">
                {{ node?.isDirectory ? '目录' : '文件' }} · depth {{ node?.depth || 0 }}
              </p>
            </div>
            <button type="button" class="sl-ns__close" aria-label="关闭" @click="close">
              <i class="mdi mdi-close" aria-hidden="true"></i>
            </button>
          </header>

          <div class="sl-ns__body">
            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">位置</h3>
              <div class="sl-ns__path-row">
                <code class="sl-ns__path">{{ node?.path || '(根路径)' }}</code>
                <button type="button" class="sl-ns__icon-btn" title="复制路径" @click="copyPath">
                  <i class="mdi mdi-content-copy" aria-hidden="true"></i>
                </button>
              </div>
            </section>

            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">概览</h3>
              <div class="sl-ns__stats">
                <div class="sl-ns__stat">
                  <span class="sl-ns__stat-label">大小</span>
                  <span class="sl-ns__stat-value">{{ sizeText }}</span>
                </div>
                <div v-if="node?.isDirectory" class="sl-ns__stat">
                  <span class="sl-ns__stat-label">文件总数</span>
                  <span class="sl-ns__stat-value">{{ node?.count || 0 }}</span>
                </div>
                <div v-if="node?.isDirectory" class="sl-ns__stat">
                  <span class="sl-ns__stat-label">直接子项</span>
                  <span class="sl-ns__stat-value">{{ node?.children || 0 }}</span>
                </div>
              </div>
            </section>

            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">操作</h3>
              <div class="sl-ns__actions">
                <button type="button" class="sl-ns__action" @click="jumpToFinder">
                  <i class="mdi mdi-folder-multiple-outline" aria-hidden="true"></i>
                  <span>在代码视窗中查看</span>
                </button>
                <button type="button" class="sl-ns__action" @click="jumpToIDE">
                  <i class="mdi mdi-code-braces" aria-hidden="true"></i>
                  <span>在 IDE 中打开</span>
                </button>
              </div>
            </section>

            <section class="sl-ns__section">
              <h3 class="sl-ns__section-title">AI 摘要</h3>
              <p class="sl-ns__hint">🚧 AI 摘要将于 C7 接入。</p>
            </section>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sl-ns {
  position: fixed;
  inset: 0;
  z-index: 8500;
  display: flex;
  justify-content: flex-end;
  pointer-events: none;
}

.sl-ns__backdrop {
  position: absolute;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.2);
  cursor: pointer;
  pointer-events: auto;
}

.sl-ns__panel {
  position: relative;
  width: 480px;
  max-width: 92vw;
  height: 100vh;
  background-color: var(--gh-bg-0);
  border-left: 1px solid var(--gh-border);
  box-shadow: -12px 0 32px rgba(0, 0, 0, 0.1);
  display: flex;
  flex-direction: column;
  pointer-events: auto;
}

.sl-ns__header {
  display: flex;
  align-items: flex-start;
  gap: var(--gh-space-3, 12px);
  padding: var(--gh-space-5, 20px) var(--gh-space-5, 20px) var(--gh-space-4, 16px);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.sl-ns__header-icon {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--gh-brand-subtle);
  color: var(--gh-brand);
  border-radius: var(--gh-radius-md, 8px);
  flex-shrink: 0;
}

.sl-ns__header-icon .mdi {
  font-size: 22px;
}

.sl-ns__header-text {
  flex: 1;
  min-width: 0;
}

.sl-ns__title {
  margin: 0;
  font-size: var(--gh-text-lg, 18px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-ns__subtitle {
  margin: 4px 0 0;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono, monospace);
}

.sl-ns__close {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: 50%;
  color: var(--gh-text-3);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-ns__close:hover {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.sl-ns__close .mdi {
  font-size: 16px;
}

.sl-ns__body {
  flex: 1;
  overflow-y: auto;
  padding: var(--gh-space-4, 16px) var(--gh-space-5, 20px) var(--gh-space-6, 24px);
}

.sl-ns__section + .sl-ns__section {
  margin-top: var(--gh-space-5, 20px);
}

.sl-ns__section-title {
  margin: 0 0 var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.sl-ns__path-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background-color: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-ns__path {
  flex: 1;
  min-width: 0;
  font-family: var(--gh-font-mono, monospace);
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-1);
  word-break: break-all;
  background: none;
}

.sl-ns__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  background: none;
  border: none;
  color: var(--gh-text-3);
  cursor: pointer;
  border-radius: var(--gh-radius-sm, 4px);
}

.sl-ns__icon-btn:hover {
  color: var(--gh-brand);
  background-color: var(--gh-brand-subtle);
}

.sl-ns__stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
}

.sl-ns__stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  background-color: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 8px);
}

.sl-ns__stat-label {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}

.sl-ns__stat-value {
  font-size: var(--gh-text-base, 14px);
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  font-variant-numeric: tabular-nums;
}

.sl-ns__actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sl-ns__action {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
  color: var(--gh-text-1);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  text-align: left;
  transition:
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-ns__action:hover {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

.sl-ns__action .mdi {
  color: var(--gh-brand);
  font-size: 18px;
}

.sl-ns__hint {
  margin: 0;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
  padding: 12px;
  background-color: var(--gh-bg-1);
  border: 1px dashed var(--gh-border);
  border-radius: var(--gh-radius-md, 8px);
}

/* 转场 */
.sl-ns-slide-enter-active,
.sl-ns-slide-leave-active {
  transition: opacity 220ms var(--gh-ease, ease);
}
.sl-ns-slide-enter-active .sl-ns__panel,
.sl-ns-slide-leave-active .sl-ns__panel {
  transition: transform 240ms var(--gh-ease-snappy, cubic-bezier(0.22, 1, 0.36, 1));
}
.sl-ns-slide-enter-from,
.sl-ns-slide-leave-to {
  opacity: 0;
}
.sl-ns-slide-enter-from .sl-ns__panel,
.sl-ns-slide-leave-to .sl-ns__panel {
  transform: translateX(100%);
}
</style>
