import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import LinkShortenerForm from '../components/LinkShortenerForm.jsx'
import {
  buildShortUrl,
  deleteShortLink,
  extractHostname,
  fetchUserLinksWithQuota,
  formatShortDate,
} from '../lib/links.js'
import { loadPreferences, subscribePreferences } from '../lib/preferences.js'

function DashboardPage() {
  const [links, setLinks] = useState([])
  const [quota, setQuota] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [query, setQuery] = useState('')
  const [preferences, setPreferences] = useState(() => loadPreferences())
  const [copiedId, setCopiedId] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const copyTimerRef = useRef(null)
  const mountedRef = useRef(true)

  const loadLinks = useCallback(async () => {
    setStatus('loading')
    setError('')
    try {
      const data = await fetchUserLinksWithQuota()
      if (!mountedRef.current) return
      setLinks(Array.isArray(data?.links) ? data.links : [])
      setQuota(data?.quota ?? null)
      setStatus('ready')
    } catch (err) {
      if (!mountedRef.current) return
      setError(err?.message || 'Could not load your links.')
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    fetchUserLinksWithQuota()
      .then((data) => {
        if (!mountedRef.current) return
        setLinks(Array.isArray(data?.links) ? data.links : [])
        setQuota(data?.quota ?? null)
        setStatus('ready')
      })
      .catch((err) => {
        if (!mountedRef.current) return
        setError(err?.message || 'Could not load your links.')
        setStatus('error')
      })
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => subscribePreferences(setPreferences), [])

  const totalClicks = useMemo(
    () => links.reduce((sum, item) => sum + (item.clicks ?? 0), 0),
    [links],
  )

  const topLink = useMemo(() => {
    let best = null
    for (const item of links) {
      const clicks = item.clicks ?? 0
      if (clicks > 0 && (!best || clicks > (best.clicks ?? 0))) {
        best = item
      }
    }
    return best
  }, [links])

  const filteredLinks = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return links
    return links.filter((item) => {
      const code = String(item.id || '').toLowerCase()
      const dest = String(item.url || '').toLowerCase()
      return code.includes(normalized) || dest.includes(normalized)
    })
  }, [links, query])

  function handleLinkCreated(newLink) {
    if (!newLink || !newLink.id) return
    setLinks((prev) => [newLink, ...prev.filter((item) => item.id !== newLink.id)])
    setQuota((prev) =>
      prev
        ? {
            ...prev,
            used: prev.used + 1,
            remaining: Math.max(0, prev.remaining - 1),
          }
        : prev,
    )
    setStatus('ready')
    setError('')
  }

  async function handleCopy(linkId) {
    setActionError('')
    try {
      await navigator.clipboard.writeText(buildShortUrl(linkId))
      if (!mountedRef.current) return
      setCopiedId(linkId)
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setCopiedId(null)
        }
        copyTimerRef.current = null
      }, 2000)
    } catch {
      if (mountedRef.current) {
        setActionError('Could not copy link to clipboard.')
      }
    }
  }

  async function handleDelete(linkId) {
    setDeletingId(linkId)
    setActionError('')
    try {
      await deleteShortLink(linkId)
      if (!mountedRef.current) return
      setLinks((prev) => prev.filter((item) => item.id !== linkId))
      setConfirmDeleteId(null)
    } catch (err) {
      if (!mountedRef.current) return
      setActionError(err?.message || 'Could not delete link.')
    } finally {
      if (mountedRef.current) {
        setDeletingId(null)
      }
    }
  }

  const isCompact = preferences?.density === 'compact'
  const tableClassName = isCompact ? 'ws-table ws-table--compact' : 'ws-table'

  return (
    <div className="ws-page">
        <section className="ws-stats" aria-label="Workspace summary">
          <div className="ws-stat">
            <span className="ws-stat-label">Total links</span>
            <strong className="ws-stat-value">{links.length}</strong>
          </div>
          <div className="ws-stat">
            <span className="ws-stat-label">Total clicks</span>
            <strong className="ws-stat-value">{totalClicks}</strong>
          </div>
          <div className="ws-stat">
            <span className="ws-stat-label">Top link</span>
            <strong className="ws-stat-value">
              {topLink ? `/s/${topLink.id}` : 'No clicks yet'}
            </strong>
            {topLink && (
              <span className="ws-stat-meta">
                {topLink.clicks} {topLink.clicks === 1 ? 'click' : 'clicks'} ·{' '}
                {extractHostname(topLink.url)}
              </span>
            )}
          </div>
        </section>

        <div className="ws-shortener-group">
          <section className="ws-panel ws-shortener-panel" aria-label="Shorten a link">
            <LinkShortenerForm
              onCreated={handleLinkCreated}
              quota={quota}
              onQuotaExceeded={loadLinks}
            />
          </section>
          {quota && typeof quota.limit === 'number' && typeof quota.remaining === 'number' && (
            <p className={`ws-quota-note${quota.remaining <= 0 ? ' ws-quota-note--limit' : ''}`}>
              {quota.remaining <= 0
                ? `Monthly limit reached (0 of ${quota.limit} free links left this month)`
                : `${quota.remaining} of ${quota.limit} free links left this month`}
            </p>
          )}
        </div>

        <section className="ws-panel" aria-labelledby="dashboard-links-heading">
          <div className="ws-panel-header">
            <div>
              <h2 id="dashboard-links-heading" className="ws-panel-title">
                Recent links
              </h2>
              <p className="ws-panel-subtitle">
                {links.length} {links.length === 1 ? 'link' : 'links'}
              </p>
            </div>
            <div className="ws-panel-controls">
              <div className="ws-toolbar">
                <input
                  type="search"
                  className="form-control ws-search"
                  placeholder="Search by code or URL…"
                  aria-label="Search links"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            </div>
          </div>

          {actionError && (
            <p className="ws-note" role="alert">
              {actionError}
            </p>
          )}

          {status === 'loading' ? (
            <div className="ws-empty">Loading your links…</div>
          ) : status === 'error' ? (
            <div className="ws-empty" role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="button button--secondary button--small"
                onClick={loadLinks}
              >
                Retry
              </button>
            </div>
          ) : links.length === 0 ? (
            <div className="ws-empty">
              No short links yet. Create one above to get started.
            </div>
          ) : filteredLinks.length === 0 ? (
            <div className="ws-empty">
              No links match &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <div className="ws-table-wrap">
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th>Short link</th>
                    <th>Destination</th>
                    <th>Created</th>
                    <th className="ws-num">Clicks</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLinks.map((link) => {
                    const shortUrl = buildShortUrl(link.id)
                    const hostname = extractHostname(link.url)
                    const isConfirming = confirmDeleteId === link.id
                    const isDeleting = deletingId === link.id

                    return (
                      <tr key={link.id}>
                        <td>
                          <a
                            className="ws-short-link"
                            href={shortUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            /s/{link.id}
                          </a>
                        </td>
                        <td>
                          <div>{hostname}</div>
                          <div className="ws-dest-url" title={link.url}>
                            {link.url}
                          </div>
                        </td>
                        <td>{formatShortDate(link.created_at)}</td>
                        <td className="ws-num">{link.clicks ?? 0}</td>
                        <td className="ws-row-actions">
                          <button
                            type="button"
                            className="button button--secondary button--xs"
                            onClick={() => handleCopy(link.id)}
                          >
                            {copiedId === link.id ? 'Copied' : 'Copy'}
                          </button>
                          {isConfirming ? (
                            <span className="ws-inline-confirm">
                              <button
                                type="button"
                                className="button button--danger button--xs"
                                onClick={() => handleDelete(link.id)}
                                disabled={isDeleting}
                              >
                                {isDeleting ? 'Deleting…' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                className="button button--secondary button--xs"
                                onClick={() => setConfirmDeleteId(null)}
                                disabled={isDeleting}
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="button button--danger button--xs"
                              onClick={() => setConfirmDeleteId(link.id)}
                            >
                              Delete
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
  )
}

export default DashboardPage
