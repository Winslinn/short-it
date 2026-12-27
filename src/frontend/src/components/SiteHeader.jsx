import { useEffect, useRef, useState } from 'react'
import Link from './Link.jsx'
import { clearAccessToken, refreshSession } from '../lib/auth.js'

const menuLinks = [
  { to: '/analytics', label: 'Analytics' },
  { to: '/settings', label: 'Settings' },
]

function SiteHeader({ currentPath = '/' }) {
  const [account, setAccount] = useState(null)
  const [accountChecked, setAccountChecked] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [accountError, setAccountError] = useState('')
  const accountMenu = useRef(null)

  useEffect(() => {
    let active = true
    const updateSession = (event) => {
      if (!active) return
      setAccount(event.detail?.user || null)
      setAccountChecked(true)
    }

    window.addEventListener('shortit:session', updateSession)

    refreshSession()
      .then((session) => {
        updateSession({ detail: session })
      })
      .catch(() => {
        updateSession({ detail: null })
      })

    return () => {
      active = false
      window.removeEventListener('shortit:session', updateSession)
    }
  }, [])

  useEffect(() => {
    function closeAccountMenu(event) {
      if (accountMenu.current && !accountMenu.current.contains(event.target)) {
        accountMenu.current.open = false
      }
    }

    document.addEventListener('pointerdown', closeAccountMenu)
    return () => document.removeEventListener('pointerdown', closeAccountMenu)
  }, [])

  function closeMenu() {
    if (accountMenu.current) accountMenu.current.open = false
  }

  async function logout() {
    setLoggingOut(true)
    setAccountError('')
    try {
      const response = await fetch('/users/logout', {
        method: 'POST',
        credentials: 'include',
      })
      if (!response.ok) throw new Error('Logout request failed.')
      clearAccessToken()
      setAccount(null)
      closeMenu()
    } catch {
      setAccountError('Could not log out. Please try again.')
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <header className="site-header" aria-label="Short it">
      <Link className="site-brand" to="/" aria-label="Short it home">
        <picture>
          <source
            media="(prefers-color-scheme: dark)"
            srcSet="/brand/short-it-horizontal-dark.svg"
          />
          <img src="/brand/short-it-horizontal.svg" alt="Short it" />
        </picture>
      </Link>
      <nav className="site-actions" aria-label="Account">
        {!accountChecked ? (
          <span aria-hidden="true" />
        ) : account ? (
          <details className="account-menu" ref={accountMenu}>
            <summary aria-label={`Account menu for ${account.email}`}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 20a6 6 0 0 0-12 0" />
                <circle cx="12" cy="10" r="4" />
              </svg>
              <span title={account.email}>
                {account.email}
              </span>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <ul>
              {accountError && (
                <li role="alert">
                  {accountError}
                </li>
              )}
              {menuLinks.map(({ to, label }) => {
                const isActive = currentPath === to
                return (
                  <li key={to}>
                    <Link
                      to={to}
                      className={isActive ? 'is-active' : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={closeMenu}
                    >
                      {label}
                    </Link>
                  </li>
                )
              })}
              <li className="account-menu-divider">
                <button type="button" onClick={logout} disabled={loggingOut}>
                  {loggingOut ? 'Logging out…' : 'Log out'}
                </button>
              </li>
            </ul>
          </details>
        ) : (
          <>
            <Link to="/login">
              Log In
            </Link>
            <Link className="button button--primary button--small" to="/signup">
              Sign Up
            </Link>
          </>
        )}
      </nav>
    </header>
  )
}

export default SiteHeader
