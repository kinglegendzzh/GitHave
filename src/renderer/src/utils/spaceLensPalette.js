/**
 * spaceLensPalette — SpaceLensV2 色卡数据 + localStorage 持久化
 *
 * spec-002 v2 C6 ship。
 *
 * 色卡来自 v1 SpaceLens.vue presetPalettes。新增"GitHave Brand"
 * 系列色卡，配合品牌色 (--gh-brand: oklch(55% 0.18 250))。
 */

export const PRESET_PALETTES = [
  {
    id: 'github-brand',
    name: 'GitHave Brand',
    colors: ['#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'],
    description: '官方品牌色板'
  },
  {
    id: 'ocean',
    name: 'Ocean',
    colors: ['#0c4a6e', '#0369a1', '#0ea5e9', '#38bdf8', '#7dd3fc'],
    description: '深浅海蓝'
  },
  {
    id: 'forest',
    name: 'Forest',
    colors: ['#14532d', '#15803d', '#22c55e', '#86efac', '#bbf7d0'],
    description: '林叶绿'
  },
  {
    id: 'sunset',
    name: 'Sunset',
    colors: ['#7f1d1d', '#dc2626', '#f97316', '#fbbf24', '#fde047'],
    description: '日落色阶'
  },
  {
    id: 'purple-blue',
    name: 'Purple-Blue',
    colors: ['#b98eff', '#7C4DFF', '#4a04ff'],
    description: '紫蓝（v1 经典）'
  },
  {
    id: 'pastel',
    name: 'Pastel',
    colors: ['#FCE38A', '#F38181', '#EAFFD0', '#A1C4FD'],
    description: '柔和马卡龙'
  },
  {
    id: 'cyber',
    name: 'Cyber',
    colors: ['#43E97B', '#38F9D7', '#3B82F6', '#9333ea'],
    description: '青绿蓝紫'
  }
]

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
  return PRESET_PALETTES.find((p) => p.id === id) || PRESET_PALETTES[0]
}
