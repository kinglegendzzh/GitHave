<template>
  <section class="engine-section">
    <!-- 折叠态标题 + 摘要 -->
    <div class="engine-section__head">
      <div class="engine-section__title">
        <span class="engine-section__icon">🧬</span>
        <span class="engine-section__name">{{ $t('subviews.engineConfig.name') }}</span>
      </div>

      <div class="engine-section__summary">
        <v-chip size="small" :color="engineChipColor" variant="tonal">
          {{ engineLabel(current.engine) }}
        </v-chip>
        <span class="engine-section__meta">{{ $t('subviews.engineConfig.metaSuffix', { dim: current.dimension, metric: current.metric_type }) }}</span>
        <v-btn
          size="small"
          variant="text"
          :prepend-icon="expanded ? 'mdi-chevron-up' : 'mdi-cog'"
          @click="expanded = !expanded"
        >
          {{ expanded ? $t('subviews.engineConfig.collapse') : $t('subviews.engineConfig.expand') }}
        </v-btn>
      </div>
    </div>

    <!-- 展开态：表单 -->
    <v-expand-transition>
      <div v-if="expanded" class="engine-section__body">
        <!-- 红横幅：切换引擎警告 -->
        <v-alert
          v-if="isDirty && draft.engine !== current.engine"
          type="warning"
          variant="tonal"
          density="compact"
          class="mb-4"
        >
          {{ $t('subviews.engineConfig.warnSwitch') }}
        </v-alert>

        <!-- engine 单选 -->
        <div class="field-row">
          <label class="field-row__label">{{ $t('subviews.engineConfig.engineType') }}</label>
          <v-radio-group
            v-model="draft.engine"
            inline
            hide-details
            density="compact"
            :disabled="isRestarting"
          >
            <v-radio :label="$t('subviews.engineConfig.engineFaiss')" value="faiss" />
            <v-radio :label="$t('subviews.engineConfig.engineZvec')" value="zvec" />
          </v-radio-group>
        </div>

        <!-- dimension -->
        <div class="field-row">
          <label class="field-row__label">{{ $t('subviews.engineConfig.dimension') }}</label>
          <v-text-field
            v-model.number="draft.dimension"
            type="number"
            density="compact"
            variant="outlined"
            hide-details="auto"
            :min="1"
            :max="8192"
            :error-messages="errors.dimension"
            :disabled="isRestarting"
            :hint="$t('subviews.engineConfig.dimensionHint')"
            persistent-hint
            style="max-width: 220px"
          />
        </div>

        <!-- metric_type -->
        <div class="field-row">
          <label class="field-row__label">{{ $t('subviews.engineConfig.metric') }}</label>
          <v-select
            v-model="draft.metric_type"
            :items="metricItems"
            density="compact"
            variant="outlined"
            hide-details="auto"
            :error-messages="errors.metric_type"
            :disabled="isRestarting"
            style="max-width: 200px"
          />
        </div>

        <!-- python_path -->
        <div class="field-row">
          <label class="field-row__label">{{ $t('subviews.engineConfig.pythonPath') }}</label>
          <v-text-field
            v-model="draft.python_path"
            density="compact"
            variant="outlined"
            hide-details="auto"
            :placeholder="$t('subviews.engineConfig.pythonPlaceholder')"
            :error-messages="errors.python_path"
            :disabled="isRestarting"
            style="max-width: 360px"
          />
        </div>

        <!-- query_threads -->
        <div class="field-row">
          <label class="field-row__label">{{ $t('subviews.engineConfig.queryThreads') }}</label>
          <v-text-field
            v-model.number="draft.query_threads"
            type="number"
            density="compact"
            variant="outlined"
            hide-details="auto"
            :min="1"
            :max="32"
            :error-messages="errors.query_threads"
            :disabled="isRestarting"
            :hint="$t('subviews.engineConfig.queryThreadsHint')"
            persistent-hint
            style="max-width: 140px"
          />
        </div>

        <!-- optimize_on_build -->
        <div class="field-row">
          <label class="field-row__label">{{ $t('subviews.engineConfig.optimizeOnBuild') }}</label>
          <v-switch
            v-model="draft.optimize_on_build"
            color="primary"
            density="compact"
            hide-details
            :disabled="isRestarting"
            :label="draft.optimize_on_build ? $t('subviews.engineConfig.optimizeOn') : $t('subviews.engineConfig.optimizeOff')"
          />
        </div>

        <!-- 操作栏 -->
        <div class="engine-section__actions">
          <v-btn
            variant="text"
            :disabled="!isDirty || isRestarting"
            @click="onCancel"
          >
            {{ $t('subviews.engineConfig.cancel') }}
          </v-btn>
          <v-btn
            color="primary"
            variant="elevated"
            :loading="isRestarting"
            :disabled="!isDirty || isRestarting"
            @click="onSave"
          >
            {{ saveButtonLabel }}
          </v-btn>
        </div>
      </div>
    </v-expand-transition>
  </section>
</template>

<script setup>
import { computed, ref, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEngineConfig } from '../../composables/useEngineConfig.js'

const { t } = useI18n()
import { validateConfig, ENGINE_DEFAULTS } from '../../utils/engineDefaults.js'

defineOptions({ name: 'EngineConfigSection' })

const emit = defineEmits(['saved', 'error'])

const { current, draft, isDirty, isRestarting, saveAndRestart, rollback } = useEngineConfig()

const expanded = ref(false)
const errors = reactive({})

const metricItems = computed(() => [
  { title: t('subviews.engineConfig.metricCosine'), value: 'cosine' },
  { title: t('subviews.engineConfig.metricL2'),     value: 'l2' },
  { title: t('subviews.engineConfig.metricIp'),     value: 'ip' }
])

function engineLabel(e) {
  if (e === 'zvec') return 'Zvec'
  if (e === 'faiss') return 'Faiss'
  return e || ENGINE_DEFAULTS.engine
}

const engineChipColor = computed(() => (current.value.engine === 'zvec' ? 'purple' : 'primary'))

const saveButtonLabel = computed(() => {
  if (!isRestarting.value) return t('subviews.engineConfig.saveBtn')
  return t('subviews.engineConfig.restarting')
})

function onCancel() {
  rollback()
  for (const k of Object.keys(errors)) delete errors[k]
}

async function onSave() {
  // 客户端先校验，给即时反馈
  const v = validateConfig(draft.value)
  for (const k of Object.keys(errors)) delete errors[k]
  if (!v.ok) {
    Object.assign(errors, v.errors)
    return
  }

  const result = await saveAndRestart()
  if (result.ok) {
    emit('saved', { engine: current.value.engine })
  } else {
    emit('error', result)
  }
}
</script>

<style scoped>
.engine-section {
  border-radius: 8px;
  padding: 16px;
  background: var(--gh-bg-1, #f9fafb);
  border: 1px solid var(--gh-border, #e5e7eb);
  margin-bottom: 16px;
}

.engine-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.engine-section__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 15px;
}

.engine-section__icon {
  font-size: 18px;
}

.engine-section__summary {
  display: flex;
  align-items: center;
  gap: 8px;
}

.engine-section__meta {
  font-size: 12px;
  color: var(--gh-text-3, #6b7280);
}

.engine-section__body {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px dashed var(--gh-border, #e5e7eb);
}

.field-row {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 12px;
}

.field-row__label {
  flex: 0 0 96px;
  font-size: 13px;
  color: var(--gh-text-2, #374151);
}

.engine-section__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
