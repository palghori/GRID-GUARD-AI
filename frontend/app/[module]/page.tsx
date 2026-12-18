'use client'

export const runtime = 'edge'

import Link from 'next/link'
import Topbar from '../components/Topbar'
import { Lock, ShieldAlert } from 'lucide-react'
import { usePathname } from 'next/navigation'

export default function ModuleLockedPage({ params }: { params: { module: string } }) {
  const pathname = usePathname()
  
  // Format the module name nicely
  const rawModule = pathname.replace('/', '')
  const moduleName = rawModule
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')

  return <>
    <main className="main-area">
      <Topbar />

      <div className="content flex items-center justify-center h-[calc(100vh-80px)]">
        <div className="max-w-md w-full text-center p-8 bg-[var(--card)] rounded-[var(--radius)] border border-[var(--border)] relative overflow-hidden">
          <div className="w-16 h-16 bg-[var(--background)] border border-[var(--border)] rounded-[var(--radius)] flex items-center justify-center mx-auto mb-6 relative z-10">
            <Lock size={28} className="text-[var(--primary)]" />
          </div>
          
          <h1 className="text-2xl font-bold mb-2 tracking-tight">Premium Module Locked</h1>
          <p className="text-[var(--muted-foreground)] mb-8 text-sm">
            The <strong>{moduleName || 'Requested'}</strong> module requires a GridGuard Enterprise License or an active live SCADA connection to activate.
          </p>
          
          <div className="bg-[var(--background)] rounded-lg p-4 border border-[var(--border)] text-left">
            <h3 className="text-xs font-bold text-[var(--muted-foreground)] mb-2 flex items-center gap-2 uppercase tracking-wider">
              <ShieldAlert size={14} /> License Status
            </h3>
            <div className="flex justify-between items-center text-sm">
              <span className="text-[var(--foreground)]">Current Plan</span>
              <span className="px-2 py-0.5 bg-[var(--background)] text-[var(--primary)] border border-[var(--border)] rounded text-xs font-bold">ENTERPRISE</span>
            </div>
          </div>
          
          <Link
            href="/#pilot"
            className="w-full mt-6 button primary !justify-center !py-3 inline-flex items-center"
          >
            Request Enterprise Activation
          </Link>
        </div>
      </div>
    </main>
  </>
}
