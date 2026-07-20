<script setup>
/**
 * MsgSender - webhook message push utility
 * Sends test messages to configured webhook endpoints.
 */
import { ref } from 'vue'

const webhookUrl = ref('')
const messageContent = ref('')
const sending = ref(false)
const result = ref(null)

async function sendMessage() {
  if (!webhookUrl.value || !messageContent.value) return
  sending.value = true
  result.value = null
  try {
    const res = await fetch(webhookUrl.value, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msgtype: 'text',
        text: { content: messageContent.value },
      }),
    })
    const data = await res.json()
    result.value = { ok: res.ok, data }
  } catch (e) {
    console.error('[MsgSender] Failed to send:', e)
    result.value = { ok: false, error: e.message }
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="msg-page">
    <div class="msg-center">
      <h1 class="page-title">消息推送测试</h1>
      <p class="page-desc">向 Webhook 端点发送测试消息</p>

      <div class="card">
        <div class="card__body">
          <label class="form-label">Webhook URL</label>
          <input class="input" v-model="webhookUrl" placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..." />

          <label class="form-label">消息内容</label>
          <textarea class="input" v-model="messageContent" rows="4" placeholder="输入测试消息..." style="height: auto; resize: vertical"></textarea>

          <button class="btn btn--primary" :disabled="!webhookUrl || !messageContent || sending" style="margin-top: var(--space-4); width: 100%" @click="sendMessage">
            {{ sending ? '发送中...' : '发送消息' }}
          </button>

          <div v-if="result" class="result-box" :class="result.ok ? 'result-box--ok' : 'result-box--err'" style="margin-top: var(--space-4)">
            <p><strong>{{ result.ok ? '发送成功' : '发送失败' }}</strong></p>
            <pre style="font-size: var(--text-xs); margin-top: var(--space-1)">{{ JSON.stringify(result.data || result.error, null, 2) }}</pre>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.msg-page { padding: var(--space-6); display: flex; justify-content: center; }
.msg-center { max-width: 520px; width: 100%; }
.page-title { font-size: var(--text-2xl); font-weight: 700; margin-bottom: var(--space-1); }
.page-desc { font-size: var(--text-sm); color: var(--color-text-secondary); margin-bottom: var(--space-6); }
.form-label { display: block; font-size: var(--text-xs); font-weight: 500; color: var(--color-text-secondary); margin: var(--space-3) 0 var(--space-1); }
.form-label:first-child { margin-top: 0; }
.result-box { padding: var(--space-3); border-radius: var(--radius-md); font-size: var(--text-sm); }
.result-box--ok { background: rgba(34, 197, 94, 0.1); color: var(--color-success); }
.result-box--err { background: rgba(239, 68, 68, 0.1); color: var(--color-danger); }
</style>
