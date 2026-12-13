<template>
  <div class="quick-art">
    <div class="desk">
      <header class="desk-header">
        <div>
          <h1>{{ label('title') }}</h1>
          <p aria-live="polite">
            {{
              state.status === 'ready'
                ? t('quickStart.workspace.projects', { count: state.repos.length })
                : label(state.status)
            }}
          </p>
        </div>
        <div class="actions">
          <button type="button" @click="desk.open('/repo')">
            <v-icon icon="mdi-database-outline" />{{ label('manage') }}
          </button>
          <button v-if="current" type="button" class="primary" @click="desk.open('/repo/local')">
            <v-icon icon="mdi-plus" />{{ label('add') }}
          </button>
        </div>
      </header>

      <section class="hero" :aria-busy="busy">
        <div class="hero-copy">
          <header class="quick-art__section-head--light">
            <span aria-hidden="true"
              ><svg width="14" height="14" viewBox="0 0 16 16">
                <path class="qa-route" d="M8 1 15 8 8 15 1 8Z" /></svg
            ></span>
            <h2>{{ current ? label('project') : 'GitHave' }}</h2>
          </header>
          <h3>
            {{
              current?.name ||
              (busy
                ? label(state.status)
                : state.status === 'error'
                  ? label('error')
                  : label('first'))
            }}
          </h3>
          <template v-if="current">
            <p class="metadata">
              <span v-if="current.branch"
                ><v-icon icon="mdi-source-branch" />{{ current.branch }}</span
              >
              <span v-if="state.index" :class="{ ready: state.index === 'indexed' }">{{
                label(state.index)
              }}</span>
            </p>
            <div class="actions">
              <button
                type="button"
                class="primary"
                @click="desk.open(current.path ? '/finder' : '/repo')"
              >
                <v-icon icon="mdi-book-open-page-variant-outline" />{{
                  label(current.path ? 'browse' : 'manage')
                }}<v-icon icon="mdi-arrow-right" />
              </button>
              <button type="button" @click="desk.open('/paperclip')">
                <v-icon icon="mdi-vector-polyline" />{{ label(desk.hasPlan ? 'agent' : 'plan') }}
              </button>
            </div>
          </template>
          <template v-else>
            <p>
              {{ busy || state.status === 'error' ? label('serviceHint') : label('firstHint') }}
            </p>
            <div class="actions">
              <button
                v-if="state.status === 'error'"
                type="button"
                class="primary"
                @click="state.refresh"
              >
                <v-icon icon="mdi-refresh" />{{ label('retry') }}
              </button>
              <button
                v-else-if="!busy"
                type="button"
                class="primary"
                @click="desk.open('/repo/local')"
              >
                <v-icon icon="mdi-plus" />{{ label('add') }}
              </button>
              <button v-else type="button" @click="desk.services">
                <v-icon icon="mdi-tune-variant" />{{ label('toolsButton') }}
              </button>
              <button type="button" @click="desk.guide">
                <v-icon icon="mdi-compass-outline" />{{ label('guide') }}
              </button>
            </div>
          </template>
        </div>
        <WorkspaceIllustration class="cover" :pose="current ? 'read' : 'welcome'">
          <div class="quick-art__brand-core"><img :src="githaveLogo" alt="" /></div>
        </WorkspaceIllustration>
      </section>

      <button
        v-if="desk.error || desk.indexError"
        type="button"
        class="service-note"
        @click="desk.services"
      >
        <v-icon icon="mdi-alert-circle-outline" /><span>{{ desk.error || desk.indexError }}</span
        >{{ label('toolsButton') }}<v-icon icon="mdi-chevron-right" />
      </button>
      <button v-else-if="desk.setupNeeded" type="button" class="service-note" @click="desk.guide">
        <v-icon icon="mdi-information-outline" /><span>{{ label('setupNeeded') }}</span
        >{{ label('setup') }}<v-icon icon="mdi-chevron-right" />
      </button>
      <div class="panels">
        <section class="panel">
          <header>
            <h2>{{ label('open') }}</h2>
            <button type="button" class="link" @click="desk.search">
              <v-icon icon="mdi-magnify" />{{ label('search') }}
            </button>
          </header>
          <div v-if="!desk.pages.length" class="empty">
            <v-icon icon="mdi-tab-search" size="25" />
            <p>{{ label('openHint') }}</p>
          </div>
          <div v-else class="open-pages">
            <button
              v-for="page in desk.pages"
              :key="page.id"
              type="button"
              class="row"
              @click="desk.resume(page.id)"
            >
              <v-icon :icon="page.icon || 'mdi-tab'" /><span
                >{{ page.title }}<small v-if="page.finder">{{ label('read') }}</small></span
              ><v-icon icon="mdi-chevron-right" />
            </button>
          </div>
        </section>
        <section class="panel">
          <header>
            <h2>{{ label('actions') }}</h2>
          </header>
          <button
            v-for="action in actions"
            :key="action.to"
            class="row"
            type="button"
            @click="desk.open(action.to)"
          >
            <v-icon :icon="action.icon" /><span
              >{{ action.name }}<small>{{ action.hint }}</small></span
            ><v-icon icon="mdi-chevron-right" />
          </button>
        </section>
      </div>
      <section v-if="current" class="panel repo-panel">
        <header>
          <h2>{{ label('repoList') }}</h2>
          <button type="button" class="link" @click="desk.guide">
            <v-icon icon="mdi-compass-outline" />{{ label('guide') }}
          </button>
        </header>
        <button
          v-for="repo in visibleRepos"
          :key="repo.id"
          type="button"
          class="row"
          @click="read(repo)"
        >
          <v-icon icon="mdi-folder-outline" />
          <span
            >{{ repo.name }}<small>{{ repo.path ? repo.branch : label('noPath') }}</small></span
          >
          <small v-if="current.id === repo.id" class="selected">{{ label('selected') }}</small>
          <v-icon icon="mdi-chevron-right" />
        </button>
        <button
          v-if="state.repos.length > visibleRepos.length"
          type="button"
          class="link"
          @click="desk.open('/repo')"
        >
          {{ label('more') }}<v-icon icon="mdi-arrow-right" />
        </button>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue'
