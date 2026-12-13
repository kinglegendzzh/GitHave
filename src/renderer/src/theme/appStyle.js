import { computed, readonly, ref } from 'vue'

export const APP_STYLES = Object.freeze({
  ART: 'art',
  CLASSIC: 'classic'
})

export const APP_STYLE_STORAGE_KEY = 'githave.quick-start-style'

const VALID_STYLES = new Set(Object.values(APP_STYLES))
const activeStyle = ref(APP_STYLES.ART)
const isArtStyle = computed(() => activeStyle.value === APP_STYLES.ART)
let initialized = false
let storageListenerInstalled = false

function normalizeStyle(value) {
  return VALID_STYLES.has(value) ? value : APP_STYLES.ART
}

function readStoredStyle() {
  try {
    return normalizeStyle(globalThis.localStorage?.getItem(APP_STYLE_STORAGE_KEY))
  } catch {
    return APP_STYLES.ART
  }
}

function applyStyleToDocument(style) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.githaveStyle = style
  root.classList.toggle('githave-art-style', style === APP_STYLES.ART)
}

function applyStyle(style) {
  const normalized = normalizeStyle(style)
  activeStyle.value = normalized
  applyStyleToDocument(normalized)
  return normalized
}

function onStorageChange(event) {
  if (event.key === APP_STYLE_STORAGE_KEY) applyStyle(event.newValue)
}

export function bootstrapAppStyle() {
  if (!initialized) {
    initialized = true
    applyStyle(readStoredStyle())
  } else {
    applyStyleToDocument(activeStyle.value)
  }

  if (!storageListenerInstalled && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorageChange)
    storageListenerInstalled = true
  }

  return activeStyle.value
}

export function setAppStyle(style) {
  const normalized = applyStyle(style)
  try {
    globalThis.localStorage?.setItem(APP_STYLE_STORAGE_KEY, normalized)
  } catch {
    // Hardened previews can disable storage; the live document still updates.
  }
  return normalized
}

export function toggleAppStyle() {
  return setAppStyle(isArtStyle.value ? APP_STYLES.CLASSIC : APP_STYLES.ART)
}

export function useAppStyle() {
  bootstrapAppStyle()
  return {
    appStyle: readonly(activeStyle),
    isArtStyle,
    setAppStyle,
    toggleAppStyle
  }
}
