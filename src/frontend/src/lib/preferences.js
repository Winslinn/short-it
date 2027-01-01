const STORAGE_KEY = 'shortit:prefs'

export const DEFAULT_PREFERENCES = {
  autoCopy: false,
  density: 'comfortable',
}

function sanitizePreferences(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    autoCopy: typeof source.autoCopy === 'boolean' ? source.autoCopy : DEFAULT_PREFERENCES.autoCopy,
    density:
      source.density === 'compact' || source.density === 'comfortable'
        ? source.density
        : DEFAULT_PREFERENCES.density,
  }
}

export function loadPreferences() {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_PREFERENCES }
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    return sanitizePreferences(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function savePreferences(partial) {
  const current = loadPreferences()
  const next = sanitizePreferences({
    ...current,
    ...(partial && typeof partial === 'object' ? partial : {}),
  })

  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage quota or privacy mode errors.
    }
    window.dispatchEvent(new CustomEvent(STORAGE_KEY, { detail: next }))
  }

  return next
}

export function subscribePreferences(listener) {
  if (typeof window === 'undefined') return () => {}

  const handleCustom = (event) => {
    listener(sanitizePreferences(event.detail ?? loadPreferences()))
  }

  const handleStorage = (event) => {
    if (event.key === STORAGE_KEY) {
      listener(loadPreferences())
    }
  }

  window.addEventListener(STORAGE_KEY, handleCustom)
  window.addEventListener('storage', handleStorage)

  return () => {
    window.removeEventListener(STORAGE_KEY, handleCustom)
    window.removeEventListener('storage', handleStorage)
  }
}
