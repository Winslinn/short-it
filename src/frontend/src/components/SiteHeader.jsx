import { useEffect, useRef, useState } from 'react'
import { Link, NavLink } from 'react-router'
import { clearAccessToken, refreshSession } from '../lib/auth.js'
import { getResolvedTheme, subscribeTheme, toggleTheme } from '../lib/theme.js'

const menuLinks = [
  { to: '/analytics', label: 'Analytics' },
  { to: '/settings', label: 'Settings' },
]

function SiteHeader() {
  const [account, setAccount] = useState(null)
  const [accountChecked, setAccountChecked] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [accountError, setAccountError] = useState('')
  const [theme, setTheme] = useState(() => getResolvedTheme())
  const accountMenu = useRef(null)

  useEffect(() => subscribeTheme(setTheme), [])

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
        <img
          src={theme === 'dark' ? '/brand/short-it-horizontal-dark.svg' : '/brand/short-it-horizontal.svg'}
          alt="Short it"
        />
      </Link>
      {account && (
        <nav className="site-nav" aria-label="Workspace">
          {menuLinks.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => (isActive ? 'is-active' : undefined)}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      )}
      <nav className="site-actions" aria-label="Account">
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2" />
              <path d="M12 20v2" />
              <path d="m4.93 4.93 1.41 1.41" />
              <path d="m17.66 17.66 1.41 1.41" />
              <path d="M2 12h2" />
              <path d="M20 12h2" />
              <path d="m6.34 17.66-1.41 1.41" />
              <path d="m19.07 4.93-1.41 1.41" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          )}
        </button>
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
                {account.display_name?.trim() || account.email}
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
              {menuLinks.map(({ to, label }) => (
                <li key={to} className="account-menu-mobile-link">
                  <NavLink
                    to={to}
                    className={({ isActive }) => (isActive ? 'is-active' : undefined)}
                    onClick={closeMenu}
                  >
                    {label}
                  </NavLink>
                </li>
              ))}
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
