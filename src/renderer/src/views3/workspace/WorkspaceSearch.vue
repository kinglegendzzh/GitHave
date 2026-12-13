<template>
  <dialog ref="dialog" :aria-label="label('search')" class="workspace-search" @click.self="close">
    <div class="search-box">
      <header>
        <v-icon icon="mdi-magnify" size="20" />
        <input
          ref="input"
          v-model="query"
          autofocus
          :placeholder="prompt"
          :aria-label="prompt"
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="choose(options[current])"
        />
        <button type="button" @click="close">Esc</button>
      </header>
      <div ref="results" class="results">
        <button
          v-for="(row, i) in options"
          :key="row.key"
          type="button"
          :class="{ current: i === current }"
          @mousemove="current = i"
          @click="choose(row)"
        >
          <v-icon :icon="row.icon" size="18" /><span>{{ row.name }}</span
          ><small>{{ row.note }}</small>
        </button>
        <p v-if="!options.length">{{ label('noResults') }}</p>
      </div>
    </div>
  </dialog>
</template>
<script setup>
import { computed, inject, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { workspaceKey } from './workspace.js'

const desk = inject(workspaceKey)
const { t } = useI18n()
const label = (key) => t('quickStart.workspace.' + key)
const query = ref('')
const current = ref(0)
const projectsOnly = ref(false)
const prompt = computed(() => label(projectsOnly.value ? 'repoFilter' : 'search'))
const input = ref(null)
const dialog = ref(null)
const results = ref(null)
const options = computed(() => {
  const q = query.value.trim().toLocaleLowerCase()
  const rows = desk.state.repos.map((repo) => ({
    key: 'repo' + repo.id,
    icon: 'mdi-folder-outline',
    name: repo.name,
    note: repo.branch,
    repo
  }))
  if (!projectsOnly.value) rows.push(...desk.tools.map((tool) => ({ ...tool, key: tool.to })))
  else
    rows.push(
      { key: 'add', to: '/repo/local', name: label('add'), icon: 'mdi-plus' },
      { key: 'manage', to: '/repo', name: label('manage'), icon: 'mdi-database-outline' }
    )
  return rows.filter((row) =>
    [row.name, row.note].some((value) => value?.toLocaleLowerCase().includes(q))
  )
})
watch(options, () => {
  current.value = 0
  if (results.value) results.value.scrollTop = 0
})
function move(offset) {
  const n = options.value.length
  if (!n) return
  current.value = (current.value + offset + n) % n
  results.value.children[current.value]?.scrollIntoView({ block: 'nearest' })
}
function choose(row) {
  if (!row) return
  close()
  if (row.repo) {
    desk.state.selectedId = row.repo.id
    desk.open('/start')
  } else desk.open(row.to)
}
function close() {
  dialog.value.close()
}
function open(reposOnly = false) {
  projectsOnly.value = reposOnly
  query.value = ''
  current.value = 0
  dialog.value.showModal()
  nextTick(() => input.value?.focus())
}
function handleShortcut(event) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.shiftKey ||
    !(event.metaKey || event.ctrlKey) ||
    event.key.toLowerCase() !== 'k'
  )
    return
  if (
    event.target.closest?.(
      'input,textarea,[contenteditable=true],.monaco-editor,.xterm,[role=dialog]'
    )
  )
    return
  event.preventDefault()
  open()
}
onMounted(() => window.addEventListener('keydown', handleShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', handleShortcut))
defineExpose({ open })
</script>
<style scoped>
.workspace-search {
  width: min(520px, 90vw);
  margin: 12vh auto auto;
  padding: 0;
  border: 1px solid var(--gh-border);
  border-radius: 14px;
  color: var(--gh-text-1);
  background: #fff;
  box-shadow: 0 16px 72px #14285825;
  -webkit-app-region: no-drag;
}
.workspace-search::backdrop {
  background: #1428582b;
}
header,
.results button {
  display: flex;
  align-items: center;
  gap: 12px;
}
header {
  padding: 14px 18px;
  border-bottom: 1px solid var(--gh-border);
}
input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  font-size: 15px;
}
header button,
small {
  font: 12px var(--gh-font-mono);
  color: var(--gh-text-3);
}
.results {
  padding: 8px;
  max-height: 55vh;
  overflow: auto;
}
.results button {
  padding: 10px 12px;
  width: 100%;
  text-align: left;
  font-size: 14px;
  border-radius: 6px;
  color: inherit;
}
span {
  flex: 1;
}
small,
span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
small {
  max-width: 42%;
}
.current {
  color: var(--gh-brand) !important;
  background: var(--gh-brand-subtle);
}
p {
  padding: 16px;
  color: var(--gh-text-3);
}
</style>
