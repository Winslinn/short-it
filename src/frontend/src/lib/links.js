import { authenticatedFetch } from './auth.js'

function getErrorMessage(data, fallback) {
  const detail = data?.detail ?? data?.error
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg
  if (detail?.message) return detail.message
  return fallback
}

export function buildShortUrl(code) {
  return new URL(`/s/${encodeURIComponent(code)}`, window.location.origin).href
}

export function extractHostname(url) {
  if (typeof url !== 'string' || !url) return '—'
  try {
    return new URL(url).hostname || '—'
  } catch {
    return '—'
  }
}

export function formatShortDate(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

export async function fetchUserLinksWithQuota() {
  const response = await authenticatedFetch('/links/')
  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    const error = new Error(getErrorMessage(data, 'Could not load links.'))
    error.status = response.status
    throw error
  }

  if (Array.isArray(data)) {
    return { links: data, quota: null }
  }

  return {
    links: Array.isArray(data?.links) ? data.links : [],
    quota: data?.quota && typeof data.quota === 'object' ? data.quota : null,
  }
}

export async function fetchUserLinks() {
  const { links } = await fetchUserLinksWithQuota()
  return links
}

export async function createShortLink({ url, turnstileToken }) {
  const payload = turnstileToken
    ? { url, turnstile_token: turnstileToken }
    : { url }

  const response = await authenticatedFetch('/links/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    const error = new Error(getErrorMessage(data, 'Could not shorten this link.'))
    error.status = response.status
    throw error
  }

  if (typeof data.id !== 'string' || !data.id) {
    throw new Error('The server returned an invalid shortened link.')
  }

  return data
}

export async function deleteShortLink(code) {
  const response = await authenticatedFetch(`/links/${encodeURIComponent(code)}`, {
    method: 'DELETE',
  })

  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    const error = new Error(getErrorMessage(data, 'Could not delete link.'))
    error.status = response.status
    throw error
  }

  if (response.status === 204) return null
  return response.json().catch(() => null)
}
