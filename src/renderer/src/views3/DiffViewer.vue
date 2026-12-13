<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useTheme } from 'vuetify'
import CrDiffPane from '../components/CodeReview/CrDiffPane.vue'
import CrFileNav from '../components/CodeReview/CrFileNav.vue'
import CrInsightPanel from '../components/CodeReview/CrInsightPanel.vue'
import { buildDiffLines, sumDiffStats } from '../utils/commitDiff.js'

defineOptions({ name: 'DiffViewer' })

const props = defineProps({
  visible: {
    type: Boolean,
    default: undefined
  },
  commitRecord: {
    type: Object,
    default: null
  },
  diffDocument: {
    type: Object,
    default: null
  },
  fileDiffs: {
    type: Array,
    default: () => []
  },
  embedded: {
    type: Boolean,
    default: false
  },
  canPrevious: {
    type: Boolean,
    default: false
  },
  canNext: {
    type: Boolean,
    default: false
  },
  busy: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['update:visible', 'previous', 'next'])

const router = useRouter()
const { locale, t } = useI18n()
const vTheme = useTheme()
const isControlled = computed(() => typeof props.visible === 'boolean')
const internalVisible = ref(isControlled.value ? props.visible : true)
const panelRef = ref(null)
const closeButtonRef = ref(null)
const activeFileIndex = ref(0)
const viewMode = ref('diff')
let previousFocus = null
let previousBodyOverflow = ''

const themeClass = computed(() =>
  vTheme.global.current.value.dark ? 'v-theme--dark' : 'v-theme--light'
)

const hasNeutralInput = computed(() =>
  props.diffDocument !== null || props.fileDiffs.length > 0
)
const inputConflict = computed(() => props.commitRecord !== null && hasNeutralInput.value)
const neutralFiles = computed(() => {
  if (props.fileDiffs.length > 0) return props.fileDiffs
  return Array.isArray(props.diffDocument?.files)
    ? props.diffDocument.files
    : []
})
let conflictReported = false

function buildNeutralDiffLines(file) {
  const hunks = Array.isArray(file.hunks) ? file.hunks : []
  return hunks.flatMap((hunk) => {
    if (hunk === null || typeof hunk !== 'object' || !Array.isArray(hunk.lines)) return []
    return hunk.lines.map((line) => ({
      oldLineNumber: line.oldLine ?? null,
      newLineNumber: line.newLine ?? null,
      text: typeof line.content === 'string' ? line.content : '',
      type: line.kind === 'added' ? 'add' : line.kind === 'deleted' ? 'del' : 'normal'
    }))
  })
}

function normalizeNeutralFile(file, index) {
  const neutralLines = buildNeutralDiffLines(file)
  const displayOldName = typeof file.displayOldName === 'string' ? file.displayOldName : null
  const displayNewName = typeof file.displayNewName === 'string' ? file.displayNewName : null
  const filename = displayNewName || displayOldName || `Changed file ${index + 1}`
  return {
    Filename: filename,
    Additions: neutralLines.filter((line) => line.type === 'add').length,
    Deletions: neutralLines.filter((line) => line.type === 'del').length,
    Hunks: [],
    FullContent: '',
    Evaluation: '',
    IsBinary: file.isBinary === true,
    ChangeKind: typeof file.changeKind === 'string' ? file.changeKind : 'modified',
    OldFilename: displayOldName,
    NeutralLines: neutralLines
  }
}

const viewFiles = computed(() => {
  if (inputConflict.value) {
    if (!conflictReported) {
      console.error('DiffViewer input conflict: commitRecord and neutral input are mutually exclusive')
      conflictReported = true
    }
    return []
  }
  conflictReported = false
  if (props.commitRecord) {
    return (props.commitRecord?.FileDiffs || []).map((file) => ({
      ...file,
      IsBinary: false,
      ChangeKind: 'modified',
      OldFilename: null,
      NeutralLines: []
    }))
  }
  return neutralFiles.value.map(normalizeNeutralFile)
})
const activeFile = computed(() =>
  viewFiles.value[activeFileIndex.value] || null)
const diffLines = computed(() =>
  activeFile.value
    ? activeFile.value.NeutralLines.length > 0 || hasNeutralInput.value
      ? activeFile.value.NeutralLines
      : buildDiffLines(activeFile.value.FullContent || '', activeFile.value.Hunks || [])
    : []
)
const totals = computed(() => sumDiffStats(viewFiles.value))
const commitTitle = computed(
  () => props.commitRecord?.Message?.trim() ||
    (hasNeutralInput.value ? 'Workspace review' : t('pages.diffViewer.commitFallback'))
)
const shortHash = computed(() => {
  if (props.commitRecord?.Hash) return props.commitRecord.Hash.slice(0, 10)
  const provenance = props.diffDocument?.provenance
  if (provenance === null || typeof provenance !== 'object') return ''
  return typeof provenance.headObjectId === 'string' ? provenance.headObjectId.slice(0, 10) : ''
})
const hasViewInput = computed(() => props.commitRecord !== null || hasNeutralInput.value)
const formattedTime = computed(() => {
  const value = props.commitRecord?.Time
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value

  return new Intl.DateTimeFormat(locale.value || undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
})

watch(
  () => props.visible,
  (visible) => {
    if (typeof visible === 'boolean') internalVisible.value = visible
  }
)

watch(internalVisible, (visible) => {
  if (isControlled.value) emit('update:visible', visible)
})

watch(
  () => [props.commitRecord?.Hash, props.diffDocument?.contentDigest, viewFiles.value.length],
  () => {
    activeFileIndex.value = 0
    viewMode.value = 'diff'
  },
  { immediate: true }
)

watch(
  internalVisible,
  async (visible) => {
    if (typeof document === 'undefined') return

    if (visible) {
      previousFocus = document.activeElement
      if (!props.embedded) {
        previousBodyOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
      }
      await nextTick()
      closeButtonRef.value?.focus()
      return
    }

    if (!props.embedded) document.body.style.overflow = previousBodyOverflow
    if (previousFocus instanceof HTMLElement) previousFocus.focus()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (typeof document !== 'undefined' && !props.embedded) {
    document.body.style.overflow = previousBodyOverflow
  }
})

function selectFile(index) {
  if (index < 0 || index >= viewFiles.value.length) return
  activeFileIndex.value = index
  viewMode.value = 'diff'
}

function close() {
  internalVisible.value = false
  if (!isControlled.value) {
    router.push({ name: 'commitsHistory' }).catch(() => {})
  }
}

function goToCommitHistory() {
  internalVisible.value = false
  router.push({ name: 'commitsHistory' }).catch(() => {})
}

function trapFocus(event) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }

  if (props.embedded || event.key !== 'Tab' || !panelRef.value) return
  const focusable = Array.from(
    panelRef.value.querySelectorAll(
      'button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])'
    )
  ).filter((element) => !element.hasAttribute('hidden') && element.getClientRects().length > 0)

  if (!focusable.length) {
    event.preventDefault()
    panelRef.value.focus()
    return
  }

  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}
