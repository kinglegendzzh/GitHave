<script setup>
/**
 * SlAlphaBanner — v2 顶部 alpha/beta/rc 提示横条
 *
 * spec-002 v2 C3 ship。
 *
 * 左侧：✨ + 阶段消息；
 * 右侧：[Send feedback] + [Switch back to v1] escape hatch（始终可见）
 *
 * C8 cutover 后此组件撤除。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useSpaceLens } from '../../composables/useSpaceLens.js'

defineOptions({ name: 'SlAlphaBanner' })

const props = defineProps({
  stage: {
    type: String,
    default: 'alpha',
    validator: (v) => ['alpha', 'beta', 'rc', 'ga'].includes(v)
  },
  message: { type: String, default: '' }
})

const router = useRouter()
const store = useSpaceLens()

const stageMeta = {
  alpha: { label: 'Alpha', tone: 'warning', default: 'Sunburst + 导航就绪' },
  beta: { label: 'Beta', tone: 'info', default: '功能渐齐' },
  rc: { label: 'RC', tone: 'success', default: 'Feature parity 达成' },
  ga: { label: 'GA', tone: 'success', default: '正式版本' }
}

const meta = computed(() => stageMeta[props.stage] || stageMeta.alpha)
const message = computed(() => props.message || meta.value.default)

function switchBack() {
  // 切回 v1 时保留路径 query，让 v1 自然继续
  const lp = store.repoPath || ''
  router.push(lp ? `/space/${encodeURIComponent(lp)}` : '/space').catch(() => {})
}

function sendFeedback() {
  // 简化版：复制反馈跳转链接到剪贴板提示用户。完整实现可在 polish cut 加
  // localStorage 缓存或主进程 BrowserWindow 弹反馈表单。
  const subject = encodeURIComponent('SpaceLens V2 feedback')
  const body = encodeURIComponent(
    `Stage: ${meta.value.label}\nRepo: ${store.repoPath || '(none)'}\n\n--- describe your feedback ---\n`
  )
  try {
    window.location.href = `mailto:noreply@githave.com?subject=${subject}&body=${body}`
  } catch {
    /* ignore */
  }
}
</script>

<template>
  <div class="sl-banner" :data-tone="meta.tone">
    <div class="sl-banner__main">
      <i class="mdi mdi-creation" aria-hidden="true"></i>
      <span class="sl-banner__label">SpaceLens v2 {{ meta.label }}</span>
      <span class="sl-banner__sep">·</span>
      <span class="sl-banner__message">{{ message }}</span>
    </div>
    <div class="sl-banner__actions">
      <button type="button" class="sl-banner__action" @click="sendFeedback">
        <i class="mdi mdi-comment-text-outline" aria-hidden="true"></i>
        反馈
      </button>
      <button type="button" class="sl-banner__action sl-banner__action--exit" @click="switchBack">
        <i class="mdi mdi-arrow-u-left-top" aria-hidden="true"></i>
        切回 v1
      </button>
    </div>
  </div>
</template>

<style scoped>
.sl-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--gh-space-2, 8px) var(--gh-space-4, 16px);
  font-size: var(--gh-text-sm, 13px);
  border-bottom: 1px solid;
}

.sl-banner[data-tone='warning'] {
  background-color: var(--gh-warning-subtle);
  border-color: var(--gh-warning);
  color: var(--gh-text-1);
}

.sl-banner[data-tone='info'] {
  background-color: var(--gh-info-subtle);
  border-color: var(--gh-info);
  color: var(--gh-text-1);
}

.sl-banner[data-tone='success'] {
  background-color: var(--gh-success-subtle);
  border-color: var(--gh-success);
  color: var(--gh-text-1);
}

.sl-banner__main {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.sl-banner__main .mdi {
  font-size: 16px;
  color: var(--gh-brand);
}

.sl-banner__label {
  font-weight: var(--gh-weight-semibold, 600);
}

.sl-banner__sep {
  color: var(--gh-text-3);
}

.sl-banner__message {
  color: var(--gh-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sl-banner__actions {
  display: inline-flex;
  gap: 8px;
  flex-shrink: 0;
}

.sl-banner__action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  font-family: inherit;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
  background-color: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm, 4px);
  cursor: pointer;
  transition:
    border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    color var(--gh-duration-fast, 120ms) var(--gh-ease, ease),
    background-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}

.sl-banner__action:hover {
  color: var(--gh-text-1);
  border-color: var(--gh-border-strong);
  background-color: rgba(255, 255, 255, 0.4);
}

.sl-banner__action--exit {
  color: var(--gh-brand);
  border-color: var(--gh-brand);
}

.sl-banner__action--exit:hover {
  background-color: var(--gh-brand-subtle);
  color: var(--gh-brand-hover);
  border-color: var(--gh-brand-hover);
}

.sl-banner__action .mdi {
  font-size: 14px;
}
</style>
