<template>
  <section class="project-memory" :aria-label="text.title">
    <h3>
      <button
        class="disclosure"
        type="button"
        :aria-expanded="expanded"
        :aria-controls="panelId"
        @click="toggle"
      >
        <ProjectScout class="memory-scout" />
        <span class="label">{{ text.title }}</span>
        <small>DeepMemory</small>
        <span v-if="records.length" class="count">{{ records.length }}</span>
        <v-icon size="18" aria-hidden="true">{{
          expanded ? 'mdi-chevron-up' : 'mdi-chevron-down'
        }}</v-icon>
      </button>
    </h3>

    <div v-show="expanded" :id="panelId" class="memory-body">
      <p v-if="!repoId">{{ text.needRepository }}</p>
      <template v-else>
        <div class="source">
          <div>
            <p>{{ text.source }}</p>
            <code dir="ltr">{{ objectId }}</code>
          </div>
          <button
            class="pick"
            type="button"
            :disabled="disabled || loading || !importRecords"
            @click="chooseFile"
          >
            <v-icon size="16" aria-hidden="true">mdi-folder-open-outline</v-icon>
            {{ loading ? text.loading : records.length ? text.change : text.choose }}
          </button>
        </div>
        <p role="status" aria-atomic="true" :class="{ error: failed }">{{ notice }}</p>

        <template v-if="records.length">
          <div class="guidance">
            <p :id="panelId + '-hint'">
              {{ goal.trim() ? text.sharing : text.needGoal }}
            </p>
            <button class="link" type="button" :disabled="loading" @click="clearPreview">
              {{ text.clear }}
            </button>
          </div>
          <ul :aria-busy="loading">
            <li v-for="{ record, added, restricted, tooLong } in rows" :key="record.id">
              <div class="metadata">
                <span>{{ text.states[record.state] }}</span>
                <span v-if="record.confidence !== null">
                  {{ text.confidence }} {{ Math.round(record.confidence * 100) }}%
                </span>
              </div>
              <p class="claim" dir="auto">{{ record.claim }}</p>
              <p v-if="restricted" class="restriction">{{ text.restricted }}</p>
              <p v-else-if="added" class="added">
                <v-icon size="15" aria-hidden="true">mdi-check</v-icon>{{ text.added }}
              </p>
              <p v-else-if="tooLong">{{ text.tooLong }}</p>
              <button
                v-else
                type="button"
                class="link"
                :aria-describedby="panelId + '-hint'"
                :disabled="disabled || loading || !goal.trim()"
                @click="select(record)"
              >
                <v-icon size="16" aria-hidden="true">mdi-plus</v-icon>{{ text.add }}
              </button>
            </li>
          </ul>
        </template>
      </template>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onDeactivated, shallowRef, useId, watch } from 'vue'
import ProjectScout from './ProjectScout.vue'

const props = defineProps({
  repoId: { type: String, default: '' },
  locale: { type: String, default: 'zh-CN' },
  goal: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  importRecords: { type: Function, default: null }
})
const emit = defineEmits(['select'])