</script>

<template>
  <Teleport to="body" :disabled="embedded">
    <Transition name="cr-backdrop">
      <div
        v-if="internalVisible && !embedded"
        :class="['cr-workspace__backdrop', themeClass]"
        aria-hidden="true"
        @click="close"
      />
    </Transition>

    <Transition name="cr-workspace">
      <section
        v-if="internalVisible"
        ref="panelRef"
        :class="['cr-workspace', themeClass, { 'is-embedded': embedded }]"
        :role="embedded ? 'region' : 'dialog'"
        :aria-modal="embedded ? undefined : 'true'"
        aria-labelledby="cr-workspace-title"
        tabindex="-1"
        @keydown="trapFocus"
      >
        <header class="cr-workspace__header">
          <div class="cr-workspace__heading">
            <p class="cr-workspace__eyebrow">
              <i class="mdi mdi-source-commit" aria-hidden="true"></i>
              {{ $t('pages.diffViewer.title') }}
            </p>
            <h2 id="cr-workspace-title" :title="commitTitle">{{ commitTitle }}</h2>
            <div v-if="hasViewInput" class="cr-workspace__meta">
              <code v-if="shortHash">{{ shortHash }}</code>
              <span v-if="commitRecord.AuthorName">
                <i class="mdi mdi-account-outline" aria-hidden="true"></i>
                {{ commitRecord.AuthorName }}
              </span>
              <span v-if="formattedTime">
                <i class="mdi mdi-clock-outline" aria-hidden="true"></i>
                {{ formattedTime }}
              </span>
              <span v-if="activeFile?.IsBinary">Binary</span>
              <span v-if="activeFile?.ChangeKind === 'renamed'">
                {{ activeFile.OldFilename }} → {{ activeFile.Filename }}
              </span>
            </div>
          </div>

          <dl
            v-if="hasViewInput"
            class="cr-workspace__summary"
            :aria-label="$t('pages.diffViewer.commitStatsAria')"
          >
            <div>
              <dt>{{ $t('pages.diffViewer.filesChanged') }}</dt>
              <dd>{{ totals.files }}</dd>
            </div>
            <div class="is-add">
              <dt>{{ $t('pages.diffViewer.additions') }}</dt>
              <dd>+{{ totals.additions }}</dd>
            </div>
            <div class="is-del">
              <dt>{{ $t('pages.diffViewer.deletions') }}</dt>
              <dd>−{{ totals.deletions }}</dd>
            </div>
          </dl>

          <nav
            v-if="embedded"
            class="cr-workspace__commit-nav"
            :aria-label="$t('pages.diffViewer.commitNavigation')"
          >
            <button
              type="button"
              :disabled="!canPrevious || busy"
              :title="$t('pages.diffViewer.previousCommit')"
              @click="emit('previous')"
            >
              <i class="mdi mdi-chevron-up" aria-hidden="true"></i>
              <span>{{ $t('pages.diffViewer.previousCommit') }}</span>
            </button>
            <button
              type="button"
              :disabled="!canNext || busy"
              :title="$t('pages.diffViewer.nextCommit')"
              @click="emit('next')"
            >
              <i class="mdi mdi-chevron-down" aria-hidden="true"></i>
              <span>{{ $t('pages.diffViewer.nextCommit') }}</span>
            </button>
          </nav>

          <button
            ref="closeButtonRef"
            type="button"
            class="cr-workspace__close"
            :aria-label="
              embedded ? $t('pages.diffViewer.backToList') : $t('pages.diffViewer.close')
            "
            :title="
              embedded
                ? $t('pages.diffViewer.backToList')
                : $t('pages.diffViewer.closeWithShortcut')
            "
            @click="close"
          >
            <i :class="['mdi', embedded ? 'mdi-arrow-left' : 'mdi-close']" aria-hidden="true"></i>
          </button>
        </header>

        <div v-if="viewFiles.length" class="cr-workspace__body">
          <CrFileNav :files="viewFiles" :active-index="activeFileIndex" @select="selectFile" />
          <CrDiffPane
            :file="activeFile"
            :lines="diffLines"
            :view-mode="viewMode"
            @update:view-mode="viewMode = $event"
          />
          <CrInsightPanel
            :evaluation="activeFile?.Evaluation || ''"
            :additions="activeFile?.Additions || 0"
            :deletions="activeFile?.Deletions || 0"
          />
        </div>

        <div v-else class="cr-workspace__empty" role="status">
          <span class="cr-workspace__empty-icon" aria-hidden="true">
            <i class="mdi mdi-source-pull"></i>
          </span>
          <p class="cr-workspace__empty-kicker">{{ $t('pages.diffViewer.emptyKicker') }}</p>
          <h3>
            {{
              hasViewInput
                ? $t('pages.diffViewer.emptyCommitTitle')
                : $t('pages.diffViewer.emptyRouteTitle')
            }}
          </h3>
          <p>
            {{
              hasViewInput
                ? $t('pages.diffViewer.emptyCommitHint')
                : $t('pages.diffViewer.emptyRouteHint')
            }}
          </p>
          <button type="button" class="cr-workspace__primary" @click="goToCommitHistory">
            <i class="mdi mdi-arrow-left" aria-hidden="true"></i>
            {{ $t('pages.diffViewer.backToCommits') }}
          </button>
        </div>
      </section>
    </Transition>
  </Teleport>
