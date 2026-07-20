<script setup>
/**
 * McSheetBuild — 构建函数索引确认 section（替换 v1 dialogVisible 弹窗）
 *
 * spec-008 C5 ship。数据来自 useMemoryCard().sheetData（prepareBuild 注入）。
 * 清除 v1 的 success/warning/primary 色 chip → token tone。
 */
import { computed } from 'vue'
import { useMemoryCard } from '../../../composables/useMemoryCard.js'

defineOptions({ name: 'McSheetBuild' })

const store = useMemoryCard()
const data = computed(() => store.sheetData.value || {})
</script>

<template>
  <div class="mc-build">
    <p class="mc-build__message">{{ data.message }}</p>

    <!-- 函数索引进度 -->
    <section v-if="data.progress > 0" class="mc-build__section">
      <h4 class="mc-build__label">{{ $t('subviews.mcSheet.build.indexState') }}</h4>
      <div class="mc-build__progress">
        <div class="mc-build__bar">
          <span class="mc-build__fill" :style="{ width: data.progress + '%' }" />
        </div>
        <span class="mc-build__pct">
          {{ data.scanned }}/{{ data.total }} ({{ data.progress }}%)
        </span>
      </div>
    </section>

    <!-- 仓库信息 -->
    <section class="mc-build__section">
      <h4 class="mc-build__label">{{ $t('subviews.mcSheet.build.repoInfo') }}</h4>
      <dl class="mc-build__info">
        <dt>{{ $t('subviews.mcSheet.build.repoSize') }}</dt>
        <dd>
          <span class="mc-badge" :data-tone="data.canBuildFull ? 'success' : 'warning'">
            {{ data.repoSizeType }}
          </span>
        </dd>
        <dt>{{ $t('subviews.mcSheet.build.fnTotal') }}</dt>
        <dd>{{ data.total }}</dd>
      </dl>
      <p v-if="!data.canBuildFull" class="mc-build__warn">
        <i class="mdi mdi-alert" aria-hidden="true"></i>
        {{ $t('subviews.mcSheet.build.warnLargeRepo') }}
      </p>
    </section>

    <div class="mc-build__actions">
      <button type="button" class="mc-build__btn" @click="store.closeSheet()">{{ $t('subviews.mcSheet.build.cancel') }}</button>
      <button type="button" class="mc-build__btn mc-build__btn--primary" @click="store.buildIndex()">
        {{ data.buttonLabel || $t('subviews.mcSheet.build.confirmDefault') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.mc-build {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-4, 16px);
}
.mc-build__message {
  margin: 0;
  font-size: var(--gh-text-sm, 13px);
  line-height: var(--gh-leading-relaxed, 1.6);
  color: var(--gh-text-2);
}
.mc-build__section {
  border-top: 1px solid var(--gh-border-subtle);
  padding-top: var(--gh-space-3, 12px);
}
.mc-build__label {
  margin: 0 0 var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  font-weight: var(--gh-weight-medium, 500);
  color: var(--gh-text-3);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.mc-build__progress {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
}
.mc-build__bar {
  flex: 1;
  height: 8px;
  background: var(--gh-bg-3);
  border-radius: var(--gh-radius-full, 999px);
  overflow: hidden;
}
.mc-build__fill {
  display: block;
  height: 100%;
  background: var(--gh-success);
}
.mc-build__pct {
  font-size: var(--gh-text-xs, 11px);
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  white-space: nowrap;
}
.mc-build__info {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  margin: 0;
}
.mc-build__info dt {
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm, 13px);
}
.mc-build__info dd {
  margin: 0;
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm, 13px);
}
.mc-badge {
  display: inline-flex;
  padding: 1px var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  border-radius: var(--gh-radius-full, 999px);
}
.mc-badge[data-tone='success'] {
  background: var(--gh-success-subtle);
  color: var(--gh-success);
}
.mc-badge[data-tone='warning'] {
  background: var(--gh-warning-subtle);
  color: var(--gh-warning);
}
.mc-build__warn {
  margin: var(--gh-space-2, 8px) 0 0;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-warning);
}
.mc-build__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--gh-space-2, 8px);
  border-top: 1px solid var(--gh-border-subtle);
  padding-top: var(--gh-space-3, 12px);
}
.mc-build__btn {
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
.mc-build__btn:hover {
  border-color: var(--gh-border-strong);
}
.mc-build__btn--primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
}
.mc-build__btn--primary:hover {
  background: var(--gh-brand-hover, var(--gh-brand));
}
</style>
