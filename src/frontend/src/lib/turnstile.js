export const turnstileSiteKey =
  import.meta.env.VITE_TURNSTILE_SITE_KEY || '0x4AAAAAAFww43GtJVl5TVWE'

let turnstileScriptPromise

export function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const existingScript = document.querySelector(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
      )
      const script = existingScript || document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.defer = true
      script.addEventListener('load', () => resolve(window.turnstile), { once: true })
      script.addEventListener(
        'error',
        (error) => {
          turnstileScriptPromise = null
          reject(error)
        },
        { once: true },
      )
      if (!existingScript) document.head.appendChild(script)
    })
  }
  return turnstileScriptPromise
}
