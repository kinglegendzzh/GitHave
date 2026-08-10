<script setup>
import { computed } from 'vue'

defineOptions({ name: 'CrInsightPanel' })

const props = defineProps({
  evaluation: { type: String, default: '' },
  additions: { type: Number, default: 0 },
  deletions: { type: Number, default: 0 }
})

const hasEvaluation = computed(() => props.evaluation.trim().length > 0)
</script>

<template>
  <aside class="cr-insight" :aria-label="$t('pages.diffViewer.aiTag')">
    <header class="cr-insight__header">
      <span class="cr-insight__mark" aria-hidden="true">
        <i class="mdi mdi-auto-fix"></i>
      </span>
      <div>
        <h3>{{ $t('pages.diffViewer.aiTag') }}</h3>
        <p>
          {{
            hasEvaluation ? $t('pages.diffViewer.aiReady') : $t('pages.diffViewer.aiUnavailable')
          }}
        </p>
      </div>
    </header>

    <div class="cr-insight__change-summary">
      <span>
        <strong class="is-add">+{{ additions }}</strong>
        {{ $t('pages.diffViewer.additions') }}
      </span>
      <span>
        <strong class="is-del">−{{ deletions }}</strong>
        {{ $t('pages.diffViewer.deletions') }}
      </span>
    </div>

    <div v-if="hasEvaluation" class="cr-insight__content">
      <p>{{ evaluation }}</p>
    </div>

    <div v-else class="cr-insight__empty" role="status">
      <i class="mdi mdi-text-box-search-outline" aria-hidden="true"></i>
      <h4>{{ $t('pages.diffViewer.noAiTitle') }}</h4>
      <p>{{ $t('pages.diffViewer.noAiHint') }}</p>
    </div>
  </aside>
</template>

<style scoped>
.cr-insight {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  padding: var(--gh-space-4);
  overflow-y: auto;
  color: var(--gh-text-2);
  background: var(--gh-bg-1);
  border-left: 1px solid var(--gh-border-subtle);
  font-family: var(--gh-font-sans);
}

.cr-insight__header {
  display: flex;
  align-items: center;
  gap: var(--gh-space-3);
}

.cr-insight__mark {
  display: grid;
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  place-items: center;
  color: var(--gh-brand);
  background: var(--gh-brand-subtle);
  border: 1px solid var(--gh-brand-muted);
  border-radius: var(--gh-radius-md);
}

.cr-insight__header h3,
.cr-insight__header p,
.cr-insight__content p,
.cr-insight__empty h4,
.cr-insight__empty p {
  margin: 0;
}

.cr-insight__header h3 {
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-semibold);
}

.cr-insight__header p {
  margin-top: 2px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
}

.cr-insight__change-summary {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--gh-space-2);
  margin-top: var(--gh-space-5);
  padding: var(--gh-space-3) 0;
  border-top: 1px solid var(--gh-border-subtle);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.cr-insight__change-summary span {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
}

.cr-insight__change-summary strong {
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  font-variant-numeric: tabular-nums;
  font-weight: var(--gh-weight-medium);
}

.cr-insight__change-summary .is-add {
  color: var(--gh-success);
}

.cr-insight__change-summary .is-del {
  color: var(--gh-error);
}

.cr-insight__content {
  margin-top: var(--gh-space-5);
}

.cr-insight__content p {
  color: var(--gh-text-2);
  font-size: var(--gh-text-sm);
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.cr-insight__empty {
  display: flex;
  flex: 1;
  min-height: 180px;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  padding: var(--gh-space-5) 0;
}

.cr-insight__empty > .mdi {
  margin-bottom: var(--gh-space-3);
  color: var(--gh-text-4);
  font-size: 28px;
}

.cr-insight__empty h4 {
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-semibold);
}

.cr-insight__empty p {
  max-width: 32ch;
  margin-top: var(--gh-space-2);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
  line-height: var(--gh-leading-normal);
}

@media (max-width: 1180px) {
  .cr-insight {
    grid-column: 2;
    max-height: 220px;
    border-top: 1px solid var(--gh-border-subtle);
    border-left: 0;
  }

  .cr-insight__empty {
    min-height: 110px;
  }
}

@media (max-width: 760px) {
  .cr-insight {
    grid-column: 1;
  }
}
</style>
