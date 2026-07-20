<script setup>
/**
 * McSheetImport — 从 GitHave 导入索引 section（替换 v1 importDialogVisible）
 *
 * spec-008 C6 ship。列出仓库 + 公共索引徽章（有索引的排前），选中 → 浏览器导入页。
 * 0 Vuetify / 0 Material 色。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMemoryCard } from '../../../composables/useMemoryCard.js'

defineOptions({ name: 'McSheetImport' })

const { t } = useI18n()
const store = useMemoryCard()

const sortedRepos = computed(() =>
  [...store.githubRepos.value].sort((a, b) => {
    const sa = store.publicIndexStatus.value[a.id]
    const sb = store.publicIndexStatus.value[b.id]
    if (sa === true && sb !== true) return -1
    if (sb === true && sa !== true) return 1
    return 0
  })
)

function statusOf(repo) {
  const s = store.publicIndexStatus.value[repo.id]
  if (s === null || s === undefined) return { label: t('subviews.mcSheet.import.checking'), tone: 'muted' }
  return s
    ? { label: t('subviews.mcSheet.import.hasPublic'), tone: 'success' }
    : { label: t('subviews.mcSheet.import.noPublic'), tone: 'muted' }
}
</script>

<template>
  <div class="mc-import">
    <p class="mc-import__hint">{{ $t('subviews.mcSheet.import.hint') }}</p>

    <div v-if="!sortedRepos.length" class="mc-import__empty">{{ $t('subviews.mcSheet.import.empty') }}</div>

    <ul v-else class="mc-import__list">
      <li
        v-for="repo in sortedRepos"
        :key="repo.id"
        class="mc-import__item"
        :class="{ 'is-selected': store.selectedImportRepo.value?.id === repo.id }"
        @click="store.selectedImportRepo.value = repo"
      >
        <span class="mc-import__radio" :data-on="store.selectedImportRepo.value?.id === repo.id" />
        <div class="mc-import__meta">
          <div class="mc-import__name">{{ repo.name }}</div>
          <div class="mc-import__path" :title="repo.local_path">{{ repo.local_path }}</div>
        </div>
        <span class="mc-badge" :data-tone="statusOf(repo).tone">{{ statusOf(repo).label }}</span>
      </li>
    </ul>

    <div class="mc-import__actions">
      <button type="button" class="mc-import__btn" @click="store.closeSheet()">{{ $t('subviews.mcSheet.import.cancel') }}</button>
      <button
        type="button"
        class="mc-import__btn mc-import__btn--primary"
        :disabled="!store.selectedImportRepo.value"
        @click="store.importIndex()"
      >
        {{ $t('subviews.mcSheet.import.goImport') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.mc-import {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-3, 12px);
}
.mc-import__hint {
  margin: 0;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
}
.mc-import__empty {
  padding: var(--gh-space-6, 24px);
  text-align: center;
  color: var(--gh-text-3);
}
.mc-import__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-1, 4px);
  max-height: 60vh;
  overflow-y: auto;
}
.mc-import__item {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  padding: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 6px);
  cursor: pointer;
}
.mc-import__item:hover {
  background: var(--gh-bg-2);
}
.mc-import__item.is-selected {
  border-color: var(--gh-brand);
  background: var(--gh-brand-subtle);
}
.mc-import__radio {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid var(--gh-border-strong);
  flex-shrink: 0;
}
.mc-import__radio[data-on='true'] {
  border-color: var(--gh-brand);
  background:
    radial-gradient(circle, var(--gh-brand) 0 4px, transparent 5px);
}
.mc-import__meta {
  flex: 1;
  min-width: 0;
}
.mc-import__name {
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-1);
}
.mc-import__path {
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mc-badge {
  display: inline-flex;
  padding: 1px var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  border-radius: var(--gh-radius-full, 999px);
  flex-shrink: 0;
}
.mc-badge[data-tone='success'] {
  background: var(--gh-success-subtle);
  color: var(--gh-success);
}
.mc-badge[data-tone='muted'] {
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
}
.mc-import__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--gh-space-2, 8px);
  border-top: 1px solid var(--gh-border-subtle);
  padding-top: var(--gh-space-3, 12px);
}
.mc-import__btn {
  height: 32px;
  padding: 0 var(--gh-space-4, 16px);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 6px);
  background: transparent;
  color: var(--gh-text-1);
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  cursor: pointer;
}
.mc-import__btn:hover:not(:disabled) {
  border-color: var(--gh-border-strong);
}
.mc-import__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.mc-import__btn--primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
}
.mc-import__btn--primary:hover:not(:disabled) {
  background: var(--gh-brand-hover, var(--gh-brand));
}
</style>
