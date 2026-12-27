import { useEffect, useMemo, useRef, useState } from 'react'
import SiteHeader from '../components/SiteHeader.jsx'
import { authenticatedFetch } from '../lib/auth.js'
import { loadTurnstile, turnstileSiteKey } from '../lib/turnstile.js'

const initialState = {
  status: 'idle',
  shortUrl: '',
  error: '',
}

function ShortenerPage() {
  const [url, setUrl] = useState('')
  const [result, setResult] = useState(initialState)
  const [copied, setCopied] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileError, setTurnstileError] = useState('')
  const [widgetReady, setWidgetReady] = useState(false)
  const widgetContainer = useRef(null)
  const widgetId = useRef(null)

  const canSubmit = useMemo(() => {
    return (
      url.trim().length > 0 &&
      widgetReady &&
      Boolean(turnstileToken) &&
      result.status !== 'loading'
    )
  }, [url, widgetReady, turnstileToken, result.status])

  useEffect(() => {
    let mounted = true

    loadTurnstile()
      .then((turnstile) => {
        if (!mounted || !widgetContainer.current) return
        widgetId.current = turnstile.render(widgetContainer.current, {
          sitekey: turnstileSiteKey,
          action: 'shorten',
          appearance: 'always',
          callback: (token) => {
            setTurnstileToken(token)
            setTurnstileError('')
          },
          'expired-callback': () => setTurnstileToken(''),
          'error-callback': () => {
            setResult(initialState)
            setTurnstileToken('')
            setTurnstileError('Security check failed to load. Please try again.')
          },
        })
        setWidgetReady(true)
      })
      .catch(() => {
        if (mounted) setTurnstileError('Security check could not load. Please refresh the page.')
      })

    return () => {
      mounted = false
      if (widgetId.current !== null && window.turnstile) {
        window.turnstile.remove(widgetId.current)
        widgetId.current = null
      }
    }
  }, [])

  async function submitUrl(submittedUrl, token) {
    setCopied(false)
    setResult({ ...initialState, status: 'loading' })
    let shortened = false

    try {
      const response = await authenticatedFetch('/links/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: submittedUrl,
          turnstile_token: token,
        }),
      })

      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        throw new Error(data.detail || 'Could not shorten this link.')
      }

      if (typeof data.id !== 'string' || !data.id) {
        throw new Error('The server returned an invalid shortened link.')
      }

      setResult({
        status: 'success',
        shortUrl: new URL(`/s/${encodeURIComponent(data.id)}`, window.location.origin).href,
        error: '',
      })
      shortened = true
    } catch (error) {
      setResult({
        status: 'error',
        shortUrl: '',
        error: error.message,
      })
    } finally {
      setTurnstileToken('')
      if (!shortened && widgetId.current !== null && window.turnstile) {
        window.turnstile.reset(widgetId.current)
      }
    }
  }

  function handleUrlChange(event) {
    setUrl(event.target.value)
    if (result.status === 'success') {
      setResult(initialState)
      setCopied(false)
      if (widgetId.current !== null && window.turnstile) {
        window.turnstile.reset(widgetId.current)
      }
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    setCopied(false)
    setTurnstileError('')
    if (!turnstileToken) {
      setTurnstileError('Complete the security check before shortening a link.')
      return
    }
    submitUrl(url.trim(), turnstileToken)
  }

  async function copyShortUrl() {
    if (!result.shortUrl) return

    await navigator.clipboard.writeText(result.shortUrl)
    setCopied(true)
  }

  return (
    <main className="site-shell">
      <SiteHeader currentPath="/" />

      <section className="page-layout page-layout--split" id="shortener">
        <div className="page-intro">
          <h1 className="page-title">Shorten links. Keep things simple.</h1>
          <p className="page-lead">
            Paste a long URL, get a short link, and share it wherever every
            character counts.
          </p>
        </div>

        <form className="card" onSubmit={handleSubmit}>
          <label htmlFor="url">Long URL</label>
          <div className="form-row">
            <input
              id="url"
              className="form-control"
              name="url"
              type="url"
              placeholder="https://example.com/very/long/link"
              value={url}
              onChange={handleUrlChange}
              required
            />
            <button
              className="button button--primary"
              type="submit"
              disabled={!canSubmit}
            >
              {result.status === 'loading' ? 'Shortening...' : 'Shorten'}
            </button>
          </div>

          <div className="turnstile-widget" ref={widgetContainer} />
          {turnstileError && (
            <p role="alert">
              {turnstileError}
            </p>
          )}

          {result.status === 'success' && (
            <div className="result-card" role="status">
              <span>{result.shortUrl}</span>
              <button type="button" className="button button--primary" onClick={copyShortUrl}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}

          {result.status === 'error' && (
            <p role="alert">
              {result.error}
            </p>
          )}
        </form>
      </section>
    </main>
  )
}

export default ShortenerPage
