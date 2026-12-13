<template>
  <nav class="workspace-nav no-drag-region" :aria-label="label('nav')">
    <div class="rail">
      <button
        type="button"
        class="brand"
        :aria-label="label('title')"
        :title="label('title')"
        @click="desk.open('/start')"
      >
        <img :src="logo" alt="GitHave" />
      </button>
      <div class="rail-list">
        <button
          v-for="item in railItems"
          :key="item.to"
          type="button"
          :aria-label="item.name"
          :title="item.name"
          :aria-current="isCurrent(item) ? 'page' : undefined"
          @click="desk.open(item.to)"
        >
          <v-icon :icon="item.icon" size="20" />
        </button>
      </div>
      <button
        type="button"
        :aria-label="label('guide')"
        :title="label('guide')"
        @click="desk.guide"
      >
        <v-icon icon="mdi-help-circle-outline" size="20" />
      </button>
      <slot />
    </div>
    <div v-if="expanded" class="sidebar">
      <button
        type="button"
        class="repo-switch"
        :title="label('choose')"
        @click="emit('search', true)"
      >
        <v-icon icon="mdi-folder-search-outline" size="19" />
        <span
          >{{ desk.state.selected?.name || label('choose')
          }}<small v-if="desk.state.selected?.branch">{{ desk.state.selected.branch }}</small></span
        >
        <v-icon icon="mdi-unfold-more-horizontal" size="16" />
      </button>
      <section v-for="group in groups" :key="group.name">
        <h2>{{ group.name }}</h2>
        <button
          v-for="item in group.items"
          :key="item.to"
          type="button"
          :title="item.name"
          :aria-current="isCurrent(item) ? 'page' : undefined"
          @click="desk.open(item.to)"
        >
          <v-icon :icon="item.icon" size="17" /><span>{{ item.name }}</span>
        </button>
      </section>
    </div>
  </nav>
</template>

<script setup>
import { computed, inject } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { workspaceKey } from './workspace.js'
import logo from '../../assets/banner_v3_low.png'

defineProps({ expanded: { type: Boolean, default: false } })
const emit = defineEmits(['search'])
const desk = inject(workspaceKey)
const route = useRoute()
const { t } = useI18n()
const label = (key) => t('quickStart.workspace.' + key)
const groups = computed(() =>
  [
    ['area', ['/start', '/paperclip']],
    ['tools', ['/finder', '/module-graphs', '/space', '/search']],
    ['review', ['/commits/history', '/report']],
    ['settings', ['/repo', '/scan', '/model', '/agent-runtimes', '/agent', '/sender']]
  ].map(([name, paths]) => ({
    name: label(name),
    items: paths.map((path) => desk.tools.find((item) => item.to === path)).filter(Boolean)
  }))
)
const railItems = computed(() =>
  ['/start', '/finder', '/search', '/paperclip', '/commits/history', '/repo', '/scan', '/model']
    .map((path) => desk.tools.find((item) => item.to === path))
    .filter(Boolean)
)
const isCurrent = (item) => route.path === item.to || route.path.startsWith(item.to + '/')
</script>

<style scoped>
.workspace-nav {
  display: flex;
  height: 100%;
  color: var(--gh-text-1);
  font-family: var(--gh-font-sans);
  -webkit-app-region: no-drag;
}
button {
  color: inherit;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  width: 100%;
  padding: 0 10px;
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  border-radius: 7px;
  cursor: pointer;
  transition:
    color 0.15s,
    background 0.15s;
}
button span,
small {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
button:hover {
  background: var(--gh-bg-2);
}
button[aria-current] {
  color: var(--gh-brand);
  background: var(--gh-brand-subtle);
  font-weight: 650;
}
.rail {
  display: flex;
  flex: 0 0 56px;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 13px 0 10px;
  background: #f8fafd;
  border-right: 1px solid var(--gh-border);
}
.rail-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 3px;
}
.rail button,
.rail :deep(.rail-button) {
  width: 38px;
  min-height: 38px;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 10px;
}
.brand {
  margin-bottom: 7px;
}
.brand img {
  width: 34px;
  border-radius: 9px;
  background: var(--art-cream);
}
.sidebar {
  flex: 1;
  min-width: 0;
  overflow: auto;
  background: #f5f8fd;
  padding: 18px 12px;
}
.sidebar .repo-switch {
  min-height: 54px;
  padding-block: 8px;
  background: #fff;
  border: 1px solid var(--gh-border);
  font-weight: 650;
}
.sidebar .repo-switch:hover {
  border-color: var(--gh-brand);
}
.repo-switch span {
  flex: 1;
}
.repo-switch small {
  font: 11px var(--gh-font-mono);
  color: var(--gh-text-3);
  margin-top: 2px;
}
.sidebar h2 {
  font-size: 11px;
  line-height: 1.5;
  font-weight: 500;
  margin: 19px 10px 6px;
  color: var(--gh-text-3) !important;
}
@media (prefers-reduced-motion: reduce) {
  button {
    transition: none;
  }
}
</style>