</template>

<style scoped>
.cr-workspace__backdrop {
  position: fixed;
  z-index: var(--gh-z-modal-backdrop);
  inset: 0;
  background: var(--gh-overlay);
}

.cr-workspace {
  position: fixed;
  z-index: var(--gh-z-modal);
  inset: var(--gh-space-6);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  width: min(1480px, calc(100vw - var(--gh-space-12)));
  height: min(900px, calc(100dvh - var(--gh-space-12)));
  margin: auto;
  overflow: hidden;
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-lg);
  box-shadow: var(--gh-shadow-xl);
  font-family: var(--gh-font-sans);
}

.cr-workspace:focus {
  outline: none;
}

.cr-workspace__header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto 44px;
  gap: var(--gh-space-6);
  align-items: center;
  min-height: 96px;
  padding: var(--gh-space-4) var(--gh-space-5) var(--gh-space-4) var(--gh-space-6);
  background: var(--gh-bg-1);
  border-bottom: 1px solid var(--gh-border-subtle);
}

.cr-workspace__heading {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: var(--gh-space-1);
}

.cr-workspace__eyebrow,
.cr-workspace__heading h2,
.cr-workspace__meta {
  margin: 0;
}

.cr-workspace__eyebrow {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
  color: var(--gh-brand);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.cr-workspace__heading h2 {
  overflow: hidden;
  color: var(--gh-text-1);
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
  line-height: var(--gh-leading-tight);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cr-workspace__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gh-space-3);
  align-items: center;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
}

