<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { bridge } from '@/bridge/wails'

// --- State ---
const activeTab = ref('env')
const loading = ref(true)

// Environment check
const envChecks = ref({
  python: { status: null, label: 'Python ≥ 3.9' },
  git: { status: null, label: 'Git' },
  pandoc: { status: null, label: 'Pandoc' },
  ollama: { status: null, label: 'Ollama' },
})

// Cloud API configs
const cloudApis = ref([])
const showApiDialog = ref(false)
const apiForm = reactive({
  provider: '', model: '', apiKey: '', baseUrl: '', isEdit: false, editIdx: -1,
})

const providers = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'qwen', label: '通义千问' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'zhipu', label: '智谱 GLM' },
  { value: 'moonshot', label: 'Moonshot' },
  { value: 'custom', label: '自定义' },
]

// Model config from config.yaml
const configData = ref(null)

// --- Tabs ---
const tabs = [
  { id: 'env', label: '基础环境', icon: 'M20 7h-9 M14 17H5 M17 17a3 3 0 1 0 6 0 3 3 0 0 0-6 0z M3 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0z' },
  { id: 'local', label: '本地模型', icon: 'M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5z M2 15a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4z M6 7h.01 M6 17h.01' },
  { id: 'cloud', label: '云端模型', icon: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z' },
  { id: 'advanced', label: '高级配置', icon: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z' },
]

// --- Methods ---
async function checkEnv() {
  loading.value = true
  const checks = ['python', 'git', 'pandoc']
  for (const tool of checks) {
    try {
      const result = await bridge.system.checkDependency(tool)
      envChecks.value[tool].status = result ? 'ok' : 'missing'
    } catch {
      envChecks.value[tool].status = 'missing'
    }
  }
  // Ollama check
  try {
    const result = await bridge.system.checkDependency('ollama')
    envChecks.value.ollama.status = result ? 'ok' : 'missing'
  } catch {
    envChecks.value.ollama.status = 'missing'
  }
  loading.value = false
}

async function loadConfig() {
  try {
    const cfg = await bridge.config.readConfig('config')
    if (cfg) {
      configData.value = cfg
      // Extract cloud API entries
      if (cfg.cloud_apis && Array.isArray(cfg.cloud_apis)) {
        cloudApis.value = cfg.cloud_apis
      }
    }
  } catch (e) {
    console.error('[ModelConfig] Failed to load config:', e)
  }
}

function openAddApi() {
  Object.assign(apiForm, { provider: 'openai', model: '', apiKey: '', baseUrl: '', isEdit: false, editIdx: -1 })
  showApiDialog.value = true
}

function editApi(api, idx) {
  Object.assign(apiForm, { ...api, isEdit: true, editIdx: idx })
  showApiDialog.value = true
}

function saveApi() {
  const entry = { provider: apiForm.provider, model: apiForm.model, apiKey: apiForm.apiKey, baseUrl: apiForm.baseUrl }
  if (apiForm.isEdit && apiForm.editIdx >= 0) {
    cloudApis.value[apiForm.editIdx] = entry
  } else {
    cloudApis.value.push(entry)
  }
  showApiDialog.value = false
  // TODO: Persist to config
}

function removeApi(idx) {
  cloudApis.value.splice(idx, 1)
  // TODO: Persist
}

const statusIcon = (s) => s === 'ok' ? 'success' : s === 'missing' ? 'danger' : 'loading'
const statusText = (s) => s === 'ok' ? '已安装' : s === 'missing' ? '未安装' : '检测中...'

onMounted(() => {
  checkEnv()
  loadConfig()
})
</script>

<template>
  <div class="model-page">
    <!-- Tab nav -->
    <div class="tab-nav">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        class="tab-nav__item"
        :class="{ 'tab-nav__item--active': activeTab === tab.id }"
        @click="activeTab = tab.id"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" stroke-width="1.75"
          stroke-linecap="round" stroke-linejoin="round">
          <path :d="tab.icon" />
        </svg>
        {{ tab.label }}
      </button>
    </div>

    <!-- 基础环境 -->
    <div v-if="activeTab === 'env'" class="tab-content">
      <div class="card">
        <div class="card__header">基础环境检测</div>
        <div class="card__body">
          <div class="env-grid">
            <div v-for="(check, key) in envChecks" :key="key" class="env-item">
              <div class="env-item__status">
                <div v-if="check.status === null" class="spinner spinner--sm"></div>
                <span v-else-if="check.status === 'ok'" class="env-dot env-dot--ok"></span>
                <span v-else class="env-dot env-dot--err"></span>
              </div>
              <span class="env-item__label">{{ check.label }}</span>
              <span class="env-item__text" :class="`env-item__text--${statusIcon(check.status)}`">
                {{ statusText(check.status) }}
              </span>
            </div>
          </div>
          <button class="btn btn--secondary btn--sm" style="margin-top: var(--space-4)" @click="checkEnv">
            重新检测
          </button>
        </div>
      </div>
    </div>

    <!-- 本地模型 -->
    <div v-if="activeTab === 'local'" class="tab-content">
      <div class="card">
        <div class="card__header">Ollama 本地模型</div>
        <div class="card__body">
          <div class="env-item" style="margin-bottom: var(--space-4)">
            <div class="env-item__status">
              <div v-if="envChecks.ollama.status === null" class="spinner spinner--sm"></div>
              <span v-else-if="envChecks.ollama.status === 'ok'" class="env-dot env-dot--ok"></span>
              <span v-else class="env-dot env-dot--err"></span>
            </div>
            <span class="env-item__label">Ollama 运行状态</span>
            <span class="env-item__text" :class="`env-item__text--${statusIcon(envChecks.ollama.status)}`">
              {{ statusText(envChecks.ollama.status) }}
            </span>
          </div>

          <div class="info-box">
            <p>本地模型通过 Ollama 部署，数据完全离线，适合隐私场景。</p>
            <p style="margin-top: var(--space-2); font-size: var(--text-xs); color: var(--color-text-tertiary)">
              推荐模型：bge-large-zh-v1.5（嵌入）+ qwen2.5-coder:7B（推理）
            </p>
          </div>
        </div>
      </div>
    </div>

    <!-- 云端模型 -->
    <div v-if="activeTab === 'cloud'" class="tab-content">
      <div class="card">
        <div class="card__header">
          云端模型 API
          <button class="btn btn--primary btn--sm" style="margin-left: auto" @click="openAddApi">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 5v14 M5 12h14" />
            </svg>
            添加
          </button>
        </div>
        <div class="card__body">
          <div v-if="cloudApis.length === 0" class="empty-state" style="padding: var(--space-8)">
            <div class="empty-state__title">暂无云端模型配置</div>
            <div class="empty-state__desc">添加 OpenAI / 通义千问 / DeepSeek 等模型 API</div>
          </div>

          <div v-else class="api-list">
            <div v-for="(api, idx) in cloudApis" :key="idx" class="api-card">
              <div class="api-card__info">
                <span class="badge badge--info">{{ api.provider }}</span>
                <span class="api-card__model">{{ api.model || '默认模型' }}</span>
                <span class="api-card__key">{{ api.apiKey ? '••••' + api.apiKey.slice(-4) : '—' }}</span>
              </div>
              <div class="api-card__actions">
                <button class="btn btn--ghost btn--sm" @click="editApi(api, idx)">编辑</button>
                <button class="btn btn--ghost btn--sm" style="color: var(--color-danger)" @click="removeApi(idx)">删除</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 高级配置 -->
    <div v-if="activeTab === 'advanced'" class="tab-content">
      <div class="card">
        <div class="card__header">高级配置</div>
        <div class="card__body">
          <div class="info-box">
            <p>高级配置可通过编辑 <code>config.yaml</code> 文件实现，包括并发数、超时、代理等参数。</p>
          </div>
          <button class="btn btn--secondary btn--sm" style="margin-top: var(--space-4)" @click="bridge.system.openInFileManager(bridge.config.getConfigPath('config'))">
            打开配置文件
          </button>
        </div>
      </div>
    </div>

    <!-- Add/Edit API Dialog -->
    <Teleport to="body">
      <div v-if="showApiDialog" class="dialog-overlay" @click.self="showApiDialog = false">
        <div class="dialog" style="max-width: 440px">
          <div class="dialog__header">{{ apiForm.isEdit ? '编辑' : '添加' }}云端模型</div>
          <div class="dialog__body">
            <label class="form-label">供应商</label>
            <select v-model="apiForm.provider" class="input">
              <option v-for="p in providers" :key="p.value" :value="p.value">{{ p.label }}</option>
            </select>

            <label class="form-label">模型名称</label>
            <input v-model="apiForm.model" class="input" placeholder="gpt-4, qwen-plus, deepseek-chat..." />

            <label class="form-label">API Key</label>
            <input v-model="apiForm.apiKey" class="input" type="password" placeholder="sk-..." />

            <label class="form-label">Base URL (可选)</label>
            <input v-model="apiForm.baseUrl" class="input" placeholder="https://api.openai.com/v1" />
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="showApiDialog = false">取消</button>
            <button class="btn btn--primary btn--sm" @click="saveApi">保存</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.model-page {
  padding: var(--space-5);
  max-width: 800px;
  margin: 0 auto;
}

/* Tab nav */
.tab-nav {
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  margin-bottom: var(--space-5);
}
.tab-nav__item {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-secondary);
  font-family: var(--font-body);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-out);
}
.tab-nav__item:hover {
  background: var(--color-bg-hover);
  color: var(--color-text-primary);
}
.tab-nav__item--active {
  background: var(--color-bg-active);
  color: var(--color-text-primary);
  font-weight: 600;
}

