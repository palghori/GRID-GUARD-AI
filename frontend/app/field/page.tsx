'use client'

import { useCallback, useEffect, useState } from 'react'
import Topbar from '../components/Topbar'
import { API_BASE } from '../../lib/api'
import { Camera, Wifi, WifiOff } from 'lucide-react'

interface WorkOrderSummary {
  work_order_id: string
  asset_id: string
  asset_name?: string
  type: string
  priority: string
  status: string
  alert_id?: string | null
  crew_name?: string | null
}

interface ChecklistItem {
  item_id: string
  sort_order: number
  label_en: string
  label_hi: string
  label_gu: string
  completed: boolean | number
  note?: string | null
}

type Lang = 'en' | 'hi' | 'gu'
type Feedback = 'TRUE_FAULT' | 'FALSE_ALARM' | 'UNKNOWN'

const QUEUE_KEY = 'gridguard_field_offline_queue_v1'

export default function FieldAppPage() {
  const [orders, setOrders] = useState<WorkOrderSummary[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [lang, setLang] = useState<Lang>('en')
  const [offlineMode, setOfflineMode] = useState(false)
  const [queueCount, setQueueCount] = useState(0)
  const [feedback, setFeedback] = useState<Feedback>('TRUE_FAULT')
  const [resolution, setResolution] = useState('')
  const [photoName, setPhotoName] = useState('')
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)

  const notify = (msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3800)
  }

  const readQueue = (): any[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  const loadOrders = useCallback(async () => {
    const res = await fetch(`${API_BASE}/api/v1/work-orders`, { credentials: 'include' })
    if (res.ok) {
      const list: WorkOrderSummary[] = (await res.json()).data || []
      setOrders(list)
      if (list.length > 0) {
        setSelectedId((prev) => prev || list.find((w) => w.status !== 'COMPLETED')?.work_order_id || list[0].work_order_id)
      }
    }
  }, [])

  const loadChecklist = useCallback(async (woId: string) => {
    if (!woId) return
    const res = await fetch(`${API_BASE}/api/v1/work-orders/${woId}/checklist`, { credentials: 'include' })
    if (res.ok) {
      setItems((await res.json()).data || [])
    } else {
      setItems([])
    }
  }, [])

  useEffect(() => {
    setQueueCount(readQueue().length)
    void loadOrders()
  }, [loadOrders])

  useEffect(() => {
    if (selectedId) void loadChecklist(selectedId)
  }, [selectedId, loadChecklist])

  const flushQueue = async () => {
    const queued = readQueue()
    if (queued.length === 0) return
    const res = await fetch(`${API_BASE}/api/v1/work-orders/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ updates: queued }),
    })
    if (res.ok) {
      const json = await res.json()
      localStorage.removeItem(QUEUE_KEY)
      setQueueCount(0)
      notify(`Synced ${json.synced} queued field update(s)!`)
      await loadOrders()
      if (selectedId) await loadChecklist(selectedId)
    } else {
      notify('Offline sync failed — updates kept locally.', 'err')
    }
  }

  const toggleOffline = async () => {
    const next = !offlineMode
    setOfflineMode(next)
    if (!next && readQueue().length > 0) {
      await flushQueue()
    }
  }

  const toggleItem = (idx: number) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, completed: !Boolean(it.completed) } : it)))
  }

  const handleSubmit = async () => {
    if (!selectedId) return
    const updatePayload: Record<string, any> = {
      work_order_id: selectedId,
      client_updated_at: new Date().toISOString(),
      status: 'COMPLETED',
      resolution: resolution.trim() || 'Inspected and verified on site.',
      closure_feedback: feedback,
      checklist: items.map((it) => ({ item_id: it.item_id, completed: Boolean(it.completed), note: it.note || null })),
      ...(photoName.trim()
        ? {
            attachments: [
              {
                file_name: photoName.trim(),
                storage_key: `field/${selectedId}/${photoName.trim()}`,
                mime_type: 'image/jpeg',
                size_bytes: 0,
                captured_at: new Date().toISOString(),
              },
            ],
          }
        : {}),
    }

    if (offlineMode) {
      const q = [...readQueue(), updatePayload]
      localStorage.setItem(QUEUE_KEY, JSON.stringify(q))
      setQueueCount(q.length)
      notify('Saved to offline queue — reconnect to sync.')
      return
    }

    const res = await fetch(`${API_BASE}/api/v1/work-orders/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ updates: [updatePayload] }),
    })
    if (!res.ok) {
      notify('Sync failed. Try queueing offline.', 'err')
      return
    }
    setPhotoName('')
    setResolution('')
    notify(`Closed ${selectedId} with feedback: ${feedback}`)
    await loadOrders()
    await loadChecklist(selectedId)
  }

  const activeWo = orders.find((w) => w.work_order_id === selectedId)
  const labelFor = (it: ChecklistItem) => (lang === 'hi' ? it.label_hi : lang === 'gu' ? it.label_gu : it.label_en)

  return (
    <main className="main-area">
      <Topbar />
      <div className="content space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Field Crew App (EN / HI / GU)</h1>
            <p className="text-sm text-[var(--muted-foreground)] mt-0.5">
              Multilingual checklists, photo-proof metadata, closure feedback, and offline sync queue.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--card)] p-0.5 text-xs font-medium">
              {(
                [
                  ['en', 'EN'],
                  ['hi', 'हिन्दी'],
                  ['gu', 'ગુજરાતી'],
                ] as const
              ).map(([code, lbl]) => (
                <button
                  type="button"
                  key={code}
                  onClick={() => setLang(code)}
                  className={`px-3 py-1 rounded-full ${lang === code ? 'bg-[#3B2114] text-white' : ''}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void toggleOffline()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                offlineMode
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {offlineMode ? <WifiOff size={13} /> : <Wifi size={13} />}
              {offlineMode ? 'Offline (Queueing)' : 'Online'}
            </button>
          </div>
        </div>

        <div className="max-w-xl mx-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
            <label className="flex-1 min-w-[200px] space-y-1">
              <span className="text-xs text-[var(--muted-foreground)]">Select Work Order</span>
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)] text-sm font-medium"
              >
                {orders.map((w) => (
                  <option key={w.work_order_id} value={w.work_order_id}>
                    {w.work_order_id} · {w.asset_id} ({w.status})
                  </option>
                ))}
              </select>
            </label>
            {queueCount > 0 && (
              <span className="text-xs px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-semibold">
                {queueCount} Queued
              </span>
            )}
          </div>

          {activeWo && (
            <div className="text-xs text-[var(--muted-foreground)]">
              Priority: <strong className="text-[var(--foreground)]">{activeWo.priority}</strong> · Type:{' '}
              <strong className="text-[var(--foreground)]">{activeWo.type}</strong>
              {activeWo.alert_id ? ` · Linked Alert: ${activeWo.alert_id}` : ''}
            </div>
          )}

          {/* Checklist */}
          <div className="space-y-2">
            {items.length === 0 ? (
              <div className="p-4 rounded-xl bg-[var(--subtle-surface)] border border-[var(--border)] text-xs text-center text-[var(--muted-foreground)]">
                No checklist items attached to this legacy work order (new work orders automatically seed 4 EN/HI/GU items).
              </div>
            ) : (
              items.map((it, idx) => (
                <label
                  key={it.item_id}
                  className="flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] hover:border-[var(--primary)] cursor-pointer transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(it.completed)}
                    onChange={() => toggleItem(idx)}
                    className="mt-0.5 accent-[#DC6A2F]"
                  />
                  <span className={`text-sm ${it.completed ? 'line-through text-[var(--muted-foreground)]' : ''}`}>
                    {labelFor(it)}
                  </span>
                </label>
              ))
            )}
          </div>

          {/* Photo proof filename + resolution */}
          <div className="space-y-2.5 text-sm">
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]">
              <Camera size={14} className="text-[var(--muted-foreground)] shrink-0" />
              <input
                type="text"
                value={photoName}
                onChange={(e) => setPhotoName(e.target.value)}
                placeholder="Photo proof filename (e.g. tx1001-after.jpg)"
                className="w-full bg-transparent outline-none text-xs"
              />
            </label>
            <input
              type="text"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              placeholder="Field resolution note..."
              className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)] text-xs"
            />
          </div>

          {/* Closure Feedback */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wide">
              Crew Verification Feedback
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs font-medium">
              {(
                [
                  ['TRUE_FAULT', 'True Fault'],
                  ['FALSE_ALARM', 'False Alarm'],
                  ['UNKNOWN', 'Unknown'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  type="button"
                  key={val}
                  onClick={() => setFeedback(val)}
                  className={`py-2 rounded-lg border transition-colors ${
                    feedback === val
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 font-semibold'
                      : 'border-[var(--border)] bg-[var(--subtle-surface)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!selectedId}
            className="w-full py-2.5 rounded-full text-sm font-semibold text-white disabled:opacity-50"
            style={{ background: 'linear-gradient(90deg, #EA7438 0%, #D4581F 100%)' }}
          >
            {offlineMode ? 'Queue Offline for Sync' : 'Close Work Order & Resolve Alert'}
          </button>
        </div>

        {toast && (
          <div className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl text-sm font-medium text-white shadow-lg ${toast.type === 'err' ? 'bg-red-700' : 'bg-[#3B2114]'}`}>
            {toast.msg}
          </div>
        )}
      </div>
    </main>
  )
}