.cr-workspace__meta code,
.cr-workspace__meta span {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
}

.cr-workspace__meta code {
  padding: 2px var(--gh-space-2);
  color: var(--gh-text-2);
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-mono);
}

.cr-workspace__summary {
  display: flex;
  gap: var(--gh-space-5);
  margin: 0;
}

.cr-workspace__summary div {
  display: flex;
  min-width: 54px;
  flex-direction: column-reverse;
  gap: 2px;
  align-items: flex-end;
}

.cr-workspace__summary dt,
.cr-workspace__summary dd {
  margin: 0;
}

.cr-workspace__summary dt {
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
}

.cr-workspace__summary dd {
  color: var(--gh-text-1);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-sm);
  font-variant-numeric: tabular-nums;
  font-weight: var(--gh-weight-medium);
}

.cr-workspace__summary .is-add dd {
  color: var(--gh-success);
}

.cr-workspace__summary .is-del dd {
  color: var(--gh-error);
}

.cr-workspace__close {
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  color: var(--gh-text-3);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--gh-radius-md);
  font-size: 20px;
  cursor: pointer;
  transition:
    color var(--gh-duration-normal) var(--gh-ease),
    background var(--gh-duration-normal) var(--gh-ease),
    border-color var(--gh-duration-normal) var(--gh-ease);
}

.cr-workspace__commit-nav {
  display: flex;
  gap: var(--gh-space-1);
  padding: 2px;
  background: var(--gh-bg-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
}

.cr-workspace__commit-nav button {
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  gap: var(--gh-space-1);
  padding: 0 var(--gh-space-2);
  color: var(--gh-text-2);
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  font: inherit;
  font-size: var(--gh-text-xs);
  cursor: pointer;
}

.cr-workspace__commit-nav button:hover:not(:disabled) {
  color: var(--gh-text-1);
  background: var(--gh-bg-0);
}

.cr-workspace__commit-nav button:disabled {
  color: var(--gh-text-4);
  cursor: not-allowed;
}

.cr-workspace__commit-nav button:focus-visible {
  outline: 2px solid var(--gh-brand);
  outline-offset: 1px;
}

.cr-workspace__close:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
  border-color: var(--gh-border);
}

.cr-workspace__close:focus-visible,
.cr-workspace__primary:focus-visible {
  outline: 2px solid var(--gh-brand);
  outline-offset: 2px;
}

.cr-workspace__body {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) 300px;
  min-width: 0;
  min-height: 0;
}