/* Tab content */
.tab-content {
  animation: fadeIn var(--duration-normal) var(--ease-out);
}

/* Env grid */
.env-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-3);
}
.env-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3);
  background: var(--color-bg-elevated);
  border-radius: var(--radius-md);
}
.env-item__status {
  flex-shrink: 0;
}
.env-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.env-dot--ok { background: var(--color-success); }
.env-dot--err { background: var(--color-danger); }
.env-item__label {
  font-size: var(--text-sm);
  font-weight: 500;
  flex: 1;
}
.env-item__text {
  font-size: var(--text-xs);
}
.env-item__text--success { color: var(--color-success); }
.env-item__text--danger { color: var(--color-danger); }
.env-item__text--loading { color: var(--color-text-tertiary); }

/* Info box */
.info-box {
  padding: var(--space-3);
  background: var(--color-brand-muted);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}
.info-box code {
  padding: 1px 4px;
  background: var(--color-bg-active);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
}

/* API list */
.api-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.api-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3);
  background: var(--color-bg-elevated);
  border-radius: var(--radius-md);
}
.api-card__info {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.api-card__model {
  font-size: var(--text-sm);
  font-weight: 500;
}
.api-card__key {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary);
  font-family: var(--font-mono);
}
.api-card__actions {
  display: flex;
  gap: var(--space-1);
}

/* Form helpers */
.form-label {
  display: block;
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-text-secondary);
  margin: var(--space-3) 0 var(--space-1);
}
.form-label:first-child {
  margin-top: 0;
}

select.input {
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238a94a6' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
  padding-right: 28px;
}
</style>
