<template>
  <v-dialog
    :model-value="true"
    max-width="830"
    aria-labelledby="comparison-title"
    @update:model-value="emit('close')"
  >
    <section class="comparison">
      <header>
        <ProjectScout pose="compare" class="scout" />
        <div>
          <p>
            {{ repository }} · v{{ comparison.draft.revision }} → v{{ comparison.latest.revision }}
          </p>
          <h2 id="comparison-title">{{ label('title') }}</h2>
        </div>
        <button class="close" type="button" :aria-label="label('back')" @click="emit('close')">
          <v-icon>mdi-close</v-icon>
        </button>
      </header>

      <div class="instructions">
        <p>{{ label(comparison.changes.length ? 'hint' : 'same') }}</p>
        <button
          v-if="comparison.changes.length"
          type="button"
          class="all-saved"
          @click="selectSaved"
        >
          {{ label('onlySaved') }}
        </button>
      </div>
      <div
        v-if="comparison.changes.length"
        class="changes"
        tabindex="0"
        :aria-label="label('title')"
        role="region"
      >
        <fieldset v-for="(row, index) in comparison.changes" :key="row.key" class="difference">
          <legend>
            <span>{{ index + 1 }} · {{ label(row.kind) }}</span>
            <span v-if="!row.suggested" class="conflict-tag">{{ label('both') }}</span>
          </legend>
          <div class="versions">
            <article
              v-for="source in sources"
              :key="source"
              :class="{ chosen: (choices[row.key] ?? row.suggested) === source }"
            >
              <label>
                <input
                  type="radio"
                  :name="'change-' + index"
                  :value="source"
                  :checked="(choices[row.key] ?? row.suggested) === source"
                  @change="choices[row.key] = source"
                />
                <span>{{ label(source) }}</span>
                <strong v-if="!row[source]" class="absent">{{
                  label(row.base ? 'remove' : 'omit')
                }}</strong>
                <strong v-else-if="row.kind === 'policy'">
                  {{ t('agent.workflow.graph.dispatch.' + row[source]) }}
                </strong>
                <strong v-else-if="row.kind === 'edge'">
                  {{ edgeSummary(row[source], source) }}
                </strong>
                <template v-else>
                  <strong>{{ row[source].title }}</strong>
                  <small>{{ nodeSummary(row[source]) }}</small>
                  <small v-if="row[source].skillRefs.length">
                    {{ t('agent.workflow.graph.skillsLabel') }} ·
                    {{ row[source].skillRefs.join(', ') }}
                  </small>
                  <small v-if="moved(row)">
                    {{
                      label('location', {
                        x: row[source].position.x,
                        y: row[source].position.y
                      })
                    }}
                  </small>
                </template>
              </label>
              <details
                v-if="row.kind === 'node' && row[source]"
                :open="!row.suggested || row.draft?.title === row.latest?.title"
              >
                <summary>{{ label('instructions') }}</summary>
                <p>{{ row[source].instruction }}</p>
              </details>
            </article>
          </div>
        </fieldset>
      </div>

      <footer>
        <p role="status" :class="{ warning: result.blocker }">
          {{
            result.blocker
              ? label(result.blocker, { count: result.count })
              : label('ready', {
                  tasks: result.graph.nodes.length,
                  links: result.graph.edges.length
                })
          }}
        </p>
        <div>
          <button type="button" class="back" @click="emit('close')">{{ label('back') }}</button>
          <button type="button" class="apply" :disabled="!!result.blocker" @click="apply">
            {{ label(!result.blocker && !result.changed ? 'load' : 'apply') }}
          </button>
        </div>
      </footer>
    </section>
  </v-dialog>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { useI18n } from 'vue-i18n'

import { combinePlans } from '../utils/planComparison.js'
import ProjectScout from './components/ProjectScout.vue'

const props = defineProps({
  comparison: { type: Object, required: true },
  repository: { type: String, default: '' }
})
const emit = defineEmits(['close', 'apply'])
const { t } = useI18n()
const sources = ['draft', 'latest']
const choices = reactive({})
const result = computed(() => combinePlans(props.comparison, choices))
const titles = computed(() =>
  Object.fromEntries(
    sources.map((side) => [
      side,
      new Map(props.comparison[side].nodes.map((node) => [node.nodeId, node.title]))
    ])
  )
)
function label(key, params = {}) {
  return t('agent.workflow.plan.compare.' + key, params)
}
function edgeSummary(edge, side) {
  const title = (id) => titles.value[side].get(id) ?? label('missing')
  return (
    title(edge.sourceNodeId) +
    ' → ' +
    title(edge.targetNodeId) +
    ' · ' +
    t('agent.workflow.graph.edgeTypes.' + edge.type)
  )
}
function moved({ draft, latest }) {
  return (
    draft &&
    latest &&
    (draft.position.x !== latest.position.x || draft.position.y !== latest.position.y)
  )
}
function nodeSummary(node) {
  return [
    node.stage,
    t('agent.workflow.graph.nodeTypes.' + node.nodeType),
    t('agent.runtime.tools.' + node.toolId + '.name'),
    t('agent.workflow.context.' + node.contextMode)
  ].join(' · ')
}
function selectSaved() {
  for (const row of props.comparison.changes) choices[row.key] = 'latest'
}
function apply() {
  if (!result.value.blocker) emit('apply', result.value)
}
</script>

