'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Topbar from '../components/Topbar'
import { User, Shield, Bell, Settings, LogOut, Key, Smartphone, Globe, Mail, MapPin } from 'lucide-react'
import { API_BASE } from '../../lib/api'
import {
  ActiveSessionInfo,
  fetchCurrentSession,
  logoutAllSessions,
  logoutCurrentSession,
  SessionUser,
} from '../../lib/authClient'

export default function ProfilePage() {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState('overview')
  const [user, setUser] = useState<SessionUser | null>(null)
  const [sessions, setSessions] = useState<ActiveSessionInfo[]>([])
  const [currentSid, setCurrentSid] = useState<string | null>(null)
  const [settings, setSettings] = useState({
    emailAlerts: true,
    smsAlerts: false,
    criticalOnly: true,
    weatherAnomalies: true,
    darkMode: true,
    metricUnits: true
  })

  const toggleSetting = (key: keyof typeof settings) => {
    setSettings(prev => ({ ...prev, [key]: !prev[key] }))
  }

  const loadSessions = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/sessions`, { credentials: 'include' })
      if (res.ok) {
        const json = await res.json()
        setSessions(json.sessions || [])
        setCurrentSid(json.current_session_id || null)
      }
    } catch {
      // ignore if unauthenticated
    }
  }

  useEffect(() => {
    fetchCurrentSession().then((s) => {
      setUser(s?.user || null)
      if (s?.user) loadSessions()
    })
  }, [])

  return <>
    <main className="main-area">
      <Topbar />

      <div className="content">
        <div className="page-heading">
          <div>
            <div className="breadcrumb">OPERATIONS / <span>USER PROFILE</span></div>
            <h1>Account Settings</h1>
            <p>Manage your operational preferences, security, and alerting rules.</p>
          </div>
        </div>

        <div className="profile-layout">
          {/* Side Tabs */}
          <aside className="profile-sidebar">
            <div className="profile-tabs">
              <button className={`profile-tab ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveTab('overview')}>
                <User size={18} /> User Overview
              </button>
              <button className={`profile-tab ${activeTab === 'notifications' ? 'active' : ''}`} onClick={() => setActiveTab('notifications')}>
                <Bell size={18} /> Notification Rules
              </button>
              <button className={`profile-tab ${activeTab === 'security' ? 'active' : ''}`} onClick={() => setActiveTab('security')}>
                <Shield size={18} /> Security & Access
              </button>
              <button className={`profile-tab ${activeTab === 'preferences' ? 'active' : ''}`} onClick={() => setActiveTab('preferences')}>
                <Settings size={18} /> System Preferences
              </button>
            </div>
          </aside>

          {/* Content Area */}
          <div className="profile-content">
            
            {activeTab === 'overview' && (
              <div className="settings-section animate-fade-in-up">
                <h3>User Overview</h3>
                <div className="flex items-center gap-6 mb-8 pb-8 border-b border-[var(--muted)]">
                  <div className="profile-avatar-large">PG</div>
                  <div>
                    <h2 className="text-2xl font-bold text-[var(--foreground)] mb-1">{user ? user.name : 'Pal Ghori'}</h2>
                    <p className="text-[var(--primary)] font-semibold text-sm tracking-widest uppercase mb-2">{user ? `${user.role} · Grid Operations` : 'Director, Grid Operations'}</p>
                    <div className="flex items-center gap-4 text-xs text-[var(--muted-foreground)]">
                      <span className="flex items-center gap-1"><MapPin size={14} /> {user ? user.region : 'India Grid Region'}</span>
                      <span className="flex items-center gap-1"><Mail size={14} /> {user ? user.email : 'admin@gridguard.in'}</span>
                    </div>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <h4>Employee ID</h4>
                    <p>GG-OP-9942</p>
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-info">
                    <h4>Clearance Level</h4>
                    <p>Level 4 (Full Dispatch & System Overrides)</p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="settings-section animate-fade-in-up">
                <h3>Notification Rules</h3>
                
                <div className="setting-row">
                  <div className="setting-info">
                    <h4>Critical Asset Failure Alerts</h4>
                    <p>Receive immediate alerts when an asset's failure probability exceeds 75%.</p>
                  </div>
                  <div className={`toggle-switch ${settings.criticalOnly ? 'active' : ''}`} onClick={() => toggleSetting('criticalOnly')}>
                    <div className="toggle-knob" />
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <h4>Weather Anomaly Warnings</h4>
                    <p>Trigger alerts for extreme weather events (Storms, Heatwaves) in the India Grid region.</p>
                  </div>
                  <div className={`toggle-switch ${settings.weatherAnomalies ? 'active' : ''}`} onClick={() => toggleSetting('weatherAnomalies')}>
                    <div className="toggle-knob" />
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <h4>Email Delivery</h4>
                    <p>Send digest and alerts to pal.ghori@gridguard.ops</p>
                  </div>
                  <div className={`toggle-switch ${settings.emailAlerts ? 'active' : ''}`} onClick={() => toggleSetting('emailAlerts')}>
                    <div className="toggle-knob" />
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <h4>SMS Delivery (Emergency)</h4>
                    <p>Send text messages for CRITICAL severity incidents only.</p>
                  </div>
                  <div className={`toggle-switch ${settings.smsAlerts ? 'active' : ''}`} onClick={() => toggleSetting('smsAlerts')}>
                    <div className="toggle-knob" />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'security' && (
              <div className="settings-section animate-fade-in-up">
                <h3>Security & Access</h3>
                
                <div className="setting-row">
                  <div className="setting-info">
                    <h4 className="flex items-center gap-2"><Smartphone size={16} className="text-[var(--primary)]" /> Two-Factor Authentication</h4>
                    <p>Authenticator app is currently configured and required for login.</p>
                  </div>
                  <button className="button">Manage 2FA</button>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <h4 className="flex items-center gap-2"><Key size={16} /> Password</h4>
                    <p>Last changed 42 days ago.</p>
                  </div>
                  <button className="button">Change Password</button>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <h4 className="flex items-center gap-2"><Globe size={16} /> Active Synchronized Sessions ({sessions.length})</h4>
                    {sessions.length === 0 ? (
                      <p>No active authenticated session. Sign in at /login to regulate and synchronize sessions.</p>
                    ) : (
                      <div className="space-y-2 mt-2">
                        {sessions.map((s) => (
                          <div key={s.session_id} className="text-xs bg-[var(--background)] border border-[var(--border)] rounded-[var(--radius)] p-2.5 flex items-center justify-between gap-3">
                            <div>
                              <strong className="text-[var(--foreground)]">{s.email || s.user_id}</strong> ({s.role})
                              {s.session_id === currentSid && <span className="ml-2 text-[var(--green)] font-mono">[CURRENT]</span>}
                              <div className="text-[var(--muted-foreground)] font-mono">IP: {s.ip_address} · Last active: {new Date(s.last_seen_at).toLocaleTimeString()}</div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch(`${API_BASE}/api/auth/sessions/${s.session_id}`, {
                                  method: 'DELETE',
                                  credentials: 'include',
                                })
                                if (s.session_id === currentSid) {
                                  await logoutCurrentSession()
                                  router.push('/login')
                                } else {
                                  loadSessions()
                                }
                              }}
                              className="text-xs text-[var(--red-text)] underline"
                            >
                              Revoke
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await logoutAllSessions()
                      router.push('/login')
                    }}
                    className="button"
                    style={{ color: 'var(--red)', borderColor: 'var(--red-border)' }}
                  >
                    Sign Out Everywhere
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'preferences' && (
              <div className="settings-section animate-fade-in-up">
                <h3>System Preferences</h3>
                
                <div className="setting-row">
                  <div className="setting-info">
                    <h4>Dark Mode</h4>
                    <p>Use the high-contrast dark theme optimized for control room environments.</p>
                  </div>
                  <div className={`toggle-switch ${settings.darkMode ? 'active' : ''}`} onClick={() => toggleSetting('darkMode')}>
                    <div className="toggle-knob" />
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <h4>Measurement Units</h4>
                    <p>Use Metric (Celsius, km) instead of Imperial (Fahrenheit, miles).</p>
                  </div>
                  <div className={`toggle-switch ${settings.metricUnits ? 'active' : ''}`} onClick={() => toggleSetting('metricUnits')}>
                    <div className="toggle-knob" />
                  </div>
                </div>

                <div className="setting-row mt-8 pt-6 border-t border-[var(--muted)]">
                  <button
                    type="button"
                    onClick={async () => {
                      await logoutCurrentSession()
                      router.push('/login')
                    }}
                    className="button"
                    style={{ color: 'var(--red)', borderColor: 'var(--red-border)' }}
                  >
                    <LogOut size={16} /> Sign Out of Platform
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>
      </div>
    </main>
  </>
}
