'use client'

import { Bell, CloudRain, Cpu, Database, Menu, ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import { useContext } from 'react'
import { AppShellContext } from './AppShell'
import { usePathname } from 'next/navigation'

export default function Topbar() {
  const { setMobileNav, unreadCount } = useContext(AppShellContext)
  const pathname = usePathname()

  return (
    <header className="topbar">
      <button
        type="button"
        className="menu-btn icon-btn"
        aria-label="Open navigation"
        onClick={() => setMobileNav(true)}
      >
        <Menu size={20} />
      </button>

      <div className="top-status">
        <span>
          <Database size={14} /> Data <b className="status-green">Connected</b>
        </span>
        {pathname === '/dashboard' && (
          <>
            <span>
              <Cpu size={14} /> ML <b className="status-green">Ready</b>
            </span>
            <span>
              <CloudRain size={14} /> Weather <b className="status-green">Synced</b>
            </span>
            <span className="last-sync">
              <ShieldCheck size={13} /> E2EE Session Active
            </span>
          </>
        )}
      </div>

      <Link
        href="/notifications"
        aria-label="Notifications"
        className="top-alert w-9 h-9 rounded-full border border-[var(--border)] bg-[#FAF8F4] grid place-items-center hover:bg-[#EFE7DC] transition-colors"
      >
        <Bell size={16} />
        {unreadCount > 0 && <i>{unreadCount}</i>}
      </Link>

      <Link href="/profile" className="avatar hover:opacity-90 transition-opacity no-underline">
        PG
      </Link>
    </header>
  )
}
