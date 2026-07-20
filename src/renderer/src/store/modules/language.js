import { SUPPORTED_LOCALES, DEFAULT_LOCALE, STORAGE_KEY, setI18nLocale } from '../../i18n/index.js'

export default {
  namespaced: true,
  state: {
    locale: DEFAULT_LOCALE
  },
  mutations: {
    SET_LOCALE(state, locale) {
      state.locale = locale
    }
  },
  actions: {
    setLocale({ commit }, locale) {
      if (!SUPPORTED_LOCALES.includes(locale)) return
      commit('SET_LOCALE', locale)
      setI18nLocale(locale)
      try {
        localStorage.setItem(STORAGE_KEY, locale)
      } catch {
        // localStorage 不可用时忽略
      }
      try {
        if (typeof window !== 'undefined' && window.electron?.invoke) {
          window.electron.invoke('app:setLocale', locale).catch(() => {})
        }
      } catch {
        // IPC 不可用时忽略
      }
    }
  }
}
