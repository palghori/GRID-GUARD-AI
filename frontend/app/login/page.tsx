'use client'

import { useEffect, useState, FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Zap, Lock, ArrowRight, ShieldCheck } from 'lucide-react'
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
  const [backendStatus, setBackendStatus] = useState<'checking' | 'waking' | 'online' | 'offline'>('checking')

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const rawNext = params.get('next') || '/dashboard'
    const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/dashboard'
    setNextPath(safeNext)

    fetchCurrentSession().then((res) => {
      if (res?.user) router.replace(safeNext)
    })

    let cancelled = false
    const checkHealthWithWakeRetry = async () => {
      for (let attempt = 0; attempt < 6 && !cancelled; attempt++) {
        try {
          const r = await fetch(`${API_BASE}/api/health`, { credentials: 'include', cache: 'no-store' })
          if (r.ok) {
            if (!cancelled) setBackendStatus('online')
            return
          }
        } catch {
          // network error / CORS while 502 waking
        }
        if (!cancelled && attempt < 5) {
          setBackendStatus('waking')
          await new Promise((resolve) => setTimeout(resolve, 5000))
        }
      }
      if (!cancelled) setBackendStatus('offline')
    }
    checkHealthWithWakeRetry()

    const unsub = subscribeToSessionSync((ev) => {
      if (ev.type === 'SIGNED_IN' && ev.user) {
        router.replace(safeNext)
      }
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [router])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await encryptedPost('/api/auth/login', { email, password })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        if (res.status >= 500) {
          setError(`Authentication server returned HTTP ${res.status} (${API_BASE}). Verify your Render backend service is deployed and running.`)
        } else {
          setError(json?.error || 'Authentication failed')
        }
        return
      }
      if (!json?.user) {
        setError('Invalid response from authentication server.')
        return
      }
      markWebsiteActive()
      broadcastSessionChange('SIGNED_IN', json.user)
      router.push(nextPath)
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      const targetLabel = API_BASE || window.location.origin
      if (msg.includes('public key')) {
        setError(`Authentication server (${targetLabel}) is temporarily unreachable. Please retry in a moment.`)
      } else {
        setError(`Unable to reach authentication server (${targetLabel}). Please check your connection and try again.`)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="gg-public min-h-screen bg-[var(--background)] text-[var(--foreground)] flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md bg-[var(--card)] rounded-[var(--radius)] p-8 border border-[var(--border)] space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-[var(--foreground)] no-underline">
            <div className="w-9 h-9 bg-[var(--primary)] rounded-[var(--radius)] flex items-center justify-center text-[var(--primary-foreground)]">
              <Zap size={18} />
            </div>
            <div>
              <span className="font-[family-name:var(--font-heading)] font-semibold tracking-tight text-base block leading-none">GridGuard AI</span>
              <span className="text-[10px] font-mono text-[var(--muted-foreground)] uppercase tracking-widest mt-1 block">RBAC Access</span>
            </div>
          </Link>
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border ${
            backendStatus === 'offline'
              ? 'text-[var(--red-text)] bg-[var(--red-bg)] border-[var(--red-border)]'
              : backendStatus === 'waking' || backendStatus === 'checking'
                ? 'text-[var(--amber-text)] bg-[var(--amber-bg)] border-[var(--amber-border)]'
                : 'text-[var(--green-text)] bg-[var(--green-bg)] border-[var(--green-border)]'
          }`}>
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                backendStatus === 'offline'
                  ? 'bg-[var(--red)]'
                  : backendStatus === 'waking' || backendStatus === 'checking'
                    ? 'bg-[var(--amber)]'
                    : 'bg-[var(--green)]'
              }`}
              aria-hidden="true"
            />
            {backendStatus === 'offline'
              ? 'Offline'
              : backendStatus === 'waking'
                ? 'Waking server...'
                : backendStatus === 'checking'
                  ? 'Connecting...'
                  : 'Online · Encrypted'}
          </span>
        </div>

        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl font-medium text-[var(--foreground)]">Operator Sign In</h1>
          <p className="text-xs text-[var(--muted-foreground)] mt-1">
            Sign in to access <span className="font-mono text-[var(--primary)]">{nextPath}</span>. Sessions are ECDH/AES-256-GCM encrypted and terminate automatically when you close the website.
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
              className={`px-2.5 py-2 rounded-[var(--radius)] text-xs font-semibold border transition-colors ${
                email === p.email
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
                  : 'bg-[var(--background)] text-[var(--foreground)] border-[var(--border)] hover:bg-[var(--muted)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-[var(--radius)] bg-[var(--red-bg)] border border-[var(--red-border)] text-[var(--red-text)] text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-mono uppercase text-[var(--muted-foreground)] mb-1.5">
              Work Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-[var(--radius)] bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] text-sm focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-mono uppercase text-[var(--muted-foreground)] mb-1.5">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-[var(--radius)] bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] text-sm focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] font-semibold py-3.5 rounded-[var(--radius)] text-sm transition-all disabled:opacity-50"
          >
            <Lock size={15} />
            {loading ? 'Encrypting & Signing In...' : 'Sign In Securely'}
            <ArrowRight size={15} />
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)] pt-2 border-t border-[var(--border)]">
          <Link href="/" className="hover:text-[var(--primary)] font-medium">
            ← Public Website
          </Link>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--green)]">
            <ShieldCheck size={12} /> HttpOnly Session
          </span>
        </div>
      </div>
    </div>
  )
}
