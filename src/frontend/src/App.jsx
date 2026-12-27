import { useEffect, useState } from 'react'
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
  const [authState, setAuthState] = useState({ pathname: null, status: 'idle' })
  const isProtected = PROTECTED_PATHS.has(pathname)

  useEffect(() => subscribeNavigation(setPathname), [])

  useEffect(() => {
    if (!isProtected) return undefined

    let active = true
    const redirectToLogin = () => {
      navigate(`/login?next=${encodeURIComponent(pathname)}`, { replace: true })
    }

    refreshSession()
      .then((data) => {
        if (!active) return
        if (!data) {
          setAuthState({ pathname, status: 'unauthenticated' })
          redirectToLogin()
          return
        }
        setAuthState({ pathname, status: 'authenticated' })
      })
      .catch(() => {
        if (!active) return
        setAuthState({ pathname, status: 'unauthenticated' })
        redirectToLogin()
      })

    return () => {
      active = false
    }
  }, [isProtected, pathname])

  useEffect(() => {
    if (!isProtected || authState.pathname !== pathname || authState.status !== 'authenticated') {
      return undefined
    }

    const handleSessionChange = (event) => {
      if (!event.detail) {
        setAuthState({ pathname, status: 'unauthenticated' })
        navigate(`/login?next=${encodeURIComponent(pathname)}`, { replace: true })
      }
    }

    window.addEventListener('shortit:session', handleSessionChange)
    return () => {
      window.removeEventListener('shortit:session', handleSessionChange)
    }
  }, [isProtected, authState, pathname])

  if (pathname === '/signup' || pathname === '/login' || pathname === '/auth') {
    return (
      <AuthPage
        mode={pathname === '/login' ? 'login' : 'register'}
      />
    )
  }

  if (isProtected) {
    if (authState.pathname !== pathname || authState.status !== 'authenticated') {
      return null
    }
    if (pathname === '/analytics') return <AnalyticsPage />
    if (pathname === '/settings') return <SettingsPage />
  }

  return <ShortenerPage />
}

export default App
