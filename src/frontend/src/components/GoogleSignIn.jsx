import { useEffect, useRef, useState } from 'react'
import { loadGoogleClientId, loadGoogleIdentity } from '../lib/googleIdentity.js'

function GoogleSignIn({ mode, onCredential, onReady, disabled }) {
  const container = useRef(null)
  const [buttonState, setButtonState] = useState({ mode, status: 'loading' })
  const [unavailableMessage, setUnavailableMessage] = useState('')
  const status = buttonState.mode === mode ? buttonState.status : 'loading'

  useEffect(() => {
    let active = true
    const buttonContainer = container.current

    async function setupGoogleButton() {
      try {
        const clientId = await loadGoogleClientId()
        if (!active) return
        if (!clientId) {
          setUnavailableMessage('Google sign-in is not configured on the server yet.')
          setButtonState({ mode, status: 'unavailable' })
          onReady()
          return
        }

        const google = await loadGoogleIdentity()
        if (!active) return
        if (!buttonContainer) throw new Error('Google sign-in button container is unavailable.')

        google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            const credential = response?.credential
            if (typeof credential === 'string' && credential) onCredential(credential)
          },
          auto_select: false,
          use_fedcm_for_prompt: true,
        })
        buttonContainer.replaceChildren()
        google.accounts.id.renderButton(buttonContainer, {
          theme: 'outline',
          size: 'large',
          shape: 'rectangular',
          text: mode === 'register' ? 'signup_with' : 'signin_with',
          logo_alignment: 'left',
          width: Math.floor(
            Math.min(
              420,
              buttonContainer.parentElement?.clientWidth || buttonContainer.clientWidth || 420,
            ),
          ),
        })
        setButtonState({ mode, status: 'ready' })
        onReady()
      } catch {
        if (active) {
          setUnavailableMessage(
            'Google sign-in could not load. Check your connection and try again.',
          )
          setButtonState({ mode, status: 'unavailable' })
          onReady()
        }
      }
    }

    setupGoogleButton()
    return () => {
      active = false
      buttonContainer?.replaceChildren()
    }
  }, [mode, onCredential, onReady])

  return (
    <div className="auth-google-slot" aria-busy={status === 'loading'}>
      <div
        className={`auth-google-button${status === 'ready' ? '' : ' is-hidden'}${
          disabled ? ' is-disabled' : ''
        }`}
        ref={container}
      />
      {status === 'unavailable' && (
        <p aria-live="polite">{unavailableMessage}</p>
      )}
    </div>
  )
}

export default GoogleSignIn
