'use client'

import { createContext, useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { API_BASE } from '../../lib/api'
import {
  fetchCurrentSession,
  getCachedUser,
  logoutCurrentSession,
  registerTabLifecycle,
  subscribeToSessionSync,
  SessionUser,
} from '../../lib/authClient'
import {
  Activity, AlertTriangle, BarChart3, Bot, Box, ChevronDown, CloudRain, 
  Database, Gauge, Layers3, Network, Radar, Settings, SlidersHorizontal, Users, Wrench, X, Zap
} from 'lucide-react'

const nav = [
  ['Command Center', Gauge, '/dashboard'], 
  ['India Grid AI', Radar, '/india-intelligence'],
  ['Assets', Box, '/assets'], 
  ['Grid', Network, '/grid'], 
  ['Risk Analytics', BarChart3, '/risk-analytics'],
  ['Condition Monitoring', Activity, '/condition-monitoring'], 
  ['Incidents', AlertTriangle, '/incidents'], 
  ['Weather', CloudRain, '/weather'],
  ['Maintenance', Wrench, '/maintenance'], 
  ['Work Orders', Layers3, '/work-orders'], 
  ['Crews', Users, '/crews'], 
  ['Reports', BarChart3, '/reports'],
  ['Integrations', Database, '/integrations'], 
  ['Simulation', SlidersHorizontal, '/simulation'], 
  ['AI Copilot', Bot, '/copilot'], 
  ['Settings', Settings, '/settings'],
] as const

export const AppShellContext = createContext<{
  setMobileNav: (v: boolean) => void;
  unreadCount: number;
}>({ 
  setMobileNav: () => {},
  unreadCount: 0
})

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileNav, setMobileNav] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [authUser, setAuthUser] = useState<SessionUser | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const pathname = usePathname()
  const router = useRouter()

  const isPublicRoute = pathname === '/' || pathname === '/login'

  useEffect(() => {
    const cleanupLifecycle = registerTabLifecycle()
    let active = true

    const verifySession = async () => {
      const res = await fetchCurrentSession()
      if (!active) return
      const user = res?.user || null
      setAuthUser(user)
      setAuthChecked(true)
      if (!user && !isPublicRoute) {
        router.replace(`/login?next=${encodeURIComponent(pathname)}`)
      }
    }

    verifySession()

    const unsubscribe = subscribeToSessionSync((ev) => {
      setAuthUser(ev.user)
      if (ev.type === 'SIGNED_OUT' && !isPublicRoute) {
        setAuthChecked(false)
        router.replace(`/login?next=${encodeURIComponent(pathname)}`)
      }
    })

    const interval = setInterval(() => {
      if (!isPublicRoute) {
        fetchCurrentSession().then((res) => {
          if (!res?.user) {
            setAuthUser(null)
            router.replace(`/login?next=${encodeURIComponent(pathname)}`)
          }
        })
      }
    }, 20_000)

    return () => {
      active = false
      cleanupLifecycle()
      unsubscribe()
      clearInterval(interval)
    }
  }, [pathname, router, isPublicRoute])

  // Sync notification count only when authenticated
  useEffect(() => {
    if (isPublicRoute || !authUser) return

    const fetchNotifications = async () => {
      try {
        const savedDeleted = JSON.parse(localStorage.getItem('gridguard_deleted_notifs') || '[]')
        const savedRead = JSON.parse(localStorage.getItem('gridguard_read_notifs') || '[]')
        
        const res = await fetch(`${API_BASE}/api/alerts`, { credentials: 'include' }).then(r => r.json())
        const allAlerts = res.data || []
        
        const activeAlerts = allAlerts.filter((n: any) => !savedDeleted.includes(n.alert_id))
        const unread = activeAlerts.filter((n: any) => !savedRead.includes(n.alert_id))
        
        setUnreadCount(unread.length)
      } catch (err) {
        console.error('Failed to load notifications count', err)
      }
    }

    fetchNotifications()
    
    const handleStorage = () => fetchNotifications()
    window.addEventListener('storage', handleStorage)
    window.addEventListener('gridguard_notifs_changed', handleStorage)
    
    return () => {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('gridguard_notifs_changed', handleStorage)
    }
  }, [isPublicRoute, authUser])

  // Determine active nav item from pathname (rough match)
  const getActiveLabel = () => {
    if (pathname === '/dashboard') return 'Command Center'
    if (pathname.startsWith('/india-intelligence')) return 'India Grid AI'
    if (pathname.startsWith('/assets')) return 'Assets'
    if (pathname.startsWith('/grid')) return 'Grid'
    if (pathname.startsWith('/work-orders')) return 'Work Orders'
    if (pathname.startsWith('/crews')) return 'Crews'
    if (pathname.startsWith('/incidents')) return 'Incidents'
    if (pathname.startsWith('/weather')) return 'Weather'
    const found = nav.find(n => n[2] === pathname)
    return found ? found[0] : ''
  }
  const activeLabel = getActiveLabel()

  if (isPublicRoute) {
    return <>{children}</>
  }

  if (!authChecked || !authUser) {
    return (
      <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)] flex flex-col items-center justify-center gap-3 font-sans">
        <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--primary)] text-[var(--primary-foreground)] flex items-center justify-center animate-pulse">
          <Zap size={18} />
        </div>
        <p className="text-sm font-medium text-[var(--muted-foreground)]">Verifying encrypted operator session...</p>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
        <div className="brand">
          <Link href="/" className="brand-link">
            <div className="brand-mark"><Zap size={18} /></div>
            <div><strong>GRIDGUARD</strong><span>OPERATIONS PLATFORM</span></div>
          </Link>
        </div>
        
        <div className="environment">
          <span className="pulse-dot" /> LIVE ENVIRONMENT <span className="demo-label">CONNECTED</span>
        </div>
        
        <nav aria-label="Primary navigation">
          {nav.map(([label, Icon, href]) => (
            <Link 
              href={href as string} 
              key={label as string} 
              className={`nav-item ${activeLabel === label ? 'active' : ''}`} 
              onClick={() => setMobileNav(false)}
            >
              <Icon size={16} />
              <span>{label as string}</span>
              {label === 'Incidents' && <b className="nav-count">3</b>}
            </Link>
          ))}
        </nav>
        
        <div className="sidebar-foot">
          <Link href={authUser ? '/profile' : '/login'} className="operator-mini">
            <div className="avatar">{authUser ? authUser.name.slice(0, 2).toUpperCase() : 'PG'}</div>
            <div>
              <strong>{authUser ? authUser.name : 'Sign In (RBAC)'}</strong>
              <span>{authUser ? authUser.role : 'Click to authenticate'}</span>
            </div>
            <ChevronDown size={14} />
          </Link>
          {authUser && (
            <button
              type="button"
              onClick={async () => {
                await logoutCurrentSession()
                router.push('/login')
              }}
              className="mt-3 w-full text-xs font-medium py-1.5 px-3 rounded-[var(--radius)] bg-[var(--walnut)] border border-[var(--border)] text-[var(--ivory)] hover:bg-[var(--mocha)] transition-colors"
            >
              Sign Out Session
            </button>
          )}
          <div className="build">
            GridGuard Operations<br /><span>v1.0.0 · India Grid Region</span>
          </div>
        </div>
      </aside>

      <AppShellContext.Provider value={{ setMobileNav, unreadCount }}>
        {children}
      </AppShellContext.Provider>
    </div>
  )
}
