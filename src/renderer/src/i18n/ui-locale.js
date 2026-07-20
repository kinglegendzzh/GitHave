import { zhHans as vuetifyZh, en as vuetifyEn } from 'vuetify/locale'
import antZhCN from 'ant-design-vue/es/locale/zh_CN'
import antEnUS from 'ant-design-vue/es/locale/en_US'
import elZhCn from 'element-plus/es/locale/lang/zh-cn'
import elEn from 'element-plus/es/locale/lang/en'

export const vuetifyMessages = {
  'zh-CN': vuetifyZh,
  'en-US': vuetifyEn
}

export function getAntLocale(locale) {
  return locale === 'en-US' ? antEnUS : antZhCN
}

export function getElementLocale(locale) {
  return locale === 'en-US' ? elEn : elZhCn
}

export function applyVuetifyLocale(vuetify, locale) {
  if (!vuetify?.locale) return
  vuetify.locale.current.value = locale
}
