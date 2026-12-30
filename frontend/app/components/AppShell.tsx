'use client'

import { createContext, useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { API_BASE } from '../../lib/api'
import {
  fetchCurrentSession,
  logoutCurrentSession,
  registerTabLifecycle,
  subscribeToSessionSync,
  SessionUser,
} from '../../lib/authClient'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  Box,
  ChevronDown,
  CloudRain,
  Database,
  Gauge,
  Layers3,
  LifeBuoy,
  LogOut,
  Network,
  Radar,
  Rocket,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Users,
  Wrench,
  X,
  Zap,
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
  ['Onboarding', Rocket, '/onboarding'],
  ['Field App', Smartphone, '/field'],
  ['Support', LifeBuoy, '/support'],
  ['Simulation', SlidersHorizontal, '/simulation'],
  ['AI Copilot', Bot, '/copilot'],
  ['Settings', Settings, '/settings'],
] as const

export const AppShellContext = createContext<{
  setMobileNav: (v: boolean) => void
  unreadCount: number
}>({
  setMobileNav: () => {},
  unreadCount: 0,
})

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileNav, setMobileNav] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [navSearch, setNavSearch] = useState('')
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

  useEffect(() => {
    if (isPublicRoute || !authUser) return

    const fetchNotifications = async () => {
      try {
        const savedDeleted = JSON.parse(localStorage.getItem('gridguard_deleted_notifs') || '[]')
        const savedRead = JSON.parse(localStorage.getItem('gridguard_read_notifs') || '[]')

        const res = await fetch(`${API_BASE}/api/alerts`, { credentials: 'include' }).then((r) => r.json())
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

  const getActiveLabel = () => {
    if (pathname === '/dashboard') return 'Command Center'
    if (pathname.startsWith('/india-intelligence')) return 'India Grid AI'
    if (pathname.startsWith('/assets')) return 'Assets'
    if (pathname.startsWith('/grid')) return 'Grid'
    if (pathname.startsWith('/work-orders')) return 'Work Orders'
    if (pathname.startsWith('/crews')) return 'Crews'
    if (pathname.startsWith('/incidents')) return 'Incidents'
    if (pathname.startsWith('/weather')) return 'Weather'
    if (pathname.startsWith('/integrations')) return 'Integrations'
    if (pathname.startsWith('/onboarding')) return 'Onboarding'
    if (pathname.startsWith('/field')) return 'Field App'
    if (pathname.startsWith('/support')) return 'Support'
    const found = nav.find((n) => n[2] === pathname)
    return found ? found[0] : ''
  }
  const activeLabel = getActiveLabel()

  const filteredNav = nav.filter(([label]) =>
    label.toLowerCase().includes(navSearch.trim().toLowerCase())
  )

  if (isPublicRoute) {
    return <>{children}</>
  }

  if (!authChecked || !authUser) {
    return (
      <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)] flex flex-col items-center justify-center gap-3 font-sans">
        <div className="w-10 h-10 rounded-[12px] bg-[var(--primary)] text-white flex items-center justify-center animate-pulse">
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
            <div className="brand-mark">
              <Zap size={17} />
            </div>
            <div>
              <strong>GridGuard</strong>
              <span>OPERATIONS CONSOLE</span>
            </div>
          </Link>
          <button
            type="button"
            className="mobile-close icon-btn"
            aria-label="Close navigation"
            onClick={() => setMobileNav(false)}
          >
            <X size={18} />
          </button>
        </div>

        {/* Image 2 inspired sidebar quick search */}
        <div className="px-3.5 pt-3.5 pb-1.5">
          <div className="flex items-center gap-2 px-3 py-2 rounded-[10px] bg-[#F6F4EF] border border-[#EAE4DA] text-[#756B63] text-xs">
            <Search size={13} className="shrink-0" />
            <input
              type="text"
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder="Search navigation"
              aria-label="Search navigation"
              className="w-full bg-transparent outline-none text-[#1E1916] placeholder:text-[#8E837A] text-xs"
            />
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-[#E5DED4] text-[#8E837A]">
              ⌘K
            </span>
          </div>
        </div>

        <nav aria-label="Primary navigation">
          {filteredNav.map(([label, Icon, href]) => (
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

        <div className="sidebar-foot space-y-3">
          {/* Image 2 warm copper highlight card for India Grid AI */}
          <div
            className="rounded-[14px] p-3.5 text-white shadow-sm"
            style={{
              background: 'linear-gradient(135deg, #EB763A 0%, #D1531E 60%, #9E3410 100%)',
            }}
          >
            <div className="text-xs font-bold tracking-tight">India Grid AI Live</div>
            <p className="text-[11px] leading-snug text-white/90 mt-1">
              AT&amp;C theft forensics &amp; R/Y/B surgical load balancing active.
            </p>
            <Link
              href="/india-intelligence"
              onClick={() => setMobileNav(false)}
              className="mt-2.5 block w-full text-center rounded-lg bg-white text-[#3B2114] text-[11.5px] font-semibold py-1.5 no-underline hover:bg-[#FAF5EE] transition-colors"
            >
              Open Intelligence
            </Link>
          </div>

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
              className="w-full flex items-center justify-center gap-1.5 text-xs font-medium py-2 px-3 rounded-[10px] bg-[#F6F4EF] border border-[#E5DED4] text-[#3B2114] hover:bg-[#EFE7DC] transition-colors"
            >
              <LogOut size={12} /> Sign Out Session
            </button>
          )}
        </div>
      </aside>

      <AppShellContext.Provider value={{ setMobileNav, unreadCount }}>
        {children}
      </AppShellContext.Provider>
    </div>
  )
}
