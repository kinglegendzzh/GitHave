import { ref, watch } from 'vue'

/**
 * useTheme - Composable for managing Light/Dark theme.
 *
 * Supports:
 * - System preference detection (prefers-color-scheme)
 * - Manual toggle
 * - Persistence via localStorage
 *
 * Uses [data-theme] attribute on <html> element.
 */

const STORAGE_KEY = 'githave-theme'
const VALID_THEMES = ['light', 'dark']

function getSystemTheme() {
  if (typeof window === 'undefined') return 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function getSavedTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved && VALID_THEMES.includes(saved)) return saved
  } catch {
    // localStorage not available
  }
  return null
}

// Module-level singleton (shared across all components)
const theme = ref(getSavedTheme() || getSystemTheme())
const isDark = ref(theme.value === 'dark')

function applyTheme(value) {
  document.documentElement.setAttribute('data-theme', value)
  isDark.value = value === 'dark'
}

// Apply on initialization
applyTheme(theme.value)

// Watch for changes
watch(theme, (val) => {
  applyTheme(val)
  try { localStorage.setItem(STORAGE_KEY, val) } catch {}
})

// Listen for system theme change
if (typeof window !== 'undefined') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    // Only follow system if user hasn't manually chosen
    if (!getSavedTheme()) {
      theme.value = e.matches ? 'dark' : 'light'
    }
  })
}

export function useTheme() {
  function toggleTheme() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
  }

  function setTheme(value) {
    if (VALID_THEMES.includes(value)) {
      theme.value = value
    }
  }

  return {
    theme,
    isDark,
    toggleTheme,
    setTheme,
  }
}
