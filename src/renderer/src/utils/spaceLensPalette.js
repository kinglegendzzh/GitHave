/**
 * spaceLensPalette — SpaceLensV2 色卡数据 + localStorage 持久化
 *
 * spec-002 v2 C6 ship。
 *
 * 色卡来自 v1 SpaceLens.vue presetPalettes。新增"GitHave Brand"
 * 系列色卡，配合品牌色 (--gh-brand: oklch(55% 0.18 250))。
 */
import { translate as t } from '../i18n/runtime.js'

const PALETTE_BASE = [
  { id: 'github-brand', i18nName: 'githaveBrand', i18nDesc: 'githaveBrandDesc',
    colors: ['#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'] },
  { id: 'ocean', i18nName: 'ocean', i18nDesc: 'oceanDesc',
    colors: ['#0c4a6e', '#0369a1', '#0ea5e9', '#38bdf8', '#7dd3fc'] },
  { id: 'forest', i18nName: 'forest', i18nDesc: 'forestDesc',
    colors: ['#14532d', '#15803d', '#22c55e', '#86efac', '#bbf7d0'] },
  { id: 'sunset', i18nName: 'sunset', i18nDesc: 'sunsetDesc',
    colors: ['#7f1d1d', '#dc2626', '#f97316', '#fbbf24', '#fde047'] },
  { id: 'purple-blue', i18nName: 'classic', i18nDesc: 'classicDesc',
    colors: ['#b98eff', '#7C4DFF', '#4a04ff'] },
  { id: 'pastel', i18nName: 'macaron', i18nDesc: 'macaronDesc',
    colors: ['#FCE38A', '#F38181', '#EAFFD0', '#A1C4FD'] },
  { id: 'cyber', i18nName: 'aurora', i18nDesc: 'auroraDesc',
    colors: ['#43E97B', '#38F9D7', '#3B82F6', '#9333ea'] }
]

// Proxy 使 PRESET_PALETTES 在每次访问时返回当前 locale 的名称
export const PRESET_PALETTES = new Proxy(PALETTE_BASE, {
  get(target, prop) {
    if (prop === Symbol.iterator) {
      return function* () {
        for (const item of target) yield localize(item)
      }
    }
    const idx = Number(prop)
    if (!Number.isNaN(idx)) return target[idx] ? localize(target[idx]) : undefined
    if (prop === 'length') return target.length
    if (prop === 'find' || prop === 'map' || prop === 'filter' || prop === 'forEach' || prop === 'slice') {
      return (...args) => target.map(localize)[prop](...args)
    }
    return Reflect.get(target, prop)
  }
})

function localize(p) {
  return {
    id: p.id,
    colors: p.colors,
    name: t(`subviews.spaceLensPalette.${p.i18nName}`),
    description: t(`subviews.spaceLensPalette.${p.i18nDesc}`)
  }
}

const STORAGE_KEY = 'spacelens_v2_palette_id'

export function getStoredPaletteId() {
  try {
    return localStorage.getItem(STORAGE_KEY) || 'github-brand'
  } catch {
    return 'github-brand'
  }
}

export function setStoredPaletteId(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    /* ignore */
  }
}

export function findPaletteById(id) {
  const found = PALETTE_BASE.find((p) => p.id === id) || PALETTE_BASE[0]
  return localize(found)
}
