import { API_BASE } from './api'

export type SessionUser = {
  id: string
  name: string
  email: string
  role: 'ADMIN' | 'OPERATOR' | 'FIELD_ENGINEER'
  region: string
}

export type ActiveSessionInfo = {
  session_id: string
  user_id: string
  name?: string
  email?: string
  role: string
  ip_address: string
  user_agent: string
  created_at: string
  last_seen_at: string
  expires_at: string
}

const CHANNEL_NAME = 'gridguard_session_sync'
const STORAGE_PING_KEY = 'gridguard_auth_ping'
const USER_CACHE_KEY = 'gridguard_user'
const OPEN_TABS_KEY = 'gridguard_open_tabs'
const WEBSITE_CLOSED_KEY = 'gridguard_website_closed'
const TAB_ID_SESSION_KEY = 'gg_tab_id'

export function getCachedUser(): SessionUser | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY)
    return raw ? (JSON.parse(raw) as SessionUser) : null
  } catch {
    return null
  }
}

function readOpenTabs(): Record<string, number> {
  try {
    const raw = localStorage.getItem(OPEN_TABS_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    const now = Date.now()
    const fresh: Record<string, number> = {}
    for (const [id, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && now - ts < 15_000) {
        fresh[id] = ts
      }
    }
    return fresh
  } catch {
    return {}
  }
}

export function markWebsiteActive() {
  if (typeof window === 'undefined') return
  localStorage.removeItem(WEBSITE_CLOSED_KEY)
}

/**
 * Registers this browser tab and terminates the backend session as soon as
 * all website tabs are closed (while preserving page reloads and multi-tab work).
 */
export function registerTabLifecycle(): () => void {
  if (typeof window === 'undefined') return () => {}

  const existingTabId = sessionStorage.getItem(TAB_ID_SESSION_KEY)
  const openTabs = readOpenTabs()

  // Fresh tab (not a reload) with zero other live tabs while a previous close happened -> force logout
  const wasClosed = localStorage.getItem(WEBSITE_CLOSED_KEY) === '1'
  const hasOtherLiveTabs = Object.keys(openTabs).length > 0

  if (!existingTabId && (wasClosed || (!hasOtherLiveTabs && getCachedUser() !== null))) {
    localStorage.removeItem(USER_CACHE_KEY)
    localStorage.removeItem(WEBSITE_CLOSED_KEY)
    fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {})
  }

  const tabId = existingTabId || `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`
  sessionStorage.setItem(TAB_ID_SESSION_KEY, tabId)

  const heartbeat = () => {
    const tabs = readOpenTabs()
    tabs[tabId] = Date.now()
    localStorage.setItem(OPEN_TABS_KEY, JSON.stringify(tabs))
    localStorage.removeItem(WEBSITE_CLOSED_KEY)
  }

  heartbeat()
  const hbTimer = setInterval(heartbeat, 4000)

  const handleClose = () => {
    const tabs = readOpenTabs()
    delete tabs[tabId]
    localStorage.setItem(OPEN_TABS_KEY, JSON.stringify(tabs))

    if (Object.keys(tabs).length === 0) {
      localStorage.setItem(WEBSITE_CLOSED_KEY, '1')
      try {
        fetch(`${API_BASE}/api/auth/close-signal`, {
          method: 'POST',
          credentials: 'include',
          keepalive: true,
        }).catch(() => {})
      } catch {
        // ignore unload errors
      }
    }
  }

  window.addEventListener('pagehide', handleClose)
  window.addEventListener('beforeunload', handleClose)

  return () => {
    clearInterval(hbTimer)
    window.removeEventListener('pagehide', handleClose)
    window.removeEventListener('beforeunload', handleClose)
  }
}

export function broadcastSessionChange(type: 'SIGNED_IN' | 'SIGNED_OUT', user: SessionUser | null) {
  if (typeof window === 'undefined') return

  if (user) {
    localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user))
    localStorage.removeItem(WEBSITE_CLOSED_KEY)
  } else {
    localStorage.removeItem(USER_CACHE_KEY)
    localStorage.removeItem('gridguard_token')
  }

  try {
    const BroadcastChannelCtor = typeof window !== 'undefined' ? window.BroadcastChannel : undefined
    if (BroadcastChannelCtor) {
      const channel = new BroadcastChannelCtor(CHANNEL_NAME)
      channel.postMessage({ type, user, ts: Date.now() })
      channel.close()
    }
  } catch {
    // BroadcastChannel unsupported fallback
  }

  localStorage.setItem(STORAGE_PING_KEY, JSON.stringify({ type, ts: Date.now() }))
  window.dispatchEvent(new CustomEvent('gridguard_auth_changed', { detail: { type, user } }))
}

export function subscribeToSessionSync(
  onSync: (event: { type: 'SIGNED_IN' | 'SIGNED_OUT'; user: SessionUser | null }) => void
): () => void {
  if (typeof window === 'undefined') return () => {}

  let channel: BroadcastChannel | null = null
  try {
    const BroadcastChannelCtor = typeof window !== 'undefined' ? window.BroadcastChannel : undefined
    if (BroadcastChannelCtor) {
      channel = new BroadcastChannelCtor(CHANNEL_NAME)
      channel.onmessage = (ev) => {
        if (ev?.data?.type) {
          onSync({ type: ev.data.type, user: ev.data.user || null })
        }
      }
    }
  } catch {
    channel = null
  }

  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_PING_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue)
        onSync({ type: parsed.type, user: getCachedUser() })
      } catch {
        // ignore
      }
    }
  }

  const handleCustom = (e: Event) => {
    const detail = (e as CustomEvent).detail
    if (detail?.type) {
      onSync({ type: detail.type, user: detail.user || null })
    }
  }

  window.addEventListener('storage', handleStorage)
  window.addEventListener('gridguard_auth_changed', handleCustom)

  return () => {
    channel?.close()
    window.removeEventListener('storage', handleStorage)
    window.removeEventListener('gridguard_auth_changed', handleCustom)
  }
}

export async function fetchCurrentSession(): Promise<{ user: SessionUser; session: any } | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok) {
      localStorage.removeItem(USER_CACHE_KEY)
      return null
    }
    const json = await res.json()
    if (json?.user) {
      localStorage.setItem(USER_CACHE_KEY, JSON.stringify(json.user))
    }
    return json
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function logoutCurrentSession(): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    })
  } finally {
    broadcastSessionChange('SIGNED_OUT', null)
  }
}

export async function logoutAllSessions(): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/auth/logout-all`, {
      method: 'POST',
      credentials: 'include',
    })
  } finally {
    broadcastSessionChange('SIGNED_OUT', null)
  }
}
