let googleScriptPromise
let googleConfigPromise

export function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google)
  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      const fail = (error) => {
        googleScriptPromise = null
        reject(error)
      }
      const timeout = window.setTimeout(
        () => fail(new Error('Google sign-in script timed out.')),
        10000,
      )
      script.addEventListener(
        'load',
        () => {
          window.clearTimeout(timeout)
          if (window.google?.accounts?.id) resolve(window.google)
          else fail(new Error('Google sign-in script initialized incorrectly.'))
        },
        { once: true },
      )
      script.addEventListener(
        'error',
        () => {
          window.clearTimeout(timeout)
          fail(new Error('Google sign-in script failed to load.'))
        },
        { once: true },
      )
      document.head.appendChild(script)
    })
  }
  return googleScriptPromise
}

export function loadGoogleClientId() {
  if (!googleConfigPromise) {
    googleConfigPromise = fetch('/users/google/config', {
      signal: AbortSignal.timeout(10000),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Google sign-in settings could not be loaded.')
        const { client_id: clientId } = await response.json()
        return typeof clientId === 'string' ? clientId : ''
      })
      .catch((error) => {
        googleConfigPromise = null
        throw error
      })
  }
  return googleConfigPromise
}
