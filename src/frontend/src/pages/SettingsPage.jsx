import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { authenticatedFetch, clearAccessToken, publishSessionUser } from '../lib/auth.js'
import { formatShortDate } from '../lib/links.js'
import { loadPreferences, savePreferences } from '../lib/preferences.js'

function getErrorMessage(detail, fallback) {
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg
  if (detail?.message) return detail.message
  return fallback
}

function SettingsPage() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadCount, setReloadCount] = useState(0)

  const [currentPassword, setCurrentPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [displayNameBusy, setDisplayNameBusy] = useState(false)
  const [displayNameStatus, setDisplayNameStatus] = useState(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordStatus, setPasswordStatus] = useState(null)

  const [preferences, setPreferences] = useState(() => loadPreferences())
  const [prefsSaved, setPrefsSaved] = useState(false)
  const prefsTimerRef = useRef(null)

  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false)
  const [logoutAllBusy, setLogoutAllBusy] = useState(false)
  const [logoutAllError, setLogoutAllError] = useState('')

  useEffect(() => {
    let active = true

    authenticatedFetch('/users/me')
      .then(async (response) => {
        if (response.status === 401) {
          if (active) navigate('/login?next=/settings', { replace: true })
          return
        }
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(getErrorMessage(data.detail, 'Unable to load account settings.'))
        }
        if (active) {
          setProfile(data)
          setDisplayName(data.display_name || '')
        }
      })
      .catch((error) => {
        if (!active) return
        if (error?.status === 401) {
          navigate('/login?next=/settings', { replace: true })
          return
        }
        setLoadError(error?.message || 'Unable to load account settings.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [navigate, reloadCount])

  useEffect(() => {
    return () => {
      if (prefsTimerRef.current !== null) {
        window.clearTimeout(prefsTimerRef.current)
      }
    }
  }, [])

  const updatePreference = useCallback((patch) => {
    const next = savePreferences(patch)
    setPreferences(next)
    setPrefsSaved(true)
    if (prefsTimerRef.current !== null) {
      window.clearTimeout(prefsTimerRef.current)
    }
    prefsTimerRef.current = window.setTimeout(() => {
      setPrefsSaved(false)
      prefsTimerRef.current = null
    }, 1800)
  }, [])

  async function handleDisplayNameSubmit(event) {
    event.preventDefault()
    setDisplayNameStatus(null)
    setDisplayNameBusy(true)

    try {
      const response = await authenticatedFetch('/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: displayName.trim() || null,
        }),
      })
      if (response.status === 401) {
        navigate('/login?next=/settings', { replace: true })
        return
      }
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setDisplayNameStatus({
          type: 'error',
          text: getErrorMessage(data.detail, 'Unable to update display name.'),
        })
        return
      }

      setProfile(data)
      setDisplayName(data.display_name || '')
      publishSessionUser(data)
      setDisplayNameStatus({
        type: 'success',
        text: 'Display name saved.',
      })
    } catch (error) {
      setDisplayNameStatus({
        type: 'error',
        text: error?.message || 'Unable to update display name.',
      })
    } finally {
      setDisplayNameBusy(false)
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault()
    setPasswordStatus(null)

    if (newPassword !== confirmPassword) {
      setPasswordStatus({
        type: 'error',
        text: 'New password and confirmation do not match.',
      })
      return
    }

    const hadPassword = Boolean(profile?.has_password)
    const payload = hadPassword
      ? { current_password: currentPassword, new_password: newPassword }
      : { new_password: newPassword }

    setPasswordBusy(true)
    try {
      const response = await authenticatedFetch('/users/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (response.status === 401) {
        navigate('/login?next=/settings', { replace: true })
        return
      }
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setPasswordStatus({
          type: 'error',
          text: getErrorMessage(data.detail, 'Unable to update password.'),
        })
        return
      }

      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setProfile((prev) => (prev ? { ...prev, has_password: true } : prev))
      setPasswordStatus({
        type: 'success',
        text: hadPassword ? 'Password updated.' : 'Password set.',
      })
    } catch (error) {
      setPasswordStatus({
        type: 'error',
        text: error?.message || 'Unable to update password.',
      })
    } finally {
      setPasswordBusy(false)
    }
  }

  async function handleLogoutAll() {
    setLogoutAllBusy(true)
    setLogoutAllError('')
    try {
      const response = await authenticatedFetch('/users/logout-all', {
        method: 'POST',
      })
      if (!response.ok && response.status !== 401) {
        const data = await response.json().catch(() => ({}))
        setLogoutAllError(
          getErrorMessage(data.detail, 'Unable to sign out of all devices.'),
        )
        return
      }
      clearAccessToken()
      navigate('/login', { replace: true })
    } catch (error) {
      if (error?.status === 401) {
        clearAccessToken()
        navigate('/login', { replace: true })
        return
      }
      setLogoutAllError(error?.message || 'Unable to sign out of all devices.')
    } finally {
      setLogoutAllBusy(false)
    }
  }

  return (
    <div className="ws-page">
      <header className="ws-header">
        <div className="ws-header-copy">
          <h1 className="ws-title">Settings</h1>
          <p className="ws-subtitle">
            Manage your account details, sign-in methods, and workspace preferences.
          </p>
        </div>
      </header>

      {loading && !profile && (
        <div className="ws-panel" role="status">
          Loading settings…
        </div>
      )}

      {!loading && loadError && !profile && (
        <div className="ws-panel stack">
          <p className="ws-status-msg ws-status-msg--error" role="alert">
            {loadError}
          </p>
          <div>
            <button
              className="button button--secondary button--small"
              type="button"
              onClick={() => {
                setLoading(true)
                setLoadError('')
                setReloadCount((count) => count + 1)
              }}
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {profile && (
        <div className="ws-settings">
          <section className="ws-settings-row" aria-labelledby="settings-account-heading">
            <div className="ws-settings-aside">
              <h2 id="settings-account-heading">Account</h2>
              <p>Your identity and registration details.</p>
            </div>
            <div className="ws-settings-body">
              <div className="ws-panel stack">
                <dl className="ws-kv-list">
                  <div className="ws-kv-row">
                    <dt>Email</dt>
                    <dd>
                      <span>{profile.email}</span>{' '}
                      <span className="ws-badge ws-badge--ok">Active</span>
                    </dd>
                  </div>
                  <div className="ws-kv-row">
                    <dt>Member since</dt>
                    <dd>{formatShortDate(profile.created_at)}</dd>
                  </div>
                </dl>

                <form className="stack" onSubmit={handleDisplayNameSubmit}>
                  <label htmlFor="settings-display-name">Display name</label>
                  <div className="ws-inline-form">
                    <input
                      id="settings-display-name"
                      className="form-control"
                      type="text"
                      maxLength={80}
                      placeholder={profile.email}
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      disabled={displayNameBusy}
                    />
                    <button
                      className="button button--primary button--small"
                      type="submit"
                      disabled={displayNameBusy}
                    >
                      {displayNameBusy ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                  <p className="field-hint">
                    Shown in the header instead of your email. Leave blank to show your email.
                  </p>
                  {displayNameStatus && (
                    <p
                      className={`ws-status-msg ${
                        displayNameStatus.type === 'success'
                          ? 'ws-status-msg--success'
                          : 'ws-status-msg--error'
                      }`}
                      role={displayNameStatus.type === 'error' ? 'alert' : 'status'}
                    >
                      {displayNameStatus.text}
                    </p>
                  )}
                </form>
              </div>
            </div>
          </section>

          <section className="ws-settings-row" aria-labelledby="settings-signin-heading">
            <div className="ws-settings-aside">
              <h2 id="settings-signin-heading">Sign-in &amp; password</h2>
              <p>Review connected methods or update your password.</p>
            </div>
            <div className="ws-settings-body">
              <div className="ws-panel stack">
                <dl className="ws-kv-list">
                  <div className="ws-kv-row">
                    <dt>Password</dt>
                    <dd>
                      {profile.has_password ? (
                        <span className="ws-badge ws-badge--ok">Configured</span>
                      ) : (
                        <span className="ws-badge ws-badge--muted">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div className="ws-kv-row">
                    <dt>Google</dt>
                    <dd>
                      {profile.has_google ? (
                        <span className="ws-badge ws-badge--ok">Connected</span>
                      ) : (
                        <span className="ws-badge ws-badge--muted">Not connected</span>
                      )}
                    </dd>
                  </div>
                </dl>

                <form className="stack" onSubmit={handlePasswordSubmit}>
                  {profile.has_password && (
                    <div className="stack">
                      <label htmlFor="settings-current-password">Current password</label>
                      <input
                        id="settings-current-password"
                        className="form-control"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={currentPassword}
                        onChange={(event) => setCurrentPassword(event.target.value)}
                        disabled={passwordBusy}
                      />
                    </div>
                  )}

                  <div className="stack">
                    <label htmlFor="settings-new-password">New password</label>
                    <input
                      id="settings-new-password"
                      className="form-control"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={72}
                      required
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      disabled={passwordBusy}
                    />
                    <p className="field-hint">Use 8 to 72 characters.</p>
                  </div>

                  <div className="stack">
                    <label htmlFor="settings-confirm-password">Confirm new password</label>
                    <input
                      id="settings-confirm-password"
                      className="form-control"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={72}
                      required
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      disabled={passwordBusy}
                    />
                  </div>

                  {passwordStatus && (
                    <p
                      className={`ws-status-msg ${
                        passwordStatus.type === 'success'
                          ? 'ws-status-msg--success'
                          : 'ws-status-msg--error'
                      }`}
                      role={passwordStatus.type === 'error' ? 'alert' : 'status'}
                    >
                      {passwordStatus.text}
                    </p>
                  )}

                  <div>
                    <button
                      className="button button--primary button--small"
                      type="submit"
                      disabled={passwordBusy}
                    >
                      {passwordBusy
                        ? 'Saving…'
                        : profile.has_password
                          ? 'Update password'
                          : 'Set password'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </section>

          <section className="ws-settings-row" aria-labelledby="settings-prefs-heading">
            <div className="ws-settings-aside">
              <h2 id="settings-prefs-heading">Workspace preferences</h2>
              <p>Saved locally in this browser.</p>
            </div>
            <div className="ws-settings-body">
              <div className="ws-panel stack">
                <label className="ws-toggle">
                  <input
                    type="checkbox"
                    checked={Boolean(preferences.autoCopy)}
                    onChange={(event) =>
                      updatePreference({ autoCopy: event.target.checked })
                    }
                  />
                  <span>
                    <strong>Auto-copy short links</strong>
                    <span className="field-hint">
                      Automatically copy each newly created short link to your clipboard.
                    </span>
                  </span>
                </label>

                <div className="stack">
                  <span id="settings-density-label">Table density</span>
                  <div
                    className="ws-segmented"
                    role="group"
                    aria-labelledby="settings-density-label"
                  >
                    <button
                      type="button"
                      aria-pressed={preferences.density !== 'compact'}
                      className={preferences.density !== 'compact' ? 'is-active' : ''}
                      onClick={() => updatePreference({ density: 'comfortable' })}
                    >
                      Comfortable
                    </button>
                    <button
                      type="button"
                      aria-pressed={preferences.density === 'compact'}
                      className={preferences.density === 'compact' ? 'is-active' : ''}
                      onClick={() => updatePreference({ density: 'compact' })}
                    >
                      Compact
                    </button>
                  </div>
                </div>

                {prefsSaved && (
                  <p className="ws-status-msg ws-status-msg--success" role="status">
                    Saved
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="ws-settings-row" aria-labelledby="settings-sessions-heading">
            <div className="ws-settings-aside">
              <h2 id="settings-sessions-heading">Active sessions</h2>
              <p>Sign out everywhere if you used a shared device.</p>
            </div>
            <div className="ws-settings-body">
              <div className="ws-panel stack">
                <p>
                  Revoke all active refresh sessions for your account across every
                  browser and device. You will be signed out here as well.
                </p>

                {logoutAllError && (
                  <p className="ws-status-msg ws-status-msg--error" role="alert">
                    {logoutAllError}
                  </p>
                )}

                {!confirmLogoutAll ? (
                  <div>
                    <button
                      className="button button--danger button--small"
                      type="button"
                      onClick={() => {
                        setLogoutAllError('')
                        setConfirmLogoutAll(true)
                      }}
                    >
                      Sign out of all devices
                    </button>
                  </div>
                ) : (
                  <div className="ws-inline-confirm">
                    <button
                      className="button button--danger button--small"
                      type="button"
                      disabled={logoutAllBusy}
                      onClick={handleLogoutAll}
                    >
                      {logoutAllBusy ? 'Signing out…' : 'Confirm sign out'}
                    </button>
                    <button
                      className="button button--secondary button--small"
                      type="button"
                      disabled={logoutAllBusy}
                      onClick={() => setConfirmLogoutAll(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

export default SettingsPage
