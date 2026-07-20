<script setup>
/**
 * McLoginCard — GitHave AI 登录状态卡（替换 v1 v-card 登录区）
 *
 * spec-008 C4 ship（beta gate）。三态：已登录 / 已过期 / 未登录推广。
 * 业务逻辑（login/logout/token 同步）全在 useMemoryCard（spec-005 链路逐字保留）。
 * 本组件仅 UI 重塑：自写 token，0 Vuetify，0 Material/Ant 色名。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMemoryCard } from '../../composables/useMemoryCard.js'

const { t } = useI18n()

defineOptions({ name: 'McLoginCard' })

const store = useMemoryCard()

const formattedLoginTime = computed(() =>
  store.githaveUser.loginTime ? new Date(store.githaveUser.loginTime).toLocaleString() : '—'
)
const formattedExpireTime = computed(() =>
  store.githaveUser.expires ? new Date(store.githaveUser.expires).toLocaleString() : '—'
)
const maskedToken = computed(() => {
  const t = store.githaveUser.token || ''
  if (!t) return '—'
  if (store.showToken.value) return t
  return t.length > 8 ? `${t.slice(0, 4)}••••${t.slice(-4)}` : '••••'
})
const needsActivation = computed(
  () => store.isLoggedIn.value && (!store.githaveUser.email || !store.githaveUser.verified)
)

function toggleToken() {
  store.showToken.value = !store.showToken.value
}
async function copyToken() {
  const t = store.githaveUser.token
  if (!t) return
  try {
    await navigator.clipboard.writeText(t)
    store.showToast(t('subviews.mc.login.copied'), 'success', 1500)
  } catch {
    store.showToast(t('subviews.mc.login.copyFailed'), 'error', 1500)
  }
}
async function jumpToDash() {
  try {
    const mod = await import('../../service/api.js')
    const resp = await mod.getFmConfig()
    window.open((resp.data?.auth_base_url || 'http://localhost:3000') + '/dashboard', '_blank')
  } catch {
    window.open('http://localhost:3000/dashboard', '_blank')
  }
}
function openWebsite() {
  const url = 'http://localhost:3000'
  if (window.electron?.shell?.openExternal) window.electron.shell.openExternal(url)
  else window.open(url, '_blank')
}
</script>

<template>
  <!-- 已登录 / 已过期 -->
  <div
    v-if="store.isLoggedIn.value || store.loginExpired.value"
    class="mc-login"
    :data-state="store.isLoggedIn.value ? 'authed' : 'expired'"
  >
    <div class="mc-login__head">
      <i
        class="mdi"
        :class="store.isLoggedIn.value ? 'mdi-check-circle' : 'mdi-alert-circle'"
        :data-tone="store.isLoggedIn.value ? 'success' : 'warning'"
        aria-hidden="true"
      ></i>
      <span class="mc-login__title">
        {{ store.isLoggedIn.value ? $t('subviews.mc.login.headerLoggedIn') : $t('subviews.mc.login.headerExpired') }}
      </span>
      <span class="mc-login__spacer" />

      <!-- 已登录：用户信息 + 操作 -->
      <div v-if="store.isLoggedIn.value" class="mc-login__meta">
        <span class="mc-tag" data-tone="brand">{{ store.githaveUser.username || $t('subviews.mc.login.userFallback') }}</span>
        <span class="mc-tag">{{ store.githaveUser.email || '—' }}</span>
        <span class="mc-tag" data-tone="muted">{{ formattedLoginTime }}</span>
        <button type="button" class="mc-login__link" @click="toggleToken">
          {{ store.showToken.value ? $t('subviews.mc.login.hide') : $t('subviews.mc.login.show') }}{{ $t('subviews.mc.login.tokenSuffix') }}
        </button>
        <button type="button" class="mc-login__link" @click="copyToken">{{ $t('subviews.mc.login.copyTokenBtn') }}</button>
        <button type="button" class="mc-login__link" @click="jumpToDash">{{ $t('subviews.mc.login.consoleBtn') }}</button>
        <button type="button" class="mc-login__btn mc-login__btn--danger" @click="store.logout()">
          {{ $t('subviews.mc.login.logoutBtn') }}
        </button>
      </div>

      <!-- 过期：重新登录 -->
      <div v-else>
        <button type="button" class="mc-login__btn" @click="store.login()">
          <i class="mdi mdi-login" aria-hidden="true"></i>
          {{ $t('subviews.mc.login.loginAgainBtn') }}
        </button>
      </div>
    </div>

    <div v-if="store.isLoggedIn.value && store.showToken.value" class="mc-login__token">
      <span class="mc-tag" data-tone="warning">APIKey: {{ maskedToken }}</span>
      <span class="mc-tag" data-tone="danger">{{ $t('subviews.mc.login.expiresAt', { time: formattedExpireTime }) }}</span>
    </div>

    <div v-if="needsActivation" class="mc-login__alert">
      <i class="mdi mdi-email-alert" aria-hidden="true"></i>
      {{ $t('subviews.mc.login.notActivated') }}
    </div>
  </div>

  <!-- 未登录：推广卡 -->
  <div v-else class="mc-login mc-login--promo">
    <div class="mc-login__promo-title">
      <i class="mdi mdi-star-circle" aria-hidden="true"></i>
      {{ $t('subviews.mc.login.promoLead') }}
    </div>
    <ul class="mc-login__promo-list">
      <li><i class="mdi mdi-database-import" aria-hidden="true"></i> {{ $t('subviews.mc.login.promoB1') }}</li>
      <li><i class="mdi mdi-git" aria-hidden="true"></i> {{ $t('subviews.mc.login.promoB2') }}</li>
      <li><i class="mdi mdi-currency-usd" aria-hidden="true"></i> {{ $t('subviews.mc.login.promoB3') }}</li>
    </ul>
    <div class="mc-login__promo-actions">
      <button type="button" class="mc-login__btn mc-login__btn--primary" @click="store.login()">
        <i class="mdi mdi-login" aria-hidden="true"></i>
        {{ $t('subviews.mc.login.promoLogin') }}
      </button>
      <button type="button" class="mc-login__btn" @click="openWebsite">
        <i class="mdi mdi-web" aria-hidden="true"></i>
        {{ $t('subviews.mc.login.promoLearnMore') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.mc-login {
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-lg, 10px);
  padding: var(--gh-space-4, 16px);
  margin-bottom: var(--gh-space-4, 16px);
  background: var(--gh-bg-1);
}
.mc-login[data-state='authed'] {
  border-color: var(--gh-success);
  background: var(--gh-success-subtle);
}
.mc-login[data-state='expired'] {
  border-color: var(--gh-warning);
  background: var(--gh-warning-subtle);
}
.mc-login__head {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2, 8px);
  flex-wrap: wrap;
}
.mc-login__head .mdi[data-tone='success'] {
  color: var(--gh-success);
}
.mc-login__head .mdi[data-tone='warning'] {
  color: var(--gh-warning);
}
.mc-login__title {
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
}
.mc-login__spacer {
  flex: 1;
}
.mc-login__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.mc-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px var(--gh-space-2, 8px);
  font-size: var(--gh-text-xs, 11px);
  border-radius: var(--gh-radius-sm, 4px);
  background: var(--gh-bg-2);
  color: var(--gh-text-2);
}
.mc-tag[data-tone='brand'] {
  background: var(--gh-brand-subtle);
  color: var(--gh-brand);
}
.mc-tag[data-tone='muted'] {
  background: var(--gh-bg-2);
  color: var(--gh-text-3);
}
.mc-tag[data-tone='warning'] {
  background: var(--gh-warning-subtle);
  color: var(--gh-warning);
}
.mc-tag[data-tone='danger'] {
  background: var(--gh-error-subtle);
  color: var(--gh-error);
}
.mc-login__link {
  background: none;
  border: none;
  color: var(--gh-brand);
  font-size: var(--gh-text-xs, 11px);
  cursor: pointer;
  padding: 2px 4px;
}
.mc-login__link:hover {
  text-decoration: underline;
}
.mc-login__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 var(--gh-space-3, 12px);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 6px);
  font-family: inherit;
  font-size: var(--gh-text-xs, 11px);
  color: var(--gh-text-2);
  cursor: pointer;
}
.mc-login__btn:hover {
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}
.mc-login__btn--danger {
  color: var(--gh-error);
  border-color: var(--gh-error-subtle);
}
.mc-login__btn--danger:hover {
  background: var(--gh-error-subtle);
  border-color: var(--gh-error);
}
.mc-login__btn--primary {
  background: var(--gh-brand);
  border-color: var(--gh-brand);
  color: var(--gh-on-brand, #fff);
  height: 36px;
  font-size: var(--gh-text-sm, 13px);
}
.mc-login__btn--primary:hover {
  background: var(--gh-brand-hover, var(--gh-brand));
  color: var(--gh-on-brand, #fff);
}
.mc-login__btn .mdi {
  font-size: 14px;
}
.mc-login__token {
  margin-top: var(--gh-space-2, 8px);
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.mc-login__alert {
  margin-top: var(--gh-space-2, 8px);
  padding: var(--gh-space-2, 8px) var(--gh-space-3, 12px);
  border-radius: var(--gh-radius-md, 6px);
  background: var(--gh-warning-subtle);
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm, 13px);
}
.mc-login__alert .mdi {
  color: var(--gh-warning);
  margin-right: 4px;
}
.mc-login--promo {
  background: var(--gh-bg-1);
}
.mc-login__promo-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: var(--gh-weight-semibold, 600);
  color: var(--gh-text-1);
  margin-bottom: var(--gh-space-3, 12px);
}
.mc-login__promo-title .mdi {
  color: var(--gh-brand);
  font-size: 22px;
}
.mc-login__promo-list {
  list-style: none;
  margin: 0 0 var(--gh-space-3, 12px);
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mc-login__promo-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--gh-text-sm, 13px);
  color: var(--gh-text-2);
}
.mc-login__promo-list .mdi {
  color: var(--gh-brand);
  font-size: 16px;
}
.mc-login__promo-actions {
  display: flex;
  gap: var(--gh-space-2, 8px);
  flex-wrap: wrap;
}
</style>
