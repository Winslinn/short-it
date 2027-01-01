import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import GoogleSignIn from '../components/GoogleSignIn.jsx'
import { refreshSession, setAccessToken } from '../lib/auth.js'
import { getResolvedTheme, subscribeTheme } from '../lib/theme.js'

function getErrorMessage(detail) {
  if (typeof detail === 'string') return detail
  if (detail?.message) return detail.message
  return 'Something went wrong. Please try again.'
}

function getSafeNextPath(next) {
  if (
    typeof next === 'string' &&
    next.startsWith('/') &&
    !next.startsWith('//') &&
    !next.startsWith('/\\')
  ) {
    return next
  }
  return '/'
}

function AuthPage({ mode }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nextPath = getSafeNextPath(searchParams.get('next'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [session, setSession] = useState(null)
  const [sessionMessage, setSessionMessage] = useState('signed-in')
  const [sessionChecked, setSessionChecked] = useState(false)
  const [googleReady, setGoogleReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [alreadyRegistered, setAlreadyRegistered] = useState(false)
  const [theme, setTheme] = useState(() => getResolvedTheme())

  useEffect(() => subscribeTheme(setTheme), [])

  useEffect(() => {
    let active = true
    refreshSession()
      .then((data) => {
        if (active) {
          setSession(data)
          if (data) setSessionMessage('already-signed-in')
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSessionChecked(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!session) return undefined

    const refreshIn = Math.max(1000, (session.expires_in - 30) * 1000)
    const timer = window.setTimeout(() => {
      refreshSession()
        .then(setSession)
        .catch(() => setSession(null))
    }, refreshIn)
    return () => window.clearTimeout(timer)
  }, [session])

  const acceptGoogleCredential = useCallback(async (credential) => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/users/google', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(getErrorMessage(data.detail))
      setAccessToken(data.access_token)
      setPassword('')
      navigate(nextPath, { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }, [navigate, nextPath])

  const handleGoogleReady = useCallback(() => setGoogleReady(true), [])

  async function submitAuth(event, requestedMode = mode) {
    event?.preventDefault()
    setBusy(true)
    setError('')
    setAlreadyRegistered(false)

    try {
      const response = await fetch(`/users/${requestedMode === 'register' ? 'register' : 'login'}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (requestedMode === 'register' && data.detail?.code === 'already_registered') {
          setAlreadyRegistered(true)
          setError('You’re already registered with this email.')
          return
        }
        throw new Error(getErrorMessage(data.detail))
      }
      setAccessToken(data.access_token)
      setPassword('')
      navigate(nextPath, { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  function switchMode(nextMode) {
    navigate(nextMode === 'login' ? '/login' : '/signup')
    setError('')
    setAlreadyRegistered(false)
  }

  const pageReady = sessionChecked && (session !== null || googleReady)

  return (
    <main className="site-shell">
      <header className="site-header" aria-label="Short it">
        <Link className="site-brand" to="/" aria-label="Short it home">
          <img
            src={theme === 'dark' ? '/brand/short-it-horizontal-dark.svg' : '/brand/short-it-horizontal.svg'}
            alt="Short it"
          />
        </Link>
      </header>

      <section
        className={`page-layout page-layout--centered${pageReady ? '' : ' is-loading'}`}
        aria-labelledby="auth-title"
        aria-busy={!pageReady}
      >
        <div className="card card--narrow" aria-hidden={!pageReady}>
          {session ? (
            <div className="signed-in">
              <div aria-hidden="true">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m5 12 4 4L19 6" />
                </svg>
              </div>
              <h1 className="page-title page-title--compact" id="auth-title">
                {sessionMessage === 'already-signed-in'
                  ? 'You’re already signed in'
                  : 'You’re signed in'}
              </h1>
              <p>Signed in as</p>
              <strong>{session.user.email}</strong>
              <button
                className="button button--primary button--block"
                type="button"
                onClick={() => navigate('/')}
              >
                Go to workspace
              </button>
            </div>
          ) : (
            <>
              <div className="card-heading">
                <h1 className="page-title page-title--compact" id="auth-title">
                  {mode === 'register' ? 'Create your account' : 'Welcome back'}
                </h1>
                <p>
                  {mode === 'register' ? 'Already have an account?' : 'New to Short it?'}{' '}
                  <button
                    className="button button--text"
                    type="button"
                    onClick={() => switchMode(mode === 'register' ? 'login' : 'register')}
                  >
                    {mode === 'register' ? 'Log in' : 'Sign up'}
                  </button>
                </p>
              </div>

              <GoogleSignIn
                mode={mode}
                onCredential={acceptGoogleCredential}
                onReady={handleGoogleReady}
                disabled={busy}
              />

              <div className="divider" aria-hidden="true">
                <span>or</span>
              </div>

              <form className="stack" onSubmit={submitAuth}>
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  className="form-control"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={254}
                  required
                />

                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  className="form-control"
                  name="password"
                  type="password"
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={mode === 'register' ? 8 : undefined}
                  maxLength={72}
                  required
                />
                {mode === 'register' && (
                  <p className="field-hint">Use 8 or more characters.</p>
                )}

                {error && (
                  <div
                    className={`form-message${alreadyRegistered ? ' is-info' : ''}`}
                    role="alert"
                  >
                    <span>{error}</span>
                    {alreadyRegistered && (
                      <button
                        type="button"
                        className="button button--text"
                        disabled={busy}
                        onClick={() => {
                          navigate('/login')
                          setError('')
                          setAlreadyRegistered(false)
                          submitAuth(null, 'login')
                        }}
                      >
                        Log in with these details
                      </button>
                    )}
                  </div>
                )}

                <button
                  className="button button--primary button--block"
                  type="submit"
                  disabled={busy}
                >
                  {busy
                    ? mode === 'register' ? 'Creating account…' : 'Logging in…'
                    : mode === 'register' ? 'Create your account' : 'Log in'}
                </button>
              </form>
            </>
          )}
        </div>
        {!pageReady && (
          <p role="status">
            Preparing sign-in…
          </p>
        )}
      </section>
    </main>
  )
}

export default AuthPage
