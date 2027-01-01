const STORAGE_KEY = 'shortit:theme'
const THEME_EVENT = 'shortit:theme'

let mediaListenerRegistered = false

function getStoredTheme() {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function setDocumentTheme(theme) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (theme === 'light' || theme === 'dark') {
    root.dataset.theme = theme
    root.style.colorScheme = theme
  } else {
    delete root.dataset.theme
    root.style.removeProperty('color-scheme')
  }
}

export function getResolvedTheme() {
  return getStoredTheme() || getSystemTheme()
}

export function applyTheme(theme) {
  const valid = theme === 'light' || theme === 'dark' ? theme : null
  setDocumentTheme(valid)

  if (typeof window !== 'undefined') {
    try {
      if (valid) {
        window.localStorage?.setItem(STORAGE_KEY, valid)
      } else {
        window.localStorage?.removeItem(STORAGE_KEY)
      }
    } catch {
      // Ignore storage quota or privacy mode errors.
    }
    const resolved = getResolvedTheme()
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: resolved }))
    return resolved
  }

  return valid || 'light'
}

export function initTheme() {
  const stored = getStoredTheme()
  setDocumentTheme(stored)

  if (typeof window !== 'undefined' && window.matchMedia && !mediaListenerRegistered) {
    mediaListenerRegistered = true
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', () => {
      if (!getStoredTheme()) {
        window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: getResolvedTheme() }))
      }
    })
  }

  return getResolvedTheme()
}

export function toggleTheme() {
  return applyTheme(getResolvedTheme() === 'dark' ? 'light' : 'dark')
}

export function subscribeTheme(listener) {
  if (typeof window === 'undefined') return () => {}

  const handleTheme = (event) => {
    const next = event.detail === 'light' || event.detail === 'dark'
      ? event.detail
      : getResolvedTheme()
    listener(next)
  }

  const handleStorage = (event) => {
    if (event.key === STORAGE_KEY) {
      setDocumentTheme(getStoredTheme())
      listener(getResolvedTheme())
    }
  }

  window.addEventListener(THEME_EVENT, handleTheme)
  window.addEventListener('storage', handleStorage)

  return () => {
    window.removeEventListener(THEME_EVENT, handleTheme)
    window.removeEventListener('storage', handleStorage)
  }
}