import { useI18n } from 'vue-i18n'
import githaveLogo from '../assets/banner_v3_low.png'
import WorkspaceIllustration from './workspace/WorkspaceIllustration.vue'
import { workspaceKey } from './workspace/workspace.js'

const desk = inject(workspaceKey)
const { state } = desk
const { t } = useI18n()
const label = (key) => t('quickStart.workspace.' + key)
const busy = computed(() => ['loading', 'waiting'].includes(state.status))
const current = computed(() => (state.status === 'ready' ? state.selected : null))
const actions = computed(() =>
  [
    ['/scan', 'indexHint'],
    ['/module-graphs', 'graphHint'],
    ['/commits/history', 'reviewHint']
  ].map(([path, hint]) => ({ ...desk.tools.find((tool) => tool.to === path), hint: label(hint) }))
)
const visibleRepos = computed(() => state.repos.slice(0, 8))
function read(repo) {
  state.selectedId = repo.id
  desk.open(repo.path ? '/finder' : '/repo', repo)
}
</script>

<style scoped>
.quick-art {
  --qa-ink: #07104f;
  --qa-orange: #ff6137;
  --qa-lilac: #334e9b;
  height: 100%;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  background: white;
  color: var(--gh-text-1);
  font: 14px/1.5 var(--gh-font-sans);
  container-type: inline-size;
}
.desk {
  max-width: 1290px;
  margin: 0 auto;
  padding: clamp(24px, 3.6cqw, 52px) clamp(24px, 4cqw, 56px) 70px;
  display: grid;
  gap: 18px;
  grid-template-columns: minmax(0, 1fr);
}
h1,
h2,
h3,
p {
  margin: 0;
}
h1 {
  font-size: 24px;
  letter-spacing: -0.035em;
}
h2 {
  font-size: 16px;
  font-weight: 650;
}
p,
.row small {
  color: var(--gh-text-3);
  font-size: 13px;
  font-weight: 400;
}
.desk-header,
.actions,
.panel header,
.hero,
.metadata,
.quick-art__section-head--light {
  display: flex;
  align-items: center;
  gap: 10px;
}
.desk-header,
.panel header,
.hero {
  justify-content: space-between;
}
.desk-header {
  flex-wrap: wrap;
  margin-bottom: 5px;
}
.desk-header p {
  margin-top: 4px;
}
button {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
  text-align: left;
  font: 600 13px/1.5 var(--gh-font-sans);
  color: inherit;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}
