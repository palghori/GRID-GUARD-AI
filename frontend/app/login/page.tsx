'use client'

import { useEffect, useState, FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Zap, Lock, ArrowRight, ShieldCheck, KeyRound } from 'lucide-react'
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
      setError('Unable to reach authentication server on port 4000.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#f4efe9] text-[#1c1215] flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-md bg-[#faf7f3] rounded-3xl p-8 border border-[#ddd2c6] shadow-[0_20px_50px_rgba(28,18,21,0.08)] space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-[#1c1215] no-underline">
            <div className="w-9 h-9 bg-[#3b1922] rounded-full flex items-center justify-center text-[#f4efe9]">
              <Zap size={18} />
            </div>
            <div>
              <span className="font-semibold tracking-tight text-sm block leading-none">GridGuard AI</span>
              <span className="text-[10px] font-mono text-[#6e5d61] uppercase tracking-widest">RBAC Access</span>
            </div>
          </Link>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#15803d] bg-[#f0fdf4] border border-[#bbf7d0] px-2.5 py-1 rounded-full">
            <KeyRound size={12} /> AES-256-GCM E2EE
          </span>
        </div>

        <div>
          <h1 className="font-sans text-2xl font-semibold text-[#1c1215]">Operator Sign In</h1>
          <p className="text-xs text-[#5e4f53] mt-1">
            Sign in to access <span className="font-mono text-[#3b1922]">{nextPath}</span>. Sessions are ECDH/AES-256-GCM encrypted and terminate automatically when you close the website.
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
              className={`px-2.5 py-2 rounded-full text-xs font-medium border transition-colors ${
                email === p.email
                  ? 'bg-[#3b1922] text-[#f4efe9] border-[#3b1922]'
                  : 'bg-[#ebe3da] text-[#3b2d31] border-[#d5c9bc] hover:bg-[#e1d6ca]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-[#fff1f2] border border-[#fecdd3] text-[#9f1239] text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-mono uppercase text-[#5e4f53] mb-1.5">
              Work Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl bg-[#f4efe9] border border-[#d5c9bc] text-[#1c1215] text-sm focus:outline-none focus:border-[#3b1922]"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-mono uppercase text-[#5e4f53] mb-1.5">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl bg-[#f4efe9] border border-[#d5c9bc] text-[#1c1215] text-sm focus:outline-none focus:border-[#3b1922]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 bg-[#3b1922] hover:bg-[#281016] text-[#f4efe9] font-medium py-3.5 rounded-full text-sm transition-all disabled:opacity-50"
          >
            <Lock size={15} />
            {loading ? 'Encrypting & Signing In...' : 'Sign In Securely'}
            <ArrowRight size={15} />
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-[#5e4f53] pt-2 border-t border-[#e6ddd2]">
          <Link href="/" className="hover:text-[#3b1922] font-medium">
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
