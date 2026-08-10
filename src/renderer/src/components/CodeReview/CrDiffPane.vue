<script setup>
import { computed } from 'vue'
import { splitFilePath } from '../../utils/commitDiff.js'

defineOptions({ name: 'CrDiffPane' })

const props = defineProps({
  file: { type: Object, default: null },
  lines: { type: Array, default: () => [] },
  viewMode: { type: String, default: 'diff' }
})

const emit = defineEmits(['update:viewMode'])

const fileIdentity = computed(() => splitFilePath(props.file?.Filename || ''))
const fullContent = computed(() => props.file?.FullContent || '')

function setViewMode(mode) {
  emit('update:viewMode', mode)
}

function moveViewMode(event) {
  const modes = ['diff', 'full']
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return

  event.preventDefault()
  const currentIndex = modes.indexOf(props.viewMode)
  const nextMode =
    event.key === 'Home'
      ? modes[0]
      : event.key === 'End'
        ? modes[modes.length - 1]
        : modes[
            (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + modes.length) % modes.length
          ]

  setViewMode(nextMode)
  event.currentTarget.parentElement?.querySelector(`[data-view-mode="${nextMode}"]`)?.focus()
}
</script>

<template>
  <main class="cr-diff">
    <header v-if="file" class="cr-diff__header">
      <div class="cr-diff__identity">
        <div class="cr-diff__title-row">
          <i class="mdi mdi-file-code-outline" aria-hidden="true"></i>
          <h3>{{ fileIdentity.basename }}</h3>
        </div>
        <p v-if="fileIdentity.directory" :title="file.Filename">{{ fileIdentity.directory }}</p>
      </div>

      <div class="cr-diff__tools">
        <div class="cr-diff__legend" :aria-label="$t('pages.diffViewer.legendAria')">
          <span class="is-add"
            ><i aria-hidden="true"></i>{{ $t('pages.diffViewer.addedLegend') }}</span
          >
          <span class="is-del"
            ><i aria-hidden="true"></i>{{ $t('pages.diffViewer.deletedLegend') }}</span
          >
        </div>
        <div class="cr-diff__switch" role="tablist" :aria-label="$t('pages.diffViewer.viewMode')">
          <button
            id="cr-diff-tab-diff"
            type="button"
            role="tab"
            data-view-mode="diff"
            aria-controls="cr-diff-panel-diff"
            :aria-selected="viewMode === 'diff'"
            :tabindex="viewMode === 'diff' ? 0 : -1"
            :class="{ 'is-active': viewMode === 'diff' }"
            @click="setViewMode('diff')"
            @keydown="moveViewMode"
          >
            {{ $t('pages.diffViewer.diffTab') }}
          </button>
          <button
            id="cr-diff-tab-full"
            type="button"
            role="tab"
            data-view-mode="full"
            aria-controls="cr-diff-panel-full"
            :aria-selected="viewMode === 'full'"
            :tabindex="viewMode === 'full' ? 0 : -1"
            :class="{ 'is-active': viewMode === 'full' }"
            @click="setViewMode('full')"
            @keydown="moveViewMode"
          >
            {{ $t('pages.diffViewer.fullFileTab') }}
          </button>
        </div>
      </div>
    </header>

    <section
      v-if="file && viewMode === 'diff' && lines.length"
      id="cr-diff-panel-diff"
      class="cr-diff__scroller"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="cr-diff-tab-diff"
    >
      <div class="cr-diff__table" role="table">
        <div class="cr-diff__table-head" role="row">
          <span aria-hidden="true"></span>
          <span role="columnheader" :aria-label="$t('pages.diffViewer.oldLine')">−</span>
          <span role="columnheader" :aria-label="$t('pages.diffViewer.newLine')">+</span>
          <span role="columnheader">{{ $t('pages.diffViewer.codeColumn') }}</span>
        </div>
        <div
          v-for="(line, index) in lines"
          :key="`${line.type}-${line.oldLineNumber ?? 'x'}-${line.newLineNumber ?? 'x'}-${index}`"
          class="cr-diff__line"
          :class="`is-${line.type}`"
          role="row"
        >
          <span class="cr-diff__marker" role="cell">
            <span v-if="line.type === 'add'" class="cr-diff__sr-only">
              {{ $t('pages.diffViewer.addedLine') }}
            </span>
            <span v-else-if="line.type === 'del'" class="cr-diff__sr-only">
              {{ $t('pages.diffViewer.deletedLine') }}
            </span>
            <span aria-hidden="true">
              {{ line.type === 'add' ? '+' : line.type === 'del' ? '−' : '' }}
            </span>
          </span>
          <span class="cr-diff__line-number" role="cell">{{ line.oldLineNumber ?? '' }}</span>
          <span class="cr-diff__line-number" role="cell">{{ line.newLineNumber ?? '' }}</span>
          <code role="cell">{{ line.text || ' ' }}</code>
        </div>
      </div>
    </section>

    <section
      v-else-if="file && viewMode === 'full' && fullContent"
      id="cr-diff-panel-full"
      class="cr-diff__full"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="cr-diff-tab-full"
    >
      <pre><code>{{ fullContent }}</code></pre>
    </section>

    <section v-else class="cr-diff__empty" role="status">
      <i class="mdi mdi-source-commit-end" aria-hidden="true"></i>
      <h3>{{ $t('pages.diffViewer.noChangesTitle') }}</h3>
      <p>
        {{
          viewMode === 'full'
            ? $t('pages.diffViewer.noFullContentHint')
            : $t('pages.diffViewer.noChangesHint')
        }}
      </p>
    </section>
  </main>
