<script setup>
import { splitFilePath } from '../../utils/commitDiff.js'

defineOptions({ name: 'CrFileNav' })

const props = defineProps({
  files: { type: Array, default: () => [] },
  activeIndex: { type: Number, default: 0 }
})

const emit = defineEmits(['select'])

function focusFile(event, index) {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(event.key) || props.files.length === 0) return

  event.preventDefault()
  let nextIndex = index
  if (event.key === 'ArrowDown') nextIndex = (index + 1) % props.files.length
  if (event.key === 'ArrowUp') nextIndex = (index - 1 + props.files.length) % props.files.length
  if (event.key === 'Home') nextIndex = 0
  if (event.key === 'End') nextIndex = props.files.length - 1

  emit('select', nextIndex)
  const nav = event.currentTarget.closest('.cr-files')
  requestAnimationFrame(() => nav?.querySelector(`[data-file-index="${nextIndex}"]`)?.focus())
}
</script>

<template>
  <nav class="cr-files" :aria-label="$t('pages.diffViewer.changedFiles')">
    <header class="cr-files__header">
      <div>
        <p class="cr-files__eyebrow">{{ $t('pages.diffViewer.changedFiles') }}</p>
        <p class="cr-files__count">
          {{
            $t('pages.diffViewer.reviewProgress', {
              current: files.length ? activeIndex + 1 : 0,
              total: files.length
            })
          }}
        </p>
      </div>
      <i class="mdi mdi-source-branch" aria-hidden="true"></i>
    </header>

    <ol v-if="files.length" class="cr-files__list">
      <li v-for="(file, index) in files" :key="`${file.Filename}-${index}`">
        <button
          type="button"
          class="cr-files__item"
          :class="{ 'is-active': index === activeIndex }"
          :aria-current="index === activeIndex ? 'true' : undefined"
          :data-file-index="index"
          :title="file.Filename"
          @click="emit('select', index)"
          @keydown="focusFile($event, index)"
        >
          <span class="cr-files__icon" aria-hidden="true">
            <i class="mdi mdi-file-code-outline"></i>
          </span>
          <span class="cr-files__identity">
            <strong>{{ splitFilePath(file.Filename).basename }}</strong>
            <span v-if="splitFilePath(file.Filename).directory">
              {{ splitFilePath(file.Filename).directory }}
            </span>
          </span>
          <span
            class="cr-files__stats"
            :aria-label="
              $t('pages.diffViewer.fileStatsAria', {
                additions: file.Additions || 0,
                deletions: file.Deletions || 0
              })
            "
          >
            <span class="is-add">+{{ file.Additions || 0 }}</span>
            <span class="is-del">−{{ file.Deletions || 0 }}</span>
          </span>
        </button>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.cr-files {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  background: var(--gh-bg-1);
  border-right: 1px solid var(--gh-border-subtle);
  font-family: var(--gh-font-sans);
}

.cr-files__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 68px;
  padding: var(--gh-space-4) var(--gh-space-4) var(--gh-space-3);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.cr-files__header > .mdi {
  color: var(--gh-text-4);
  font-size: 18px;
}

.cr-files__eyebrow,
.cr-files__count {
  margin: 0;
}

.cr-files__eyebrow {
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-semibold);
}

.cr-files__count {
  margin-top: 2px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
  font-variant-numeric: tabular-nums;
}

.cr-files__list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--gh-space-1);
  min-height: 0;
  margin: 0;
  padding: var(--gh-space-2);
  overflow-y: auto;
  list-style: none;
}

.cr-files__item {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  gap: var(--gh-space-2);
  align-items: center;
  width: 100%;
  min-height: 52px;
  padding: var(--gh-space-2) var(--gh-space-3);
  color: var(--gh-text-2);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--gh-radius-md);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--gh-duration-normal) var(--gh-ease),
    border-color var(--gh-duration-normal) var(--gh-ease),
    color var(--gh-duration-normal) var(--gh-ease);
}

.cr-files__item:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
}

.cr-files__item.is-active {
  color: var(--gh-text-1);
  background: var(--gh-brand-subtle);
  border-color: var(--gh-brand-muted);
}

.cr-files__item:focus-visible {
  outline: 2px solid var(--gh-brand);
  outline-offset: 1px;
}

.cr-files__icon {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  color: var(--gh-text-3);
  background: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm);
}

.is-active .cr-files__icon {
  color: var(--gh-brand);
  background: var(--gh-bg-0);
}

.cr-files__identity {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.cr-files__identity strong,
.cr-files__identity span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cr-files__identity strong {
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
}

.cr-files__identity span {
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
}

.cr-files__stats {
  display: flex;
  gap: var(--gh-space-1);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
  font-variant-numeric: tabular-nums;
}

.cr-files__stats .is-add {
  color: var(--gh-success);
}

.cr-files__stats .is-del {
  color: var(--gh-error);
}

@media (max-width: 760px) {
  .cr-files {
    border-right: 0;
    border-bottom: 1px solid var(--gh-border-subtle);
  }

  .cr-files__header {
    display: none;
  }

  .cr-files__list {
    flex-direction: row;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .cr-files__list li {
    flex: 0 0 min(260px, 76vw);
  }
}

@media (prefers-reduced-motion: reduce) {
  .cr-files__item {
    transition: none;
  }
}
</style>
