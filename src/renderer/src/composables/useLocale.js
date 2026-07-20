import { computed } from 'vue'
import { useStore } from 'vuex'
import { useI18n } from 'vue-i18n'
import { SUPPORTED_LOCALES } from '../i18n/index.js'

export function useLocale() {
  const store = useStore()
  const { t } = useI18n()

  const locale = computed(() => store.state.language?.locale || 'zh-CN')

  const availableLocales = SUPPORTED_LOCALES.map((code) => ({
    code,
    label: t(code === 'zh-CN' ? 'common.language.zhCN' : 'common.language.enUS')
  }))

  const setLocale = (next) => store.dispatch('language/setLocale', next)

  return { locale, availableLocales, setLocale }
}