<style scoped>
.comparison {
  color-scheme: light dark;
  --text: light-dark(#142858, #ecf1fd);
  --muted: light-dark(#4d6080, #b9c8df);
  --action: light-dark(#204ebc, #a9c4ff);
  --line: light-dark(#dce4ef, #38485f);
  --paper: light-dark(#fff, #151e2d);
  --warm: light-dark(#8d4b09, #f6c583);
  display: flex;
  flex-direction: column;
  max-height: min(88vh, 900px);
  color: var(--text);
  background: var(--paper);
  border-radius: 16px;
  overflow: auto;
  font-size: 14px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.v-theme--dark .comparison,
[data-theme='dark'] .comparison {
  color-scheme: dark;
}
header,
.instructions,
footer,
footer div {
  display: flex;
  align-items: center;
  gap: 12px;
}
header {
  padding: 18px 24px 7px;
}
.comparison .scout {
  width: 54px;
}
h2 {
  font-size: 20px;
  line-height: 1.35;
  margin: 2px 0;
}
p {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
button,
input,
label,
summary {
  cursor: pointer;
}
button {
  padding: 9px 14px;
  font: inherit;
  color: inherit;
  white-space: nowrap;
  background: transparent;
  border: 1px solid var(--line);
  border-radius: 8px;
  font-weight: 600;
}
button:hover {
  background: color-mix(in srgb, var(--action) 7%, transparent);
}
button:focus-visible,
input:focus-visible,
summary:focus-visible,
.changes:focus-visible {
  outline: 2px solid var(--action);
  outline-offset: 2px;
}
.close {
  margin-left: auto;
  padding: 6px;
  border: 0;
}
.instructions {
  padding: 4px 24px 14px;
  justify-content: space-between;
}
.all-saved {
  font-size: 13px;
  border: 0;
  padding: 6px;
  color: var(--action);
}
.changes {
  padding: 0 24px;
  overflow: auto;
  min-height: 155px;
  background: light-dark(#f6f8fc, #101824);
  border-block: 1px solid var(--line);
  overscroll-behavior: contain;
}
.difference {
  border: 0;
  padding: 0 0 18px;
  margin: 0;
  min-width: 0;
}
legend {
  padding: 16px 0 9px;
  font-weight: 650;
  font-size: 13px;
}
.conflict-tag,
.warning {
  color: var(--warm);
}
.conflict-tag {
  margin-left: 12px;
}
.versions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
article {
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--paper);
  min-width: 0;
}
article.chosen {
  border-color: var(--action);
  background: color-mix(in srgb, var(--action) 5%, var(--paper));
}
label {
  display: block;
  padding: 12px 14px;
  min-height: 74px;
}
input {
  accent-color: #2451c6;
  vertical-align: middle;
  margin-right: 7px;
  width: 15px;
  height: 15px;
}
label span {
  color: var(--muted);
  font-size: 13px;
}
.chosen label span {
  color: var(--action);
  font-weight: 650;
}
strong,
small {
  display: block;
  margin-top: 5px;
}
small,
.absent {
  color: var(--muted);
  font-size: 12px;
  font-weight: 450;
}
details {
  margin: 0 14px 13px;
  font-size: 13px;
}
summary {
  color: var(--action);
}
details p {
  margin-top: 7px;
  white-space: pre-wrap;
  max-height: 11em;
  overflow: auto;
}
footer {
  padding: 16px 24px;
  justify-content: space-between;
}
.apply {
  background: #2451c6;
  color: white;
  border-color: transparent;
}
.apply:hover {
  background: #193e99;
}
.apply:disabled {
  background: var(--line);
  color: var(--muted);
  cursor: not-allowed;
}
@media (max-width: 700px) {
  .versions {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  header,
  footer,
  .instructions,
  .changes {
    padding-inline: 14px;
  }
  footer,
  .instructions {
    align-items: stretch;
    gap: 7px;
    flex-direction: column;
  }
  .all-saved {
    align-self: flex-start;
  }
  footer div {
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
  }
  button {
    padding: 8px 10px;
    font-size: 13px;
  }
  .comparison .scout {
    width: 40px;
  }
  h2 {
    font-size: 17px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  article {
    transition:
      border-color 0.16s ease,
      background-color 0.16s ease;
  }
}
</style>
