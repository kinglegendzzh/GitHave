import { createI18n } from 'vue-i18n'
import { setTranslator } from './runtime.js'

import zhCommon from './locales/zh-CN/common.json'
import zhLayout from './locales/zh-CN/layout.json'
import zhOnboarding from './locales/zh-CN/onboarding.json'
import zhQuickStart from './locales/zh-CN/quickStart.json'
import zhRepo from './locales/zh-CN/repo.json'
import zhPages from './locales/zh-CN/pages.json'
import zhAgent from './locales/zh-CN/agent.json'
import zhCommitHistory from './locales/zh-CN/commitHistory.json'
import zhFileBrowser from './locales/zh-CN/fileBrowser.json'
import zhIde from './locales/zh-CN/ide.json'
import zhSubviews from './locales/zh-CN/subviews.json'

import enCommon from './locales/en-US/common.json'
import enLayout from './locales/en-US/layout.json'
import enOnboarding from './locales/en-US/onboarding.json'
import enQuickStart from './locales/en-US/quickStart.json'
import enRepo from './locales/en-US/repo.json'
import enPages from './locales/en-US/pages.json'
import enAgent from './locales/en-US/agent.json'
import enCommitHistory from './locales/en-US/commitHistory.json'
import enFileBrowser from './locales/en-US/fileBrowser.json'
import enIde from './locales/en-US/ide.json'
import enSubviews from './locales/en-US/subviews.json'

export const SUPPORTED_LOCALES = ['zh-CN', 'en-US']
export const DEFAULT_LOCALE = 'zh-CN'
export const STORAGE_KEY = 'app.locale'

const messages = {
  'zh-CN': {
    common: zhCommon,
    layout: zhLayout,
    onboarding: zhOnboarding,
    quickStart: zhQuickStart,
    repo: zhRepo,
    pages: zhPages,
    agent: zhAgent,
    commitHistory: zhCommitHistory,
    fileBrowser: zhFileBrowser,
    ide: zhIde,
    subviews: zhSubviews
  },
  'en-US': {
    common: enCommon,
    layout: enLayout,
    onboarding: enOnboarding,
    quickStart: enQuickStart,
    repo: enRepo,
    pages: enPages,
    agent: enAgent,
    commitHistory: enCommitHistory,
    fileBrowser: enFileBrowser,
    ide: enIde,
    subviews: enSubviews
  }
}

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: DEFAULT_LOCALE,
  fallbackLocale: DEFAULT_LOCALE,
  missingWarn: false,
  fallbackWarn: false,
  messages
})

setTranslator((key, named) => i18n.global.t(key, named || {}))

export function normalizeLocale(raw) {
  if (!raw || typeof raw !== 'string') return null
  const lower = raw.toLowerCase()
  if (lower.startsWith('zh')) return 'zh-CN'
  if (lower.startsWith('en')) return 'en-US'
  return null
}

export async function detectInitialLocale() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored && SUPPORTED_LOCALES.includes(stored)) return stored
  } catch {
    // localStorage 不可用时静默回退
  }

  try {
    if (typeof window !== 'undefined' && window.electron?.invoke) {
      const sys = await window.electron.invoke('app:getLocale')
      const normalized = normalizeLocale(sys)
      if (normalized) return normalized
    }
  } catch {
    // IPC 失败时静默回退
  }

  const navLocale = typeof navigator !== 'undefined' ? navigator.language : null
  return normalizeLocale(navLocale) || DEFAULT_LOCALE
}

export function setI18nLocale(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) return
  i18n.global.locale.value = locale
  try {
    document.documentElement.setAttribute('lang', locale)
  } catch {
    // SSR 防护
  }
}