const zh = {
  title: '项目记忆',
  needRepository: '请先选择仓库，再从 DeepMemory 导入记录。',
  source: '选择 DeepMemory 导出的 JSONL 或召回结果 JSON。仅预览匹配此对象的记录。',
  choose: '选择文件',
  change: '更换文件',
  loading: '正在读取…',
  empty: '没有找到匹配当前项目的记录。',
  cancelled: '已取消选择。',
  invalid: '请核对文件格式和项目对象 ID，再重新选择。',
  unavailable: '暂时无法读取项目记忆，请稍后重试。',
  ready: (n) => '已在本地读取 ' + n + ' 条记录。',
  needGoal: '先填写目标，再选择参考记录。派工时 Agent 会看到加入目标的内容。',
  sharing: '加入前请核对内容。派工时 Agent 会看到加入目标的记录。',
  clear: '清空预览',
  confidence: '置信度',
  restricted: '仅供本地预览。请先在 DeepMemory 处理此记录。',
  tooLong: '剩余字数不足，请先缩短目标。',
  add: '加入目标',
  added: '已加入目标',
  states: {
    private_hint: '私有提示',
    local_hypothesis: '本地假设',
    contested: '存在争议',
    provisional_consensus: '初步共识',
    canonical: '已确认',
    unknown: '状态未知'
  }
}
const en = {
  title: 'Project memory',
  needRepository: 'Choose a repository before importing DeepMemory records.',
  source:
    'Choose a DeepMemory JSONL export or a JSON recall result. Only this object is previewed.',
  choose: 'Choose file',
  change: 'Change file',
  loading: 'Reading…',
  empty: 'No records matched this project.',
  cancelled: 'File selection cancelled.',
  invalid: 'Check the file format and project object ID, then choose the file again.',
  unavailable: 'Project memory is unavailable. Try again later.',
  ready: (n) => (n === 1 ? '1 record loaded locally.' : n + ' records loaded locally.'),
  needGoal:
    'Write a goal first. The agent will see any references you add when you assign the task.',
  sharing:
    'Review each reference before adding it. The agent will see it when you assign the task.',
  clear: 'Clear preview',
  confidence: 'Confidence',
  restricted: 'Local preview only. Review this record in DeepMemory first.',
  tooLong: 'Shorten the goal to make room for this reference.',
  add: 'Add to goal',
  added: 'Added to goal',
  states: {
    private_hint: 'Private hint',
    local_hypothesis: 'Local hypothesis',
    contested: 'Contested',
    provisional_consensus: 'Provisional consensus',
    canonical: 'Canonical',
    unknown: 'Unknown status'
  }
}
const panelId = useId()
const expanded = shallowRef(false)
const records = shallowRef([])
const status = shallowRef('')
let requestId = 0
let selecting = false
const text = computed(() => (props.locale.startsWith('zh') ? zh : en))
const objectId = computed(() => 'githave:repo:' + props.repoId)
const loading = computed(() => status.value === 'loading')
const failed = computed(() => status.value === 'invalid' || status.value === 'unavailable')
const notice = computed(() => {
  if (!props.importRecords) return text.value.unavailable
  if (status.value === 'ok') return text.value.ready(records.value.length)
  return text.value[status.value] || ''
})
const eligible = new Set(['local_hypothesis', 'provisional_consensus', 'canonical'])
const rows = computed(() => {
  const remaining = 16_384 - props.goal.length - 120
  return records.value.map((record) => ({
    record,
    restricted: !eligible.has(record.state),
    added: props.goal.includes(record.claim),
    tooLong: record.claim.length > remaining
  }))
})

function clearPreview() {
  requestId++
  records.value = []
  status.value = ''
}

function reset() {
  clearPreview()
  expanded.value = false
}

function toggle() {
  expanded.value = !expanded.value
  if (!expanded.value && loading.value) {
    requestId++
    status.value = records.value.length ? 'ok' : ''
  }
}

function projectRecords(items) {
  const seen = new Set()
  const preview = []
  for (const item of items) {
    if (typeof item?.id !== 'string' || !item.id || seen.has(item.id)) continue
    const claim = typeof item.claim === 'string' ? item.claim.replace(/\s+/gu, ' ').trim() : ''
    if (!claim) continue
    seen.add(item.id)
    const score = item.confidence
    preview.push({
      id: item.id,
      claim,
      confidence: Number.isFinite(score) && score >= 0 && score <= 1 ? score : null,
      state:
        typeof item.state === 'string' && Object.hasOwn(zh.states, item.state)
          ? item.state
          : 'unknown'
    })
  }
  return preview
}

