<script setup>
/**
 * McSheetUpload — 上传索引 3 步向导（替换 v1 uploadIndexDialogVisible）
 *
 * spec-008 C6 ship。步骤：1 选仓库 → 2 导出(自动) → 3 确认上传。
 * 0 Vuetify / 0 Material 色（清 v1 上传流程的 Material 暖色按钮）。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMemoryCard } from '../../../composables/useMemoryCard.js'

defineOptions({ name: 'McSheetUpload' })

const { t } = useI18n()
const store = useMemoryCard()
const step = computed(() => store.uploadStep.value)

const STEPS = computed(() => [
  t('subviews.mcSheet.upload.step1'),
  t('subviews.mcSheet.upload.step2'),
  t('subviews.mcSheet.upload.step3')
])
</script>

<template>
  <div class="mc-upload">
    <!-- 步骤指示器 -->
    <ol class="mc-upload__steps">
      <li
        v-for="(label, i) in STEPS"
        :key="i"
        class="mc-upload__step"
        :data-state="step > i + 1 ? 'done' : step === i + 1 ? 'active' : 'todo'"
      >
        <span class="mc-upload__step-num">{{ i + 1 }}</span>
        <span class="mc-upload__step-label">{{ label }}</span>
      </li>
    </ol>

    <!-- 步骤 1：选仓库 -->
    <div v-if="step === 1" class="mc-upload__body">
      <p class="mc-upload__hint">{{ $t('subviews.mcSheet.upload.hintPick') }}</p>
      <ul class="mc-upload__list">
        <li
          v-for="repo in store.repos.value"
          :key="repo.id"
          class="mc-upload__item"
          :class="{ 'is-selected': store.selectedUploadRepo.value?.id === repo.id }"
          @click="store.selectUploadRepo(repo)"
        >
          <span class="mc-upload__radio" :data-on="store.selectedUploadRepo.value?.id === repo.id" />
          <div class="mc-upload__meta">
            <div class="mc-upload__name">{{ repo.name }}</div>
            <div class="mc-upload__path" :title="repo.local_path">{{ repo.local_path }}</div>
          </div>
          <span v-if="repo.hasFullIndex" class="mc-badge" data-tone="success">{{ $t('subviews.mcSheet.upload.badgeFull') }}</span>
          <span v-else class="mc-badge" data-tone="warning">{{ $t('subviews.mcSheet.upload.badgeNotFull') }}</span>
        </li>
      </ul>
    </div>

    <!-- 步骤 2：导出中 -->
    <div v-else-if="step === 2" class="mc-upload__body mc-upload__center">
      <span class="mc-upload__spinner" aria-hidden="true" />
      <p>{{ $t('subviews.mcSheet.upload.exporting') }}</p>
    </div>

    <!-- 步骤 3：确认上传 -->
    <div v-else-if="step === 3" class="mc-upload__body">
      <dl class="mc-upload__info">
        <dt>{{ $t('subviews.mcSheet.upload.labelRepo') }}</dt>
        <dd>{{ store.selectedUploadRepo.value?.name }}</dd>
        <dt>{{ $t('subviews.mcSheet.upload.labelExportFile') }}</dt>
        <dd class="mc-upload__mono">{{ store.exportedIndexPath.value }}</dd>
      </dl>
      <label class="mc-upload__field">
        <span>{{ $t('subviews.mcSheet.upload.labelUpdateDesc') }}</span>
        <textarea
          v-model="store.customUpdateDescription.value"
          rows="3"
          class="mc-upload__textarea"
          :placeholder="$t('subviews.mcSheet.upload.descPlaceholder')"
        />
      </label>
    </div>

    <!-- 操作 -->
    <div class="mc-upload__actions">
      <button type="button" class="mc-upload__btn" @click="store.closeSheet()">{{ $t('subviews.mcSheet.upload.cancel') }}</button>
      <button
        v-if="step === 1"
        type="button"
        class="mc-upload__btn mc-upload__btn--primary"
        :disabled="!store.selectedUploadRepo.value"
        @click="store.proceedUpload()"
      >
        {{ $t('subviews.mcSheet.upload.next') }}
      </button>
      <button
        v-else-if="step === 3"
        type="button"
        class="mc-upload__btn mc-upload__btn--primary"
        :disabled="store.uploadingIndex.value"
        @click="store.proceedUpload()"
      >
        {{ store.uploadingIndex.value ? $t('subviews.mcSheet.upload.uploading') : $t('subviews.mcSheet.upload.confirmUpload') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.mc-upload {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-4, 16px);
}
.mc-upload__steps {
  display: flex;
  gap: var(--gh-space-2, 8px);
  list-style: none;
  margin: 0;
  padding: 0;
}
.mc-upload__step {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-3);
}
.mc-upload__step-num {
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid var(--gh-border);
  font-size: var(--gh-text-xs, 11px);
}
.mc-upload__step[data-state='active'] .mc-upload__step-num {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
}
.mc-upload__step[data-state='active'] .mc-upload__step-label {
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-medium, 500);
}
.mc-upload__step[data-state='done'] .mc-upload__step-num {
  background: var(--gh-success-subtle);
  border-color: var(--gh-success);
  color: var(--gh-success);
}
.mc-upload__hint {
  margin: 0;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-3);
}
.mc-upload__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-1, 4px);
  max-height: 50vh;
  overflow-y: auto;
}
.mc-upload__item {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  padding: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 6px);
  cursor: pointer;
}
.mc-upload__item:hover {
  background: var(--gh-bg-2);
}
.mc-upload__item.is-selected {
  border-color: var(--gh-brand);
  background: var(--gh-brand-subtle);
}
.mc-upload__radio {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid var(--gh-border-strong);
  flex-shrink: 0;
}
.mc-upload__radio[data-on='true'] {
  border-color: var(--gh-brand);
  background: radial-gradient(circle, var(--gh-brand) 0 4px, transparent 5px);
}
.mc-upload__meta {
  flex: 1;
  min-width: 0;
}
.mc-upload__name {
  font-size: var(--gh-text-sm, 13px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-1);
}
.mc-upload__path {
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
.mc-badge[data-tone='warning'] {
  background: var(--gh-warning-subtle);
  color: var(--gh-warning);
}
.mc-upload__center {
  align-items: center;
  text-align: center;
  color: var(--gh-text-3);
  padding: var(--gh-space-8, 32px) 0;
}
.mc-upload__spinner {
  width: 28px;
  height: 28px;
  border: 3px solid var(--gh-brand-subtle);
  border-top-color: var(--gh-brand);
  border-radius: 50%;
  animation: mc-up-spin 0.9s linear infinite;
  margin-bottom: var(--gh-space-3, 12px);
}
@keyframes mc-up-spin {
  to {
    transform: rotate(360deg);
  }
}
.mc-upload__info {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  margin: 0;
}
.mc-upload__info dt {
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm, 13px);
}
.mc-upload__info dd {
  margin: 0;
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm, 13px);
}
.mc-upload__mono {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs, 11px);
  word-break: break-all;
}
.mc-upload__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-2);
}
.mc-upload__textarea {
  resize: vertical;
  padding: var(--gh-space-2, 8px);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md, 6px);
  font-family: inherit;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-1);
  outline: none;
}
.mc-upload__textarea:focus {
  border-color: var(--gh-border-strong);
}
.mc-upload__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--gh-space-2, 8px);
  border-top: 1px solid var(--gh-border-subtle);
  padding-top: var(--gh-space-3, 12px);
}
.mc-upload__btn {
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
.mc-upload__btn:hover:not(:disabled) {
  border-color: var(--gh-border-strong);
}
.mc-upload__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.mc-upload__btn--primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
}
.mc-upload__btn--primary:hover:not(:disabled) {
  background: var(--gh-brand-hover, var(--gh-brand));
}
@media (prefers-reduced-motion: reduce) {
  .mc-upload__spinner {
    animation: none;
  }
}
</style>
