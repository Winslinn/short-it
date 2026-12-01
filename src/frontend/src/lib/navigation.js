const NAVIGATE_EVENT = 'shortit:navigate'

export function navigate(path, { replace = false } = {}) {
  if (typeof window === 'undefined') return
  const currentPath =
    window.location.pathname + window.location.search + window.location.hash
  if (currentPath !== path) {
    if (replace) {
      window.history.replaceState({}, '', path)
    } else {
      window.history.pushState({}, '', path)
    }
    window.scrollTo(0, 0)
  }
  window.dispatchEvent(
    new CustomEvent(NAVIGATE_EVENT, { detail: window.location.pathname }),
  )
}

export function subscribeNavigation(listener) {
  if (typeof window === 'undefined') return () => {}
  const handleChange = () => listener(window.location.pathname)
  window.addEventListener('popstate', handleChange)
  window.addEventListener(NAVIGATE_EVENT, handleChange)
  return () => {
    window.removeEventListener('popstate', handleChange)
    window.removeEventListener(NAVIGATE_EVENT, handleChange)
  }
}
