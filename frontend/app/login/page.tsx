'use client'

import { useEffect, useState, FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Zap, Lock, ArrowRight, ShieldCheck, KeyRound } from 'lucide-react'
import { API_BASE } from '../../lib/api'
import { encryptedPost } from '../../lib/e2ee'
import {
  broadcastSessionChange,
  fetchCurrentSession,
  markWebsiteActive,
  subscribeToSessionSync,
} from '../../lib/authClient'

const rolePresets = [
  { label: 'Admin', email: 'admin@gridguard.in', role: 'ADMIN' },
  { label: 'Operator', email: 'operator@gridguard.in', role: 'OPERATOR' },
  { label: 'Field Engineer', email: 'field@gridguard.in', role: 'FIELD_ENGINEER' },
]

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('admin@gridguard.in')
  const [password, setPassword] = useState('GridGuard@2026')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [nextPath, setNextPath] = useState('/dashboard')

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const rawNext = params.get('next') || '/dashboard'
    const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/dashboard'
    setNextPath(safeNext)

    fetchCurrentSession().then((res) => {
      if (res?.user) router.replace(safeNext)
    })
    fetch(`${API_BASE}/api/health`, { credentials: 'include' }).catch(() => {})

    return subscribeToSessionSync((ev) => {
      if (ev.type === 'SIGNED_IN' && ev.user) {
        router.replace(safeNext)
      }
    })
  }, [router])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await encryptedPost('/api/auth/login', { email, password })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Authentication failed')
        return
      }
      markWebsiteActive()
      broadcastSessionChange('SIGNED_IN', json.user)
      router.push(nextPath)
    } catch {
      setError(`Unable to reach authentication server (${API_BASE}). If Render is waking from sleep, wait 20 seconds and try again.`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-[#1c1c1c] flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md bg-[#ffffff] rounded-xl p-8 border border-[#dbdbdb] shadow-[0_20px_50px_rgba(28,28,28,0.06)] space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-[#1c1c1c] no-underline">
            <div className="w-9 h-9 bg-[#511f1f] rounded-lg flex items-center justify-center text-[#f5f5f5]">
              <Zap size={18} />
            </div>
            <div>
              <span className="font-semibold tracking-tight text-sm block leading-none">GridGuard AI</span>
              <span className="text-[10px] font-mono text-[#686868] uppercase tracking-widest">RBAC Access</span>
            </div>
          </Link>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#15803d] bg-[#f0fdf4] border border-[#bbf7d0] px-2.5 py-1 rounded-md">
            <KeyRound size={12} /> AES-256-GCM E2EE
          </span>
        </div>

        <div>
          <h1 className="font-sans text-2xl font-semibold text-[#1c1c1c]">Operator Sign In</h1>
          <p className="text-xs text-[#686868] mt-1">
            Sign in to access <span className="font-mono text-[#511f1f]">{nextPath}</span>. Sessions are ECDH/AES-256-GCM encrypted and terminate automatically when you close the website.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {rolePresets.map((p) => (
            <button
              key={p.role}
              type="button"
              onClick={() => {
                setEmail(p.email)
                setPassword('GridGuard@2026')
                setError(null)
              }}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                email === p.email
                  ? 'bg-[#511f1f] text-[#f5f5f5] border-[#511f1f]'
                  : 'bg-[#f5f5f5] text-[#1c1c1c] border-[#dbdbdb] hover:bg-[#eaeaea]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-[#fff1f2] border border-[#fecdd3] text-[#9f1239] text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-mono uppercase text-[#686868] mb-1.5">
              Work Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-lg bg-[#f5f5f5] border border-[#dbdbdb] text-[#1c1c1c] text-sm focus:outline-none focus:border-[#511f1f]"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-mono uppercase text-[#686868] mb-1.5">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-lg bg-[#f5f5f5] border border-[#dbdbdb] text-[#1c1c1c] text-sm focus:outline-none focus:border-[#511f1f]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 bg-[#511f1f] hover:bg-[#3e1717] text-[#f5f5f5] font-medium py-3.5 rounded-lg text-sm transition-all disabled:opacity-50"
          >
            <Lock size={15} />
            {loading ? 'Encrypting & Signing In...' : 'Sign In Securely'}
            <ArrowRight size={15} />
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-[#686868] pt-2 border-t border-[#dbdbdb]">
          <Link href="/" className="hover:text-[#511f1f] font-medium">
            ← Public Website
          </Link>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#15803d]">
            <ShieldCheck size={12} /> HttpOnly Session
          </span>
        </div>
      </div>
    </div>
  )
}
