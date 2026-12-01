import { useEffect, useState } from 'react'
import './styles/App.css'
import { subscribeNavigation } from './lib/navigation.js'
import AuthPage from './pages/AuthPage.jsx'
import ShortenerPage from './pages/ShortenerPage.jsx'

function App() {
  const [pathname, setPathname] = useState(window.location.pathname)

  useEffect(() => subscribeNavigation(setPathname), [])

  if (pathname === '/signup' || pathname === '/login' || pathname === '/auth') {
    return (
      <AuthPage
        mode={pathname === '/login' ? 'login' : 'register'}
      />
    )
  }

  return <ShortenerPage />
}

export default App
