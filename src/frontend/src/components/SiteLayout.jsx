import { Outlet } from 'react-router'
import SiteHeader from './SiteHeader.jsx'

function SiteLayout() {
  return (
    <main className="site-shell">
      <SiteHeader />
      <Outlet />
    </main>
  )
}

export default SiteLayout
