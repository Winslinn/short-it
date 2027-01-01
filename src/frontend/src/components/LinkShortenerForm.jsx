import { useState } from 'react'
import { buildShortUrl, createShortLink } from '../lib/links.js'
import { loadPreferences } from '../lib/preferences.js'

const initialState = {
  status: 'idle',
  shortUrl: '',
  error: '',
}

function LinkShortenerForm({ onCreated, quota = null, onQuotaExceeded }) {
  const [url, setUrl] = useState('')
  const [result, setResult] = useState(initialState)
  const [copied, setCopied] = useState(false)

  const hasQuota = Boolean(
    quota && typeof quota.limit === 'number' && typeof quota.remaining === 'number',
  )
  const isLimitReached = hasQuota && quota.remaining <= 0
  const canSubmit =
    url.trim().length > 0 && result.status !== 'loading' && !isLimitReached

  async function submitUrl(submittedUrl) {
    setCopied(false)
    setResult({ ...initialState, status: 'loading' })

    try {
      const createdLink = await createShortLink({ url: submittedUrl })
      const shortUrl = buildShortUrl(createdLink.id)

      setResult({
        status: 'success',
        shortUrl,
        error: '',
      })

      if (loadPreferences().autoCopy) {
        try {
          await navigator.clipboard?.writeText(shortUrl)
          setCopied(true)
        } catch {
          // Silently ignore clipboard rejection.
        }
      }

      onCreated?.(createdLink)
    } catch (error) {
      if (error.status === 429) {
        onQuotaExceeded?.()
      }
      setResult({
        status: 'error',
        shortUrl: '',
        error: error.message || 'Could not shorten this link.',
      })
    }
  }

  function handleUrlChange(event) {
    setUrl(event.target.value)
    if (result.status === 'success') {
      setResult(initialState)
      setCopied(false)
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    setCopied(false)
    if (isLimitReached) return
    submitUrl(url.trim())
  }

  async function copyShortUrl() {
    if (!result.shortUrl) return
    try {
      await navigator.clipboard?.writeText(result.shortUrl)
      setCopied(true)
    } catch {
      // Silently ignore clipboard rejection.
    }
  }

  return (
    <form className="ws-shortener-form" onSubmit={handleSubmit}>
      <input
        id="ws-shortener-url"
        className="form-control"
        name="url"
        type="url"
        aria-label="Long URL"
        placeholder="https://example.com/very/long/link"
        value={url}
        onChange={handleUrlChange}
        required
      />

      <button
        className="button button--primary"
        type="submit"
        disabled={!canSubmit || isLimitReached}
      >
        {result.status === 'loading' ? 'Creating...' : 'Create Link'}
      </button>

      {result.status === 'success' && (
        <div className="result-card" role="status">
          <a href={result.shortUrl} target="_blank" rel="noopener noreferrer">
            {result.shortUrl}
          </a>
          <button type="button" className="button button--primary" onClick={copyShortUrl}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}

      {result.status === 'error' && (
        <p className="ws-status-msg ws-status-msg--error" role="alert">
          {result.error}
        </p>
      )}
    </form>
  )
}

export default LinkShortenerForm
