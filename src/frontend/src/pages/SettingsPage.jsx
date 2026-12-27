import SiteHeader from '../components/SiteHeader.jsx'

function SettingsPage() {
  return (
    <main className="site-shell">
      <SiteHeader currentPath="/settings" />
      <section className="page-layout">
        <h1 className="page-title">Settings</h1>
      </section>
    </main>
  )
}

export default SettingsPage
