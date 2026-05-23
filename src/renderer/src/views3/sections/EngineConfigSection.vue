<template>
  <section class="engine-section">
    <!-- 折叠态标题 + 摘要 -->
    <div class="engine-section__head">
      <div class="engine-section__title">
        <span class="engine-section__icon">🧬</span>
        <span class="engine-section__name">向量引擎</span>
      </div>

      <div class="engine-section__summary">
        <v-chip size="small" :color="engineChipColor" variant="tonal">
          {{ engineLabel(current.engine) }}
        </v-chip>
        <span class="engine-section__meta">{{ current.dimension }} 维 · {{ current.metric_type }}</span>
        <v-btn
          size="small"
          variant="text"
          :prepend-icon="expanded ? 'mdi-chevron-up' : 'mdi-cog'"
          @click="expanded = !expanded"
        >
          {{ expanded ? '收起' : '配置' }}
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
          切换引擎后，已有的 <code>.gitgo/zvec_collections</code>
          或 faiss 索引将失效，保存后需要对每个仓库重新执行「构建索引」。
          旧文件不会被自动删除。
        </v-alert>

        <!-- engine 单选 -->
        <div class="field-row">
          <label class="field-row__label">引擎类型</label>
          <v-radio-group
            v-model="draft.engine"
            inline
            hide-details
            density="compact"
            :disabled="isRestarting"
          >
            <v-radio label="Faiss (传统 Python HTTP 服务)" value="faiss" />
            <v-radio label="Zvec (新版进程内向量库)" value="zvec" />
          </v-radio-group>
        </div>

        <!-- dimension -->
        <div class="field-row">
          <label class="field-row__label">向量维度</label>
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
            hint="常见: 384 (MiniLM) / 768 (BERT) / 1024 (BGE) / 1536 (OpenAI)"
            persistent-hint
            style="max-width: 220px"
          />
        </div>

        <!-- metric_type -->
        <div class="field-row">
          <label class="field-row__label">距离度量</label>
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
          <label class="field-row__label">Python 路径</label>
          <v-text-field
            v-model="draft.python_path"
            density="compact"
            variant="outlined"
            hide-details="auto"
            placeholder="python3 或绝对路径，留空走系统 PATH"
            :error-messages="errors.python_path"
            :disabled="isRestarting"
            style="max-width: 360px"
          />
        </div>

        <!-- query_threads -->
        <div class="field-row">
          <label class="field-row__label">查询线程</label>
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
            hint="范围 1-32；过高反而抖"
            persistent-hint
            style="max-width: 140px"
          />
        </div>

        <!-- optimize_on_build -->
        <div class="field-row">
          <label class="field-row__label">构建后优化</label>
          <v-switch
            v-model="draft.optimize_on_build"
            color="primary"
            density="compact"
            hide-details
            :disabled="isRestarting"
            :label="draft.optimize_on_build ? '开启（长耗时）' : '关闭'"
          />
        </div>

        <!-- 操作栏 -->
        <div class="engine-section__actions">
          <v-btn
            variant="text"
            :disabled="!isDirty || isRestarting"
            @click="onCancel"
          >
            取消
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
import { useEngineConfig } from '../../composables/useEngineConfig.js'
import { validateConfig, ENGINE_DEFAULTS } from '../../utils/engineDefaults.js'

defineOptions({ name: 'EngineConfigSection' })

const emit = defineEmits(['saved', 'error'])

const { current, draft, isDirty, isRestarting, saveAndRestart, rollback } = useEngineConfig()

const expanded = ref(false)
const errors = reactive({})

const metricItems = [
  { title: 'cosine — 余弦相似度（推荐）', value: 'cosine' },
  { title: 'l2 — 欧氏距离', value: 'l2' },
  { title: 'ip — 内积', value: 'ip' }
]

function engineLabel(e) {
  if (e === 'zvec') return 'Zvec'
  if (e === 'faiss') return 'Faiss'
  return e || ENGINE_DEFAULTS.engine
}

const engineChipColor = computed(() => (current.value.engine === 'zvec' ? 'purple' : 'primary'))

const saveButtonLabel = computed(() => {
  if (!isRestarting.value) return '保存并重启索引服务'
  return '重启中…'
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
