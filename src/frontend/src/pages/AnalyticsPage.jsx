import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import {
  buildShortUrl,
  extractHostname,
  fetchUserLinks,
  formatShortDate,
} from '../lib/links.js'
import { loadPreferences, subscribePreferences } from '../lib/preferences.js'

function AnalyticsPage() {
  const [links, setLinks] = useState([])
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState('most_clicks')
  const [preferences, setPreferences] = useState(() => loadPreferences())
  const [copiedId, setCopiedId] = useState(null)
  const copyTimerRef = useRef(null)
  const mountedRef = useRef(true)

  const loadLinks = useCallback(async () => {
    setStatus('loading')
    setError('')
    try {
      const items = await fetchUserLinks()
      if (!mountedRef.current) return
      setLinks(Array.isArray(items) ? items : [])
      setStatus('ready')
    } catch (err) {
      if (!mountedRef.current) return
      setError(err?.message || 'Could not load analytics.')
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    fetchUserLinks()
      .then((items) => {
        if (!mountedRef.current) return
        setLinks(Array.isArray(items) ? items : [])
        setStatus('ready')
      })
      .catch((err) => {
        if (!mountedRef.current) return
        setError(err?.message || 'Could not load analytics.')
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

  const linksWithClicks = useMemo(
    () => links.filter((item) => (item.clicks ?? 0) > 0).length,
    [links],
  )

  const averageClicks = useMemo(
    () => (links.length > 0 ? (totalClicks / links.length).toFixed(1) : '0.0'),
    [links.length, totalClicks],
  )

  const topPerformer = useMemo(() => {
    let best = null
    for (const item of links) {
      const clicks = item.clicks ?? 0
      if (clicks > 0 && (!best || clicks > (best.clicks ?? 0))) {
        best = item
      }
    }
    return best
  }, [links])

  const topLinks = useMemo(() => {
    return [...links]
      .sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0))
      .slice(0, 5)
  }, [links])

  const topDomains = useMemo(() => {
    const byDomain = new Map()
    for (const item of links) {
      const domain = extractHostname(item.url) || 'unknown'
      const existing = byDomain.get(domain) || { domain, count: 0, clicks: 0 }
      existing.count += 1
      existing.clicks += item.clicks ?? 0
      byDomain.set(domain, existing)
    }
    return [...byDomain.values()]
      .sort((a, b) => {
        if (b.clicks !== a.clicks) return b.clicks - a.clicks
        return b.count - a.count
      })
      .slice(0, 6)
  }, [links])

  const filteredAndSortedLinks = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const filtered = normalized
      ? links.filter((item) => {
          const code = String(item.id || '').toLowerCase()
          const dest = String(item.url || '').toLowerCase()
          return code.includes(normalized) || dest.includes(normalized)
        })
      : links

    return [...filtered].sort((a, b) => {
      if (sortBy === 'fewest_clicks') {
        return (a.clicks ?? 0) - (b.clicks ?? 0)
      }
      if (sortBy === 'newest') {
        const timeA = a.created_at ? new Date(a.created_at).getTime() : 0
        const timeB = b.created_at ? new Date(b.created_at).getTime() : 0
        return timeB - timeA
      }
      return (b.clicks ?? 0) - (a.clicks ?? 0)
    })
  }, [links, query, sortBy])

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

  const isCompact = preferences?.density === 'compact'
  const tableClassName = isCompact ? 'ws-table ws-table--compact' : 'ws-table'

  return (
    <div className="ws-page">
      <header className="ws-header">
        <div className="ws-header-copy">
          <h1 className="ws-title">Analytics</h1>
          <p className="ws-subtitle">
            Tracking {links.length} {links.length === 1 ? 'link' : 'links'} and{' '}
            {totalClicks} total {totalClicks === 1 ? 'click' : 'clicks'}.
          </p>
        </div>
        <div className="ws-header-actions">
          <button
            type="button"
            className="button button--secondary button--small"
            onClick={loadLinks}
            disabled={status === 'loading'}
          >
            {status === 'loading' ? 'Refreshing…' : 'Refresh'}
          </button>
          <Link className="button button--primary button--small" to="/">
            Shorten a link
          </Link>
        </div>
      </header>

      {status === 'loading' && links.length === 0 ? (
        <section className="ws-panel">
          <div className="ws-empty">Loading analytics…</div>
        </section>
      ) : status === 'error' && links.length === 0 ? (
        <section className="ws-panel">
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
        </section>
      ) : links.length === 0 ? (
        <section className="ws-panel">
          <div className="ws-empty">
            <p>You haven&apos;t created any short links yet.</p>
            <Link className="button button--primary" to="/">
              Create your first link
            </Link>
          </div>
        </section>
      ) : (
        <>
          {status === 'error' && error && (
            <p className="ws-note" role="alert">
              {error}
            </p>
          )}

          <section className="ws-stats" aria-label="Key metrics">
            <div className="ws-stat">
              <span className="ws-stat-label">Total clicks</span>
              <strong className="ws-stat-value">{totalClicks}</strong>
            </div>
            <div className="ws-stat">
              <span className="ws-stat-label">Links created</span>
              <strong className="ws-stat-value">{links.length}</strong>
              <span className="ws-stat-meta">
                {linksWithClicks} with clicks
              </span>
            </div>
            <div className="ws-stat">
              <span className="ws-stat-label">Average clicks</span>
              <strong className="ws-stat-value">{averageClicks}</strong>
            </div>
            <div className="ws-stat">
              <span className="ws-stat-label">Top performer</span>
              <strong className="ws-stat-value">
                {topPerformer ? `/s/${topPerformer.id}` : '—'}
              </strong>
              {topPerformer && (
                <span className="ws-stat-meta">
                  {topPerformer.clicks}{' '}
                  {topPerformer.clicks === 1 ? 'click' : 'clicks'}
                </span>
              )}
            </div>
          </section>

          <section className="ws-grid-2" aria-label="Link breakdowns">
            <div className="ws-panel">
              <div className="ws-panel-header">
                <h2 className="ws-panel-title">Top links</h2>
              </div>
              <ul className="ws-bar-list">
                {topLinks.map((link) => {
                  const clicks = link.clicks ?? 0
                  const pct = totalClicks > 0 ? (clicks / totalClicks) * 100 : 0
                  return (
                    <li key={link.id} className="ws-bar-item">
                      <div className="ws-bar-head">
                        <span>
                          <a
                            className="ws-short-link"
                            href={buildShortUrl(link.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            /s/{link.id}
                          </a>{' '}
                          <span className="ws-stat-meta">
                            {extractHostname(link.url)}
                          </span>
                        </span>
                        <span className="ws-num">
                          {clicks} ({pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="ws-bar-track">
                        <div
                          className="ws-bar-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>

            <div className="ws-panel">
              <div className="ws-panel-header">
                <h2 className="ws-panel-title">Destination domains</h2>
              </div>
              <ul className="ws-domain-list">
                {topDomains.map((item) => {
                  const pct =
                    totalClicks > 0 ? (item.clicks / totalClicks) * 100 : 0
                  return (
                    <li key={item.domain} className="ws-domain-item">
                      <div className="ws-bar-head">
                        <span>
                          <strong>{item.domain}</strong>{' '}
                          <span className="ws-stat-meta">
                            {item.count} {item.count === 1 ? 'link' : 'links'}
                          </span>
                        </span>
                        <span className="ws-num">
                          {item.clicks} {item.clicks === 1 ? 'click' : 'clicks'}
                        </span>
                      </div>
                      <div className="ws-bar-track">
                        <div
                          className="ws-bar-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          </section>

          <section className="ws-panel" aria-labelledby="analytics-table-heading">
            <div className="ws-panel-header">
              <h2 id="analytics-table-heading" className="ws-panel-title">
                All links
              </h2>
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
                  <select
                    className="form-control ws-select"
                    aria-label="Sort links"
                    value={sortBy}
                    onChange={(event) => setSortBy(event.target.value)}
                  >
                    <option value="most_clicks">Most clicks</option>
                    <option value="fewest_clicks">Fewest clicks</option>
                    <option value="newest">Newest first</option>
                  </select>
                </div>
              </div>
            </div>

            {actionError && (
              <p className="ws-note" role="alert">
                {actionError}
              </p>
            )}

            {filteredAndSortedLinks.length === 0 ? (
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
                      <th className="ws-num">Share</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAndSortedLinks.map((link) => {
                      const clicks = link.clicks ?? 0
                      const sharePct =
                        totalClicks > 0
                          ? ((clicks / totalClicks) * 100).toFixed(1)
                          : '0.0'
                      return (
                        <tr key={link.id}>
                          <td>
                            <a
                              className="ws-short-link"
                              href={buildShortUrl(link.id)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              /s/{link.id}
                            </a>
                          </td>
                          <td>
                            <div>{extractHostname(link.url)}</div>
                            <div className="ws-dest-url" title={link.url}>
                              {link.url}
                            </div>
                          </td>
                          <td>{formatShortDate(link.created_at)}</td>
                          <td className="ws-num">{clicks}</td>
                          <td className="ws-num">{sharePct}%</td>
                          <td className="ws-row-actions">
                            <button
                              type="button"
                              className="button button--secondary button--xs"
                              onClick={() => handleCopy(link.id)}
                            >
                              {copiedId === link.id ? 'Copied' : 'Copy'}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <p className="ws-note">
        Click totals update in real time on every redirect. Time-series trends,
        referrers, and geography can be added once click event logging is
        enabled.
      </p>
    </div>
  )
}

export default AnalyticsPage
