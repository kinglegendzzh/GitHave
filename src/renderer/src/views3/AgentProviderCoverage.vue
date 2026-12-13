<template>
  <section class="coverage" aria-labelledby="coverage-title">
    <header>
      <div>
        <h2 id="coverage-title">{{ t('agent.runtime.coverage.title') }}</h2>
        <p>{{ t('agent.runtime.coverage.hint') }}</p>
      </div>
      <button type="button" @click="router.push('/model')">
        {{ t('agent.runtime.coverage.configure')
        }}<i class="mdi mdi-arrow-right" aria-hidden="true"></i>
      </button>
    </header>
    <ul class="tools">
      <li
        v-for="tool in tools"
        :key="tool.toolId"
        :class="{ available: tool.governedAdapter && tool.ready }"
      >
        <strong>{{ t('agent.runtime.tools.' + tool.toolId + '.name') }}</strong>
        <span>{{ t('agent.runtime.coverage.status.' + assignment(tool)) }}</span>
      </li>
    </ul>
    <div class="models">
      <div>
        <label for="preset-provider">{{ t('agent.runtime.coverage.presets') }}</label>
        <select id="preset-provider" v-model="provider">
          <option v-for="key in Object.keys(cloudProviders)" :key="key" :value="key">
            {{
              locale === 'zh-CN'
                ? cloudProviders[key].name
                : englishNames[key] || cloudProviders[key].name
            }}
          </option>
        </select>
      </div>
      <div class="catalog">
        <strong>{{ t('agent.runtime.coverage.cloud') }}</strong>
        <p>{{ cloudProviders[provider].models.join(' · ') }}</p>
        <template v-if="embeddingProviders[provider]">
          <strong>{{ t('agent.runtime.coverage.embedding') }}</strong>
          <p>{{ embeddingProviders[provider].models.join(' · ') }}</p>
        </template>
      </div>
    </div>
    <div class="local">
      <button type="button" :disabled="loading" @click="readLocalModels">
        {{ t(loading ? 'agent.runtime.coverage.reading' : 'agent.runtime.coverage.read') }}
      </button>
      <p role="status">{{ localMessage }}</p>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { cloudProviders, embeddingProviders } from '../service/modelProviderPresets.js'
import { localModelNames } from '../utils/agentProviderCoverage.js'

defineProps({ tools: { type: Array, default: () => [] } })
const { t, locale } = useI18n()
const router = useRouter()
const provider = ref('githave')
const englishNames = {
  siliconflow: 'SiliconFlow',
  qwen: 'Alibaba Cloud Model Studio',
  doubao: 'Volcengine Doubao',
  moonshot: 'Moonshot Kimi',
  zhipu: 'Zhipu AI'
}
const loading = ref(false)
const names = ref(undefined)
const localMessage = computed(() => {
  if (names.value === undefined) return t('agent.runtime.coverage.localHint')
  if (names.value === null) return t('agent.runtime.coverage.failed')
  return names.value.length ? names.value.join(' · ') : t('agent.runtime.coverage.noModels')
})

function assignment(tool) {
  if (tool.platformAvailability === 'unsupported') return 'unsupported'
  if (tool.category === 'agent_harness') return 'standalone'
  if (!tool.governedAdapter) return 'unconnected'
  return tool.ready ? 'available' : 'setup'
}

async function readLocalModels() {
  if (loading.value) return
  loading.value = true
  try {
    names.value = localModelNames(await window.electron.listModels())
  } catch {
    names.value = null
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.coverage {
  padding: 20px;
  margin: 24px 0;
  color: var(--rt-text);
  background: var(--rt-surface);
  border: 1px solid var(--rt-border);
  border-radius: 12px;
}
header,
.local {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
h2 {
  font-size: 19px;
  margin: 0 0 5px;
}
p,
.tools span {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--rt-muted);
  overflow-wrap: anywhere;
}
button,
select {
  flex: none;
  padding: 8px 12px;
  font: inherit;
  font-size: 13px;
  color: inherit;
  background: var(--rt-surface);
  border: 1px solid var(--rt-border);
  border-radius: 8px;
  cursor: pointer;
}
button:hover {
  background: var(--rt-primary-soft);
}
select {
  display: block;
  width: 100%;
  margin-top: 5px;
  appearance: auto;
}
button:focus-visible,
select:focus-visible {
  outline: 2px solid var(--rt-primary);
  outline-offset: 2px;
}
.tools {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(152px, 100%), 1fr));
  gap: 10px;
  padding: 0;
  list-style: none;
  margin: 16px 0;
}
.tools li {
  display: grid;
  align-content: start;
  gap: 4px;
  padding: 10px;
  border-radius: 8px;
  background: var(--rt-background);
}
.tools .available {
  background: var(--rt-primary-soft);
}
strong,
label {
  font-weight: 600;
  font-size: 14px;
}
.models {
  display: grid;
  grid-template-columns: minmax(180px, 24%) minmax(0, 1fr);
  gap: 20px;
}
.models,
.local {
  padding-top: 14px;
  margin-top: 14px;
  border-top: 1px solid var(--rt-border);
}
.local {
  justify-content: flex-start;
}
.catalog strong {
  display: block;
}
.catalog p + strong {
  margin-top: 6px;
}
@media (max-width: 720px) {
  .models {
    grid-template-columns: minmax(0, 1fr);
  }
  header,
  .local {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
