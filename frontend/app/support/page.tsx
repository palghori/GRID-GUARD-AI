'use client'

import { useCallback, useEffect, useState } from 'react'
import Topbar from '../components/Topbar'
import { API_BASE } from '../../lib/api'
import { Plus, X } from 'lucide-react'

interface TicketRow {
  ticket_id: string
  subject: string
  description: string
  category: string
  priority: string
  status: string
  resolution_note?: string | null
  created_by: string
  created_at: string
}

const FILTERS = ['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const

export default function SupportPage() {
  const [tickets, setTickets] = useState<TicketRow[]>([])
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('ALL')
  const [showNew, setShowNew] = useState(false)
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('GENERAL')
  const [priority, setPriority] = useState('MEDIUM')
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)

  const notify = (msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3500)
  }

  const loadTickets = useCallback(async () => {
    const res = await fetch(`${API_BASE}/api/v1/support/tickets`, { credentials: 'include' })
    if (res.ok) setTickets((await res.json()).data || [])
  }, [])

  useEffect(() => {
    void loadTickets()
  }, [loadTickets])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await fetch(`${API_BASE}/api/v1/support/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ subject, description, category, priority }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      notify(json.error || 'Could not create ticket.', 'err')
      return
    }
    setShowNew(false)
    setSubject('')
    setDescription('')
    notify(`Ticket ${json.data.ticket_id} created`)
    await loadTickets()
  }

  const handleStatus = async (ticketId: string, status: string) => {
    const res = await fetch(`${API_BASE}/api/v1/support/tickets/${ticketId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ status }),
    })
    if (!res.ok) {
      notify('Status update requires ADMIN role.', 'err')
      return
    }
    notify(`Updated ${ticketId} → ${status}`)
    await loadTickets()
  }

  const visible = tickets.filter((t) => filter === 'ALL' || t.status === filter)

  return (
    <main className="main-area">
      <Topbar />
      <div className="content space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Support Tickets</h1>
            <p className="text-sm text-[var(--muted-foreground)] mt-0.5">
              Tenant-isolated issue tracking for telemetry, hardware, alerting, and security.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNew(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium text-white shadow-sm"
            style={{ background: 'linear-gradient(90deg, #EA7438 0%, #D4581F 100%)' }}
          >
            <Plus size={15} /> New Ticket
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const count = f === 'ALL' ? tickets.length : tickets.filter((t) => t.status === f).length
            const active = filter === f
            return (
              <button
                type="button"
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-hover)]'
                    : 'border-[var(--border)] bg-[var(--card)]'
                }`}
              >
                {f.replace('_', ' ')} ({count})
              </button>
            )
          })}
        </div>

        <div className="space-y-3">
          {visible.length === 0 ? (
            <div className="p-8 rounded-xl bg-[var(--card)] border border-[var(--border)] text-center text-sm text-[var(--muted-foreground)]">
              No support tickets found in this view.
            </div>
          ) : (
            visible.map((t) => (
              <article
                key={t.ticket_id}
                className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)] flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-[var(--muted-foreground)]">{t.ticket_id}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-medium border ${
                        t.priority === 'CRITICAL' || t.priority === 'HIGH'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : t.priority === 'MEDIUM'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-[var(--muted)] border-[var(--border)]'
                      }`}
                    >
                      {t.priority}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--subtle-surface)] border border-[var(--border)]">
                      {t.category}
                    </span>
                  </div>
                  <h2 className="text-sm font-semibold">{t.subject}</h2>
                  <p className="text-xs text-[var(--muted-foreground)]">{t.description}</p>
                  {t.resolution_note && (
                    <p className="text-xs text-emerald-700 font-medium pt-1">Resolution: {t.resolution_note}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={t.status}
                    onChange={(e) => void handleStatus(t.ticket_id, e.target.value)}
                    aria-label={`Status for ${t.ticket_id}`}
                    className="text-xs font-semibold px-2.5 py-1.5 rounded-full border border-[var(--border)] bg-[var(--subtle-surface)]"
                  >
                    <option value="OPEN">OPEN</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="RESOLVED">RESOLVED</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                </div>
              </article>
            ))
          )}
        </div>

        {showNew && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form onSubmit={handleCreate} className="w-full max-w-md rounded-2xl bg-white border border-[var(--border)] p-5 space-y-3.5 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Open Support Ticket</h3>
                <button type="button" onClick={() => setShowNew(false)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="text-xs text-[var(--muted-foreground)]">Subject</span>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="RS-485 gateway polling timeout"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                />
              </label>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--muted-foreground)]">Category</span>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]">
                    <option>GENERAL</option><option>TELEMETRY</option><option>ALERTING</option><option>HARDWARE</option><option>BILLING</option><option>SECURITY</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--muted-foreground)]">Priority</span>
                  <select value={priority} onChange={(e) => setPriority(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]">
                    <option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="text-xs text-[var(--muted-foreground)]">Description</span>
                <textarea
                  rows={4}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setShowNew(false)} className="px-4 py-2 rounded-full text-sm border border-[var(--border)]">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-full text-sm font-medium text-white" style={{ background: '#3B2114' }}>
                  Submit Ticket
                </button>
              </div>
            </form>
          </div>
        )}

        {toast && (
          <div className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl text-sm font-medium text-white shadow-lg ${toast.type === 'err' ? 'bg-red-700' : 'bg-[#3B2114]'}`}>
            {toast.msg}
          </div>
        )}
      </div>
    </main>
  )
}
