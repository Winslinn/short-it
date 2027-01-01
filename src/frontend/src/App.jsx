import { useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import './styles/App.css'
import './styles/Workspace.css'
import SiteLayout from './components/SiteLayout.jsx'
import { refreshSession } from './lib/auth.js'
import AnalyticsPage from './pages/AnalyticsPage.jsx'
import AuthPage from './pages/AuthPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import ShortenerPage from './pages/ShortenerPage.jsx'

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return null
}

function HomeRoute({ authStatus }) {
  useEffect(() => {
    if (authStatus === 'idle') {
      refreshSession().catch(() => {})
    }
  }, [authStatus])

  if (authStatus === 'idle') {
    return null
  }
  if (authStatus === 'authenticated') {
    return <DashboardPage />
  }
  return <ShortenerPage />
}

function RequireAuth({ authStatus }) {
  const location = useLocation()
  const navigate = useNavigate()
  const wasAuthenticatedRef = useRef(authStatus === 'authenticated')

  useEffect(() => {
    const next = `${location.pathname}${location.search}`
    const redirectToLogin = () => {
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true })
    }

    if (authStatus === 'authenticated') {
      wasAuthenticatedRef.current = true
      return undefined
    }

    if (wasAuthenticatedRef.current) {
      redirectToLogin()
      return undefined
    }

    let active = true
    refreshSession()
      .then((data) => {
        if (!active) return
        if (!data) redirectToLogin()
      })
      .catch(() => {
        if (!active) return
        redirectToLogin()
      })

    return () => {
      active = false
    }
  }, [authStatus, location.pathname, location.search, navigate])

  if (authStatus !== 'authenticated') {
    return null
  }

  return <Outlet />
}

function App() {
  const [authStatus, setAuthStatus] = useState('idle')

  useEffect(() => {
    const handleSessionChange = (event) => {
      setAuthStatus(event.detail ? 'authenticated' : 'unauthenticated')
    }

    window.addEventListener('shortit:session', handleSessionChange)
    return () => {
      window.removeEventListener('shortit:session', handleSessionChange)
    }
  }, [])

  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="register" />} />
        <Route path="/auth" element={<AuthPage mode="register" />} />

        <Route element={<SiteLayout />}>
          <Route path="/" element={<HomeRoute authStatus={authStatus} />} />
          <Route path="/dashboard" element={<Navigate to="/" replace />} />
          <Route element={<RequireAuth authStatus={authStatus} />}>
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export default App