button:focus-visible {
  outline: 2px solid var(--gh-brand);
  outline-offset: 2px;
}
button :deep(.v-icon),
.metadata :deep(.v-icon) {
  font-size: 17px;
}
.actions {
  flex-wrap: wrap;
}
.actions button {
  background: white;
  border: 1px solid var(--gh-border);
  border-radius: 7px;
  min-height: 39px;
  padding: 8px 14px;
  box-shadow: var(--gh-shadow-sm);
}
.actions button:hover {
  border-color: var(--gh-brand);
}
.actions .primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: white;
}
.actions .primary:hover {
  background: #1e44ae;
}
.hero {
  padding: 16px clamp(22px, 4cqw, 48px);
  border-radius: 12px;
  border: 1px solid #e7dcc2;
  background: var(--art-cream);
  min-height: 235px;
}
.hero-copy {
  padding: 18px 0;
  min-width: 0;
}
.quick-art__section-head--light span {
  color: var(--qa-orange);
  display: flex;
}
.qa-route {
  fill: currentColor;
  stroke: var(--qa-ink);
}
.quick-art__section-head--light h2 {
  color: var(--qa-lilac) !important;
  font: 600 12px/1.3 var(--gh-font-mono);
  letter-spacing: 0.04em;
}
.hero h3 {
  margin: 16px 0 12px;
  font-size: clamp(24px, 2.8cqw, 34px);
  letter-spacing: -0.035em;
  line-height: 1.24;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.hero p {
  max-width: 38em;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.metadata {
  flex-wrap: wrap;
  gap: 18px;
}
.metadata span {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.metadata .ready {
  color: #11654c;
}
.hero .actions {
  margin-top: 20px;
}
.cover {
  width: clamp(215px, 25cqw, 315px);
  flex: none;
}
.quick-art__brand-core {
  animation: qa-brand-reveal 260ms ease-out;
}
@keyframes qa-brand-reveal {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
.panels {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.panel {
  min-width: 0;
  border: 1px solid var(--gh-border);
  border-radius: 12px;
  padding: 14px 22px 10px;
}
.panel header {
  min-height: 42px;
  margin-bottom: 5px;
  flex-wrap: wrap;
  gap: 5px;
}
.link {
  color: var(--gh-brand);
  font-weight: 500;
  min-height: 32px;
  text-align: right;
}
.link:hover {
  text-decoration: underline;
}
.open-pages {
  max-height: 206px;
  overflow-y: auto;
}
.row {
  width: 100%;
  padding: 12px 2px;
  min-height: 64px;
  gap: 13px;
  border-bottom: 1px solid var(--gh-border-subtle);
}
.row:last-child {
  border: 0;
}
.row:hover {
  color: var(--gh-brand);
  background: var(--gh-bg-1);
}
.row:focus-visible {
  outline-offset: -2px;
}
.row span,
.service-note span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row :deep(.v-icon) {
  color: var(--gh-text-3);
}
.row small {
  display: block;
  font-size: 12px;
  margin-top: 2px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.row small.selected {
  color: #14694e;
  background: #ddf7ec;
  border-radius: 5px;
  padding: 2px 8px;
}
.empty {
  display: grid;
  place-items: center;
  align-content: center;
  text-align: center;
  gap: 12px;
  min-height: 174px;
  padding: 12px 10%;
  color: var(--gh-text-3);
}
.service-note {
  color: #83420d;
  background: #fff2e1;
  border-radius: 8px;
  padding: 12px 16px;
  width: 100%;
}
@container (max-width:760px) {
  .panels {
    grid-template-columns: minmax(0, 1fr);
  }
  .cover {
    width: 34%;
  }
  .panel {
    padding-inline: 16px;
  }
  .empty {
    min-height: 100px;
  }
}
@container (max-width:550px) {
  .desk {
    padding: 18px 16px 56px;
    gap: 12px;
  }
  .hero {
    position: relative;
    padding: 14px 18px;
  }
  .cover {
    position: absolute;
    right: 10px;
    top: 6px;
    width: 82px;
  }
  .hero h3 {
    padding-right: 62px;
  }
  .actions button {
    font-size: 12px;
    padding-inline: 10px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .quick-art__brand-core {
    animation: none;
  }
  button {
    transition: none;
  }
}
</style>
