import { useEffect, useRef, useState } from 'react'
import './styles/App.css'
import { refreshSession } from './lib/auth.js'
import { navigate, subscribeNavigation } from './lib/navigation.js'
import AnalyticsPage from './pages/AnalyticsPage.jsx'
import AuthPage from './pages/AuthPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import ShortenerPage from './pages/ShortenerPage.jsx'

const PROTECTED_PATHS = new Set(['/analytics', '/settings'])

function App() {
  const [pathname, setPathname] = useState(window.location.pathname)
  const [authStatus, setAuthStatus] = useState('idle')
  const authStatusRef = useRef('idle')
  const isProtected = PROTECTED_PATHS.has(pathname)

  useEffect(() => subscribeNavigation(setPathname), [])

  useEffect(() => {
    const handleSessionChange = (event) => {
      if (event.detail) {
        authStatusRef.current = 'authenticated'
        setAuthStatus('authenticated')
        return
      }

      const wasAuthenticated = authStatusRef.current === 'authenticated'
      authStatusRef.current = 'unauthenticated'
      setAuthStatus('unauthenticated')
      if (wasAuthenticated && PROTECTED_PATHS.has(window.location.pathname)) {
        navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`, { replace: true })
      }
    }

    window.addEventListener('shortit:session', handleSessionChange)
    return () => {
      window.removeEventListener('shortit:session', handleSessionChange)
    }
  }, [])

  useEffect(() => {
    if (!isProtected || authStatusRef.current === 'authenticated') return undefined

    let active = true
    const redirectToLogin = () => {
      navigate(`/login?next=${encodeURIComponent(pathname)}`, { replace: true })
    }

    refreshSession()
      .then((data) => {
        if (!active) return
        if (!data) {
          authStatusRef.current = 'unauthenticated'
          setAuthStatus('unauthenticated')
          redirectToLogin()
          return
        }
        authStatusRef.current = 'authenticated'
        setAuthStatus('authenticated')
      })
      .catch(() => {
        if (!active) return
        authStatusRef.current = 'unauthenticated'
        setAuthStatus('unauthenticated')
        redirectToLogin()
      })

    return () => {
      active = false
    }
  }, [isProtected, pathname])

  if (pathname === '/signup' || pathname === '/login' || pathname === '/auth') {
    return (
      <AuthPage
        mode={pathname === '/login' ? 'login' : 'register'}
      />
    )
  }

  if (isProtected) {
    if (authStatus !== 'authenticated') {
      return null
    }
    if (pathname === '/analytics') return <AnalyticsPage />
    if (pathname === '/settings') return <SettingsPage />
  }

  return <ShortenerPage />
}

export default App