.cr-workspace.is-embedded {
  position: relative;
  inset: auto;
  width: 100%;
  height: calc(100dvh - 152px);
  min-height: 620px;
  margin: 0;
  border-color: var(--gh-border-subtle);
  box-shadow: var(--gh-shadow-sm);
}

.cr-workspace__empty {
  display: flex;
  min-height: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-12) var(--gh-space-8);
  text-align: center;
}

.cr-workspace__empty-icon {
  display: grid;
  width: 64px;
  height: 64px;
  margin-bottom: var(--gh-space-5);
  place-items: center;
  color: var(--gh-brand);
  background: var(--gh-brand-subtle);
  border: 1px solid var(--gh-brand-muted);
  border-radius: var(--gh-radius-full);
  font-size: 30px;
}

.cr-workspace__empty-kicker,
.cr-workspace__empty h3,
.cr-workspace__empty > p {
  margin: 0;
}

.cr-workspace__empty-kicker {
  color: var(--gh-brand);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.cr-workspace__empty h3 {
  margin-top: var(--gh-space-2);
  color: var(--gh-text-1);
  font-size: var(--gh-text-xl);
  font-weight: var(--gh-weight-semibold);
}

.cr-workspace__empty > p {
  max-width: 54ch;
  margin-top: var(--gh-space-3);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
  line-height: var(--gh-leading-normal);
}

.cr-workspace__primary {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  gap: var(--gh-space-2);
  margin-top: var(--gh-space-6);
  padding: 0 var(--gh-space-4);
  color: var(--gh-bg-0);
  background: var(--gh-brand);
  border: 1px solid var(--gh-brand);
  border-radius: var(--gh-radius-md);
  font: inherit;
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  cursor: pointer;
  transition:
    background var(--gh-duration-normal) var(--gh-ease),
    border-color var(--gh-duration-normal) var(--gh-ease),
    transform var(--gh-duration-fast) var(--gh-ease);
}

.cr-workspace__primary:hover {
  background: var(--gh-brand-hover);
  border-color: var(--gh-brand-hover);
}

.cr-workspace__primary:active {
  transform: scale(0.98);
}

.cr-backdrop-enter-active,
.cr-backdrop-leave-active,
.cr-workspace-enter-active,
.cr-workspace-leave-active {
  transition:
    opacity var(--gh-duration-normal) var(--gh-ease),
    transform var(--gh-duration-normal) var(--gh-ease);
}

.cr-backdrop-enter-from,
.cr-backdrop-leave-to,
.cr-workspace-enter-from,
.cr-workspace-leave-to {
  opacity: 0;
}

.cr-workspace-enter-from,
.cr-workspace-leave-to {
  transform: translateY(10px) scale(0.99);
}

@media (max-width: 1180px) {
  .cr-workspace__body {
    grid-template-columns: 240px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .cr-workspace__body :deep(.cr-files) {
    grid-row: 1 / 3;
  }
}

@media (max-width: 900px) {
  .cr-workspace {
    inset: var(--gh-space-3);
    width: calc(100vw - var(--gh-space-6));
    height: calc(100dvh - var(--gh-space-6));
  }

  .cr-workspace__header {
    grid-template-columns: minmax(0, 1fr) auto 44px;
    gap: var(--gh-space-3);
    min-height: 84px;
    padding: var(--gh-space-3) var(--gh-space-4);
  }

  .cr-workspace__summary {
    display: none;
  }

  .cr-workspace__commit-nav span {
    display: none;
  }

  .cr-workspace.is-embedded {
    inset: auto;
    width: 100%;
    height: calc(100dvh - 104px);
  }
}

@media (max-width: 760px) {
  .cr-workspace__body {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(320px, 1fr) auto;
  }

  .cr-workspace__body :deep(.cr-files) {
    grid-row: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cr-workspace__close,
  .cr-workspace__commit-nav button,
  .cr-workspace__primary,
  .cr-backdrop-enter-active,
  .cr-backdrop-leave-active,
  .cr-workspace-enter-active,
  .cr-workspace-leave-active {
    transition: none;
  }
}
</style>
