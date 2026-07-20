<script setup>
import { ref, reactive, onMounted } from 'vue'

// --- State ---
const config = reactive({
  webhook_url: '', repos: [], plugin_cron: {},
  reports_file_path: '', csv_file_template: '', doc_file_template: '',
})
const hoveredCard = ref(null)
const showDialog = ref(false)
const dialogType = ref('')
const loading = ref(true)

const agents = [
  {
    id: 'wechat', title: '企业微信推送', tag: '内置',
    desc: '将代码提交记录推送到企业微信群',
    icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    color: 'var(--color-accent)',
  },
  {
    id: 'analysis', title: '提交记录分析', tag: '内置',
    desc: '生成提交记录报告和统计分析',
    icon: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7l-5-5z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8',
    color: 'var(--color-brand)',
  },
  {
    id: 'weekly', title: '仓库报刊', tag: '即将上线', disabled: true,
    desc: '自动生成代码仓库的每周/月报',
    icon: 'M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2 M18 14h-8 M15 18h-5 M10 6h8v4h-8V6z',
    color: 'var(--color-warning)',
  },
]

// --- Methods ---
async function loadConfig() {
  loading.value = true
  try {
    const res = await fetch('http://127.0.0.1:19151/config/bot')
    const data = await res.json()
    if (data) Object.assign(config, data)
  } catch (e) {
    console.error('[AgentConfig] Failed to load config:', e)
  } finally {
    loading.value = false
  }
}

function openAgent(agent) {
  if (agent.disabled) return
  dialogType.value = agent.id
  showDialog.value = true
}

async function saveConfig() {
  try {
    await fetch('http://127.0.0.1:19151/config/bot', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    })
    showDialog.value = false
  } catch (e) {
    console.error('[AgentConfig] Failed to save config:', e)
  }
}

onMounted(loadConfig)
</script>

<template>
  <div class="agent-page">
    <div class="agent-center">
      <h1 class="page-title">智能体配置</h1>
      <p class="page-desc">管理系统内置智能体和自动化任务</p>

      <div v-if="loading" class="empty-state"><div class="spinner"></div></div>

      <div v-else class="agent-grid">
        <div
          v-for="agent in agents"
          :key="agent.id"
          class="agent-card card"
          :class="{ 'agent-card--disabled': agent.disabled }"
          @click="openAgent(agent)"
        >
          <div class="agent-card__head">
            <div class="agent-card__icon" :style="{ background: agent.color + '18' }">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"
                :style="{ color: agent.color }">
                <path :d="agent.icon" />
              </svg>
            </div>
            <div class="agent-card__info">
              <h3 class="agent-card__title">{{ agent.title }}</h3>
              <span class="badge" :class="agent.disabled ? 'badge--warning' : 'badge--success'">{{ agent.tag }}</span>
            </div>
          </div>
          <p class="agent-card__desc">{{ agent.desc }}</p>

          <!-- Quick status -->
          <div v-if="agent.id === 'wechat'" class="agent-card__status">
            <span>Webhook: {{ config.webhook_url ? '已配置' : '未配置' }}</span>
            <span>仓库: {{ config.repos.length }}</span>
          </div>
          <div v-else-if="agent.id === 'analysis'" class="agent-card__status">
            <span>报告路径: {{ config.reports_file_path ? '已配置' : '未配置' }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Config Dialog -->
    <Teleport to="body">
      <div v-if="showDialog" class="dialog-overlay" @click.self="showDialog = false">
        <div class="dialog" style="max-width: 480px">
          <div class="dialog__header">
            {{ dialogType === 'wechat' ? '企业微信推送配置' : '提交记录分析配置' }}
          </div>
          <div class="dialog__body">
            <template v-if="dialogType === 'wechat'">
              <label class="form-label">Webhook URL</label>
              <input class="input" v-model="config.webhook_url" placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..." />
              <label class="form-label">心跳频率 (cron)</label>
              <input class="input" v-model="config.plugin_cron.GitHunt" placeholder="*/30 * * * *" />
            </template>
            <template v-else>
              <label class="form-label">报告存储路径</label>
              <input class="input" v-model="config.reports_file_path" placeholder="/path/to/reports" />
              <label class="form-label">CSV 模板</label>
              <input class="input" v-model="config.csv_file_template" placeholder="report_{date}.csv" />
              <label class="form-label">文档模板</label>
              <input class="input" v-model="config.doc_file_template" placeholder="report_{date}.docx" />
            </template>
          </div>
          <div class="dialog__footer">
            <button class="btn btn--secondary btn--sm" @click="showDialog = false">取消</button>
            <button class="btn btn--primary btn--sm" @click="saveConfig">保存</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.agent-page { padding: var(--space-6); }
.agent-center { max-width: 720px; margin: 0 auto; }
.page-title { font-size: var(--text-2xl); font-weight: 700; margin-bottom: var(--space-1); }
.page-desc { font-size: var(--text-sm); color: var(--color-text-secondary); margin-bottom: var(--space-6); }

.agent-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--space-4); }

.agent-card { padding: var(--space-4); cursor: pointer; transition: border-color var(--duration-fast), transform var(--duration-fast); }
.agent-card:hover { border-color: var(--color-border-strong); transform: translateY(-1px); }
.agent-card--disabled { opacity: 0.5; cursor: not-allowed; }
.agent-card__head { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-2); }
.agent-card__icon { width: 40px; height: 40px; border-radius: var(--radius-md); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.agent-card__info { display: flex; align-items: center; gap: var(--space-2); }
.agent-card__title { font-size: var(--text-md); font-weight: 600; }
.agent-card__desc { font-size: var(--text-sm); color: var(--color-text-secondary); margin-bottom: var(--space-3); }
.agent-card__status { display: flex; gap: var(--space-4); font-size: var(--text-xs); color: var(--color-text-tertiary); border-top: 1px solid var(--color-divider); padding-top: var(--space-2); }

.form-label { display: block; font-size: var(--text-xs); font-weight: 500; color: var(--color-text-secondary); margin: var(--space-3) 0 var(--space-1); }
.form-label:first-child { margin-top: 0; }
</style>