</template>

<style scoped>
.cr-diff {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  background: var(--gh-bg-0);
  font-family: var(--gh-font-sans);
}

.cr-diff__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gh-space-4);
  min-height: 68px;
  padding: var(--gh-space-3) var(--gh-space-4);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.cr-diff__identity {
  min-width: 0;
}

.cr-diff__title-row {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
}

.cr-diff__title-row > .mdi {
  flex: 0 0 auto;
  color: var(--gh-brand);
  font-size: 17px;
}

.cr-diff__identity h3,
.cr-diff__identity p {
  margin: 0;
}

.cr-diff__identity h3 {
  overflow: hidden;
  color: var(--gh-text-1);
  font-size: var(--gh-text-base);
  font-weight: var(--gh-weight-semibold);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cr-diff__identity p {
  margin-top: 2px;
  overflow: hidden;
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cr-diff__tools,
.cr-diff__legend,
.cr-diff__switch {
  display: flex;
  align-items: center;
}

.cr-diff__tools {
  flex: 0 0 auto;
  gap: var(--gh-space-4);
}

.cr-diff__legend {
  gap: var(--gh-space-3);
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
}

.cr-diff__legend span {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
}

.cr-diff__legend i {
  width: 8px;
  height: 8px;
  border-radius: var(--gh-radius-full);
}

.cr-diff__legend .is-add i {
  background: var(--gh-success);
}

.cr-diff__legend .is-del i {
  background: var(--gh-error);
}

.cr-diff__switch {
  gap: 2px;
  padding: 2px;
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
}

.cr-diff__switch button {
  min-height: 30px;
  padding: 0 var(--gh-space-3);
  color: var(--gh-text-3);
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  font: inherit;
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-medium);
  cursor: pointer;
  transition:
    color var(--gh-duration-normal) var(--gh-ease),
    background var(--gh-duration-normal) var(--gh-ease),
    box-shadow var(--gh-duration-normal) var(--gh-ease);
}

.cr-diff__switch button:hover {
  color: var(--gh-text-1);
}

.cr-diff__switch button.is-active {
  color: var(--gh-text-1);
  background: var(--gh-bg-0);
  box-shadow: var(--gh-shadow-sm);
}

.cr-diff__switch button:focus-visible,
.cr-diff__scroller:focus-visible {
  outline: 2px solid var(--gh-brand);
  outline-offset: 1px;
}

.cr-diff__scroller,
.cr-diff__full {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: var(--gh-bg-0);
}

.cr-diff__table {
  min-width: max(100%, 720px);
  color: var(--gh-text-2);
  font-family: var(--gh-font-mono);
  font-size: 13px;
  line-height: 1.55;
}

.cr-diff__table-head,
.cr-diff__line {
  display: grid;
  grid-template-columns: 24px 52px 52px minmax(max-content, 1fr);
}

.cr-diff__table-head {
  position: sticky;
  z-index: 2;
  top: 0;
  min-height: 30px;
  align-items: center;
  color: var(--gh-text-3);
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
  font-size: var(--gh-text-xs);
}

.cr-diff__table-head span {
  padding: 0 var(--gh-space-2);
}

.cr-diff__table-head span:nth-child(2),
.cr-diff__table-head span:nth-child(3) {
  text-align: right;
}

.cr-diff__line {
  min-height: 24px;
  border-bottom: 1px solid color-mix(in oklch, var(--gh-border-subtle) 58%, transparent);
}

.cr-diff__line:hover {
  background: var(--gh-bg-2);
}

.cr-diff__line.is-add {
  background: color-mix(in oklch, var(--gh-success-subtle) 72%, var(--gh-bg-0));
}

.cr-diff__line.is-del {
  background: color-mix(in oklch, var(--gh-error-subtle) 72%, var(--gh-bg-0));
}

.cr-diff__marker,
.cr-diff__line-number,
.cr-diff__line code {
  display: block;
  padding: 1px var(--gh-space-2);
}

.cr-diff__marker {
  padding-right: 0;
  color: var(--gh-text-4);
  text-align: center;
  user-select: none;
}

.cr-diff__sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.is-add .cr-diff__marker {
  color: var(--gh-success);
}

.is-del .cr-diff__marker {
  color: var(--gh-error);
}

.cr-diff__line-number {
  color: var(--gh-text-4);
  background: color-mix(in oklch, var(--gh-bg-1) 72%, transparent);
  border-right: 1px solid var(--gh-border-subtle);
  font-variant-numeric: tabular-nums;
  text-align: right;
  user-select: none;
}

.cr-diff__line code {
  min-width: max-content;
  color: var(--gh-text-2);
  font: inherit;
  white-space: pre;
}

.cr-diff__full pre {
  min-width: max-content;
  min-height: 100%;
  margin: 0;
  padding: var(--gh-space-4) var(--gh-space-6);
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  font-family: var(--gh-font-mono);
  font-size: 13px;
  line-height: 1.6;
  tab-size: 2;
}

.cr-diff__empty {
  display: flex;
  flex: 1;
  min-height: 260px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-8);
  text-align: center;
}

.cr-diff__empty > .mdi {
  margin-bottom: var(--gh-space-3);
  color: var(--gh-text-4);
  font-size: 38px;
}

.cr-diff__empty h3,
.cr-diff__empty p {
  margin: 0;
}

.cr-diff__empty h3 {
  color: var(--gh-text-1);
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
}

.cr-diff__empty p {
  max-width: 48ch;
  margin-top: var(--gh-space-2);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
  line-height: var(--gh-leading-normal);
}

@media (max-width: 960px) {
  .cr-diff__legend {
    display: none;
  }
}

@media (max-width: 640px) {
  .cr-diff__header {
    align-items: flex-start;
    flex-direction: column;
  }

  .cr-diff__tools,
  .cr-diff__switch {
    width: 100%;
  }

  .cr-diff__switch button {
    flex: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cr-diff__switch button {
    transition: none;
  }
}
</style>
