<script setup>
/**
 * McToolbar — 上下文索引顶部工具条（替换 v1 v-row 顶部导航）
 *
 * spec-008 C3 ship（alpha gate）：跳仓库 + 快速搜索 + 刷新。自写 token，无 Vuetify。
 *
 * 状态唯一来源 useMemoryCard()。
 */
import { useRouter } from 'vue-router'
import { useMemoryCard } from '../../composables/useMemoryCard.js'

defineOptions({ name: 'McToolbar' })

const store = useMemoryCard()
const router = useRouter()

function jumpToRepo() {
  router.push({ name: 'repo' }).catch(() => {})
}

function refresh() {
  store.fetchRepositories(true)
}

function clearSearch() {
  store.searchQuery.value = ''
}
</script>

<template>
  <div class="mc-toolbar">
    <button type="button" class="mc-toolbar__btn mc-toolbar__btn--primary" @click="jumpToRepo">
      <i class="mdi mdi-source-repository" aria-hidden="true"></i>
      {{ $t('subviews.mc.toolbar.jumpToRepo') }}
    </button>

    <div class="mc-toolbar__search">
      <i class="mdi mdi-magnify mc-toolbar__search-icon" aria-hidden="true"></i>
      <input
        v-model="store.searchQuery.value"
        type="text"
        class="mc-toolbar__search-input"
        :placeholder="$t('subviews.mc.toolbar.searchPlaceholder')"
      />
      <button
        v-if="store.searchQuery.value"
        type="button"
        class="mc-toolbar__search-clear"
        :title="$t('subviews.mc.toolbar.clearTitle')"
        @click="clearSearch"
      >
        <i class="mdi mdi-close" aria-hidden="true"></i>
      </button>
    </div>

    <span v-if="store.searchQuery.value" class="mc-toolbar__count">
      {{ $t('subviews.mc.toolbar.foundCount', { count: store.filteredRepos.value.length }) }}
    </span>

    <button type="button" class="mc-toolbar__btn" @click="store.openImportSheet()">
      <i class="mdi mdi-download-circle-outline" aria-hidden="true"></i>
      {{ $t('subviews.mc.toolbar.import') }}
    </button>
    <button type="button" class="mc-toolbar__btn" @click="store.openUploadSheet()">
      <i class="mdi mdi-upload-circle-outline" aria-hidden="true"></i>
      {{ $t('subviews.mc.toolbar.upload') }}
    </button>

    <button
      type="button"
      class="mc-toolbar__btn"
      :disabled="store.refreshing.value"
      @click="refresh"
    >
      <i
        class="mdi mdi-refresh"
        :class="{ 'mc-toolbar__spin': store.refreshing.value }"
        aria-hidden="true"
      ></i>
      {{ $t('subviews.mc.toolbar.refresh') }}
    </button>
  </div>
</template>

<style scoped>
.mc-toolbar {
  display: flex;
  align-items: center;
  gap: var(--gh-space-3, 12px);
  padding: var(--gh-space-3, 12px) var(--gh-space-4, 16px);
  border-bottom: 1px solid var(--gh-border-subtle);
}
.mc-toolbar__btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 var(--gh-space-3, 12px);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 6px);
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-2);
  cursor: pointer;
  white-space: nowrap;
  transition: border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}
.mc-toolbar__btn:hover:not(:disabled) {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}
.mc-toolbar__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.mc-toolbar__btn--primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
}
.mc-toolbar__btn--primary:hover {
  background: var(--gh-brand-hover, var(--gh-brand));
  color: var(--gh-on-brand, #fff);
}
.mc-toolbar__btn .mdi {
  font-size: 16px;
}
.mc-toolbar__search {
  position: relative;
  flex: 1;
  max-width: 480px;
  display: flex;
  align-items: center;
}
.mc-toolbar__search-icon {
  position: absolute;
  left: 10px;
  color: var(--gh-text-4);
  font-size: 16px;
  pointer-events: none;
}
.mc-toolbar__search-input {
  width: 100%;
  height: 34px;
  padding: 0 32px 0 32px;
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 6px);
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  outline: none;
  transition: border-color var(--gh-duration-fast, 120ms) var(--gh-ease, ease);
}
.mc-toolbar__search-input:focus {
  border-color: var(--gh-border-strong);
}
.mc-toolbar__search-clear {
  position: absolute;
  right: 8px;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  color: var(--gh-text-3);
  cursor: pointer;
  border-radius: var(--gh-radius-sm, 4px);
}
.mc-toolbar__search-clear:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-3);
}
.mc-toolbar__count {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-brand);
  white-space: nowrap;
}
.mc-toolbar__spin {
  animation: mc-spin 0.9s linear infinite;
}
@keyframes mc-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mc-toolbar__spin {
    animation: none;
  }
}
</style>
