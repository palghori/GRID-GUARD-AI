'use client'

import { useCallback, useEffect, useState } from 'react'
import Topbar from '../components/Topbar'
import { API_BASE } from '../../lib/api'
import { CheckCircle2, Clock, Rocket, Upload } from 'lucide-react'

interface OnboardingStatus {
  organisation_id: string
  counts: {
    sites: number
    substations: number
    assets: number
    devices: number
    users: number
    webhooks: number
  }
  ready_for_live: boolean
}

const SAMPLE_CSV = `asset_id,asset_name,asset_type,latitude,longitude,region,criticality,customers_served
TX-DEMO-01,Ring Road DT-01,Transformer,23.0225,72.5714,West,HIGH,1200`

export default function OnboardingPage() {
  const [status, setStatus] = useState<OnboardingStatus | null>(null)
  const [orgName, setOrgName] = useState('')
  const [slug, setSlug] = useState('')
  const [plan, setPlan] = useState<'PILOT' | 'STANDARD' | 'ENTERPRISE'>('PILOT')
  const [dataRegion, setDataRegion] = useState('ap-south-1')
  const [siteName, setSiteName] = useState('')
  const [substationName, setSubstationName] = useState('')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [importResult, setImportResult] = useState<{ imported: number; duplicates: number; skipped: number; errors: string[] } | null>(null)
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)

  const notify = (msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 4000)
  }

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/admin/onboarding/status`, { credentials: 'include' })
      if (res.ok) setStatus(await res.json())
    } catch {
      notify('Could not load onboarding status.', 'err')
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const handleOnboard = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await fetch(`${API_BASE}/api/v1/admin/onboarding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name: orgName,
        slug: slug.toLowerCase(),
        plan,
        data_region: dataRegion,
        ...(siteName.trim() ? { site_name: siteName.trim() } : {}),
        ...(substationName.trim() ? { substation_name: substationName.trim() } : {}),
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      notify(json.error || 'Onboarding failed (ADMIN role required).', 'err')
      return
    }
    notify(`Onboarded ${json.organisation_id} with ${json.thresholds_seeded} default thresholds!`)
    setOrgName('')
    setSlug('')
    setSiteName('')
    setSubstationName('')
  }

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await fetch(`${API_BASE}/api/v1/admin/assets/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ csv: csvText }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      notify(json.error || 'Bulk import failed.', 'err')
      return
    }
    setImportResult(json)
    notify(`Imported ${json.imported} asset(s), skipped ${json.skipped}.`)
    await loadStatus()
  }

  const handleFilePick = async (file?: File | null) => {
    if (!file) return
    setCsvText(await file.text())
  }

  const checklist = [
    { label: 'Assets Imported', ok: (status?.counts.assets ?? 0) > 0, detail: `${status?.counts.assets ?? 0} assets` },
    { label: 'Team Users Active', ok: (status?.counts.users ?? 0) > 0, detail: `${status?.counts.users ?? 0} users` },
    { label: 'Edge Devices Registered', ok: (status?.counts.devices ?? 0) > 0, detail: `${status?.counts.devices ?? 0} devices` },
    { label: 'Sites Configured', ok: (status?.counts.sites ?? 0) > 0, detail: `${status?.counts.sites ?? 0} sites` },
    { label: 'Substations Linked', ok: (status?.counts.substations ?? 0) > 0, detail: `${status?.counts.substations ?? 0} substations` },
    { label: 'Webhooks Connected', ok: (status?.counts.webhooks ?? 0) > 0, detail: `${status?.counts.webhooks ?? 0} webhooks (optional)` },
  ]
  const doneCount = checklist.filter((c) => c.ok).length
  const pct = Math.round((doneCount / checklist.length) * 100)

  return (
    <main className="main-area">
      <Topbar />
      <div className="content space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Customer Onboarding &amp; Asset Import</h1>
            <p className="text-sm text-[var(--muted-foreground)] mt-0.5">
              Set up a new utility circle with RLS isolation, default thresholds, and bulk asset import.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
              status?.ready_for_live
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            {status?.ready_for_live ? '● Ready for Live' : '● Setup In Progress'} ({doneCount}/{checklist.length})
          </span>
        </div>

        {/* Readiness Progress */}
        <section className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold">Organisation Readiness ({status?.organisation_id || 'Loading...'})</span>
            <span className="font-mono text-xs text-[var(--muted-foreground)]">{pct}%</span>
          </div>
          <div className="h-2 rounded-full bg-[var(--muted)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${pct}%`, background: 'linear-gradient(90deg, #EA7438 0%, #16A34A 100%)' }}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
            {checklist.map((c) => (
              <div
                key={c.label}
                className={`flex items-center gap-2 p-2.5 rounded-lg border ${
                  c.ok ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-amber-50/60 border-amber-200 text-amber-900'
                }`}
              >
                {c.ok ? <CheckCircle2 size={14} className="text-emerald-600 shrink-0" /> : <Clock size={14} className="text-amber-600 shrink-0" />}
                <div className="min-w-0">
                  <div className="font-medium truncate">{c.label}</div>
                  <div className="opacity-75 truncate">{c.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* One-call Onboarding Form */}
          <form onSubmit={handleOnboard} className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Rocket size={16} className="text-[var(--primary)]" />
              <div>
                <h2 className="text-sm font-semibold">One-Call New Utility Setup</h2>
                <p className="text-xs text-[var(--muted-foreground)]">POST /api/v1/admin/onboarding (ADMIN only)</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="space-y-1">
                <span className="text-xs text-[var(--muted-foreground)]">Organisation Name</span>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => {
                    setOrgName(e.target.value)
                    if (!slug) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))
                  }}
                  placeholder="Gujarat Metro DISCOM"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--muted-foreground)]">URL Slug</span>
                <input
                  type="text"
                  required
                  pattern="[a-z0-9-]+"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="gujarat-metro"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)] font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--muted-foreground)]">Plan</span>
                <select
                  value={plan}
                  onChange={(e) => setPlan(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                >
                  <option value="PILOT">PILOT</option>
                  <option value="STANDARD">STANDARD</option>
                  <option value="ENTERPRISE">ENTERPRISE</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--muted-foreground)]">Data Region</span>
                <input
                  type="text"
                  value={dataRegion}
                  onChange={(e) => setDataRegion(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)] font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--muted-foreground)]">Initial Site (optional)</span>
                <input
                  type="text"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="Surat Circle"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--muted-foreground)]">Initial Substation (optional)</span>
                <input
                  type="text"
                  value={substationName}
                  onChange={(e) => setSubstationName(e.target.value)}
                  placeholder="33kV Ring Road"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                />
              </label>
            </div>
            <button type="submit" className="w-full py-2.5 rounded-full text-sm font-semibold text-white" style={{ background: '#3B2114' }}>
              Create Organisation &amp; Seed Thresholds
            </button>
          </form>

          {/* Bulk Asset Import */}
          <form onSubmit={handleImportCsv} className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Upload size={16} className="text-[var(--primary)]" />
                <div>
                  <h2 className="text-sm font-semibold">Bulk Asset Import (CSV)</h2>
                  <p className="text-xs text-[var(--muted-foreground)]">POST /api/v1/admin/assets/import</p>
                </div>
              </div>
              <label className="text-xs px-3 py-1.5 rounded-full border border-[var(--border)] hover:border-[var(--primary)] cursor-pointer font-medium">
                Load .csv
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void handleFilePick(e.target.files?.[0])} />
              </label>
            </div>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)] font-mono text-xs"
            />
            {importResult && (
              <div className="text-xs p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                Imported: <strong>{importResult.imported}</strong> · Duplicates: <strong>{importResult.duplicates}</strong> · Skipped: <strong>{importResult.skipped}</strong>
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2.5 rounded-full text-sm font-semibold text-white"
              style={{ background: 'linear-gradient(90deg, #EA7438 0%, #D4581F 100%)' }}
            >
              Import Transformer Registry
            </button>
          </form>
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