async function chooseFile() {
  if (!expanded.value || !props.repoId || props.disabled || loading.value || !props.importRecords)
    return
  const ticket = ++requestId
  const repoId = props.repoId
  status.value = 'loading'
  try {
    const result = await props.importRecords({ repoId })
    if (ticket !== requestId || repoId !== props.repoId) return
    if (result?.status === 'cancelled') {
      status.value = 'cancelled'
      return
    }
    records.value = []
    if (result?.status !== 'ok') {
      status.value = ['invalid', 'empty'].includes(result?.status) ? result.status : 'unavailable'
      return
    }
    if (
      (result.objectId !== undefined && result.objectId !== objectId.value) ||
      !Array.isArray(result.records)
    ) {
      status.value = 'invalid'
      return
    }
    records.value = projectRecords(result.records)
    status.value = records.value.length ? 'ok' : 'empty'
  } catch {
    if (ticket !== requestId) return
    records.value = []
    status.value = 'unavailable'
  }
}

function select(record) {
  const row = rows.value.find((entry) => entry.record === record)
  if (!expanded.value || props.disabled || loading.value || !props.repoId || !props.goal.trim())
    return
  if (selecting || !row || row.added || row.restricted || row.tooLong) return
  selecting = true
  void nextTick(() => {
    selecting = false
  })
  emit('select', { ...record })
}

watch(() => props.repoId, reset, { flush: 'sync' })
onDeactivated(reset)
onBeforeUnmount(clearPreview)
</script>

<style scoped>
.project-memory {
  min-width: 0;
  overflow-wrap: anywhere;
  border: 1px solid var(--line, #dce3ec);
  border-radius: 12px;
  background: var(--panel, #fff);
  color: var(--plan-heading, #142858);
  font-size: 14px;
  line-height: 1.55;
}
h3,
p,
ul {
  margin: 0;
}
button,
.source,
.guidance,
.metadata,
.added {
  display: flex;
  align-items: center;
  gap: 6px;
}
button {
  min-height: 32px;
  color: var(--plan-action, #2451c6);
  cursor: pointer;
  font: inherit;
  border-radius: 7px;
}
button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
button:focus-visible {
  outline: 2px solid var(--plan-action, #2451c6);
  outline-offset: 2px;
}
.memory-scout {
  width: 34px;
}
.disclosure {
  width: 100%;
  padding: 8px 18px;
  font-size: 15px;
  font-weight: 600;
  border-radius: 11px;
  text-align: left;
}
.disclosure:focus-visible {
  outline-offset: -3px;
}
.label {
  color: var(--plan-heading, #142858);
}
.disclosure small {
  margin-right: auto;
  font-size: 12px;
  font-weight: 500;
}
.count {
  padding: 0 7px;
  border-radius: 12px;
  font-size: 12px;
  background: color-mix(in srgb, currentColor 9%, transparent);
}
.memory-body {
  padding: 0 18px 14px;
}
.memory-body,
.disclosure small {
  color: var(--plan-muted, #586b8f);
}
.memory-body {
  font-size: 13px;
}
.source,
.guidance,
.metadata {
  justify-content: space-between;
  gap: 6px 14px;
  flex-wrap: wrap;
}
.source > div,
.guidance > p {
  flex: 1 1 200px;
  min-width: 0;
}
code {
  display: block;
  margin-top: 3px;
  color: var(--plan-heading, #142858);
  user-select: all;
}
.pick {
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
}
.pick,
.disclosure:hover {
  background: color-mix(in srgb, var(--plan-action, #2451c6) 6%, transparent);
}
.pick:hover:enabled {
  border-color: currentColor;
}
[role='status']:not(:empty),
.guidance {
  margin-top: 8px;
}
.error {
  color: var(--gh-error, #b82a2a);
}
ul {
  list-style: none;
  padding: 0;
}
li {
  padding: 11px 0;
  border-top: 1px solid var(--line, #dce3ec);
}
li:first-child {
  margin-top: 8px;
}
li:last-child {
  padding-bottom: 0;
}
.claim {
  margin: 4px 0;
  color: var(--plan-heading, #142858);
  font-size: 14px;
  user-select: text;
}
.link:hover:enabled {
  text-decoration: underline;
}
.added {
  color: var(--plan-action, #2451c6);
  min-height: 32px;
}
@media (max-width: 820px) {
  .disclosure {
    padding: 11px 12px;
  }
  .memory-body {
    padding: 0 12px 12px;
  }
}
</style>
