<template>
  <v-dialog
    :model-value="open"
    max-width="650"
    aria-labelledby="plan-check-title"
    @update:model-value="emit('cancel')"
  >
    <section class="check">
      <header>
        <ProjectScout class="dispatch-scout" pose="dispatch" />
        <h2 id="plan-check-title">{{ t('agent.workflow.plan.confirmTitle') }}</h2>
        <p>
          {{ t('agent.workflow.plan.confirmSummary', { repo: repository, count: rows.length }) }}
        </p>
        <strong>{{ t('agent.workflow.graph.dispatch.' + mode) }}</strong>
        <p :class="{ cost: mode === 'coordinator' }">{{ t('agent.workflow.plan.' + mode) }}</p>
      </header>
      <ol>
        <li v-for="row in rows" :key="row.id">
          <details :open="rows.length === 1">
            <summary>
              <strong>{{ row.depth }} · {{ row.data.title }}</strong>
              <span>
                {{ t('agent.runtime.tools.' + row.data.toolId + '.name') }} ·
                {{ t('agent.workflow.context.' + row.data.contextMode) }}
              </span>
            </summary>
            <p>{{ row.data.instruction }}</p>
            <p v-if="row.data.skillRefs.length">
              {{ t('agent.workflow.graph.skillsLabel') }} · {{ row.data.skillRefs.join(', ') }}
            </p>
            <p v-for="item in row.inputs" :key="item.id">
              {{ t('agent.workflow.graph.edgeTypes.' + item.type) }} · {{ item.title }}
            </p>
          </details>
        </li>
      </ol>
      <footer>
        <p>{{ t('agent.workflow.plan.reviewHint') }}</p>
        <div>
          <button type="button" @click="emit('cancel')">{{ t('agent.workflow.plan.back') }}</button>
          <button class="dispatch" type="button" :disabled="!enabled" @click="emit('confirm')">
            {{ t('agent.workflow.plan.confirm.' + mode) }}
          </button>
        </div>
      </footer>
    </section>
  </v-dialog>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import ProjectScout from './components/ProjectScout.vue'

defineProps({
  open: { type: Boolean, default: false },
  enabled: { type: Boolean, default: false },
  repository: { type: String, default: '' },
  mode: { type: String, default: 'manual' },
  rows: { type: Array, default: () => [] }
})
const emit = defineEmits(['cancel', 'confirm'])
const { t } = useI18n()
</script>

<style scoped>
.check {
  display: flex;
  flex-direction: column;
  max-height: 85vh;
  background: var(--gh-bg-1, #fff);
  color: var(--gh-text-1, #142858);
  border-radius: 14px;
  font-size: 14px;
  overflow: auto;
  overflow-wrap: anywhere;
}
header,
footer {
  padding: 18px 22px;
}
h2 {
  font-size: 19px;
}
.dispatch-scout {
  float: right;
  width: 56px;
  margin: 0 0 4px 12px;
}
.cost {
  padding: 8px 12px;
  border-left: 3px solid #dd8528;
  border-radius: 3px 7px 7px 3px;
  background: color-mix(in srgb, #f5ac30 12%, transparent);
}
p,
summary span {
  margin: 6px 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--gh-text-2, #455579);
  white-space: pre-wrap;
}
ol {
  min-height: 95px;
  padding: 0 22px;
  list-style: none;
  overflow: auto;
  background: var(--gh-bg-0, #f6f8fc);
}
li {
  padding: 12px 0;
}
li + li {
  border-top: 1px solid var(--gh-border-subtle, #d8dfef);
}
summary,
button {
  cursor: pointer;
}
summary:focus-visible,
button:focus-visible {
  outline: 2px solid var(--gh-text-1, #142858);
  outline-offset: 3px;
}
summary span {
  display: block;
  margin: 2px 0 0 18px;
}
footer div {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 12px;
}
button {
  padding: 8px 14px;
  border: 1px solid var(--gh-border-subtle, #d8dfef);
  border-radius: 7px;
  color: inherit;
}
.dispatch {
  background: #2451c6;
  color: #fff;
  border-color: transparent;
}
.dispatch:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
