'use client'

import { useEffect, useState } from 'react'
import Topbar from '../components/Topbar'
import {
  Radar,
  Sliders,
  Flame,
  ShieldAlert,
  CheckCircle2,
  IndianRupee,
  Clock,
  Users,
  Send,
  RefreshCw,
} from 'lucide-react'
import { API_BASE } from '../../lib/api'
import { encryptedPost } from '../../lib/e2ee'

type AtcItem = {
  asset_id: string
  asset_name: string
  asset_type: string
  region: string
  zone: string
  classification: 'SUSPECTED_HOOKING_THEFT' | 'TECHNICAL_OVERLOAD' | 'NORMAL_LOSS'
  technical_loss_pct: number
  unexplained_delta_pct: number
  atc_loss_pct: number
  est_monthly_leakage_lakhs: number
  power_factor: number
  current_unbalance_pct: number
  hotspot_temp_c: number
  evidence: string
}

type SurgicalItem = {
  asset_id: string
  asset_name: string
  asset_type: string
  region: string
  urgency: 'CRITICAL' | 'HIGH' | 'STABLE'
  ambient_temp_c: number
  hotspot_temp_c: number
  oil_temp_c: number
  current_unbalance_pct: number
  phases: { r: number; y: number; b: number }
  customers_protected: number
  hours_to_failure_gained: number
  action_title: string
  action_steps: string[]
}

export default function IndiaIntelligencePage() {
  const [activeTab, setActiveTab] = useState<'atc' | 'surgical'>('atc')
  const [atcFilter, setAtcFilter] = useState<'ALL' | 'SUSPECTED_HOOKING_THEFT' | 'TECHNICAL_OVERLOAD'>('ALL')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [atcData, setAtcData] = useState<{ summary: any; items: AtcItem[]; source?: string } | null>(null)
  const [surgicalData, setSurgicalData] = useState<{
    summary: any
    recommendations: SurgicalItem[]
    source?: string
  } | null>(null)

  const [dispatchedMap, setDispatchedMap] = useState<Record<string, string>>({})
  const [dispatchingId, setDispatchingId] = useState<string | null>(null)
  const [streamStatus, setStreamStatus] = useState<any>(null)
  const [pushingFrame, setPushingFrame] = useState(false)

  const loadData = async () => {
    setLoading(true)
    setError(null)
    try {
      const [atcRes, surgRes, streamRes] = await Promise.all([
        fetch(`${API_BASE}/api/india/atc-theft`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/india/surgical-advisor`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/sensors/stream/status`, { credentials: 'include' }),
      ])
      if (!atcRes.ok || !surgRes.ok) {
        throw new Error('Failed to fetch India Grid Intelligence telemetry')
      }
      const [atcJson, surgJson, streamJson] = await Promise.all([
        atcRes.json(),
        surgRes.json(),
        streamRes.ok ? streamRes.json() : Promise.resolve(null),
      ])
      setAtcData(atcJson)
      setSurgicalData(surgJson)
      setStreamStatus(streamJson)
    } catch (err: any) {
      setError(err?.message || 'Unable to connect to backend API on port 4000')
    } finally {
      setLoading(false)
    }
  }

  const handleTestHardwareFrame = async () => {
    setPushingFrame(true)
    setError(null)
    try {
      const res = await encryptedPost('/api/sensors/stream/test-frame', {})
      if (res.ok) {
        const json = await res.json()
        setStreamStatus(json.stream)
        await loadData()
      } else {
        const err = await res.json().catch(() => ({}))
        setError(err.error || 'Admin or Operator sign-in required to push hardware frames.')
      }
    } finally {
      setPushingFrame(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleDispatch = async (item: SurgicalItem) => {
    setDispatchingId(item.asset_id)
    setError(null)
    try {
      const res = await encryptedPost(`/api/india/surgical-advisor/${item.asset_id}/apply`, {
        action_title: item.action_title,
        hours_gained: item.hours_to_failure_gained,
      })
      if (res.ok) {
        const json = await res.json()
        setDispatchedMap((prev) => ({ ...prev, [item.asset_id]: json.work_order_id }))
      } else {
        const err = await res.json().catch(() => ({}))
        setError(err.error || 'Admin or Operator sign-in required to dispatch surgical actions.')
      }
    } finally {
      setDispatchingId(null)
    }
  }

  const filteredAtcItems =
    atcData?.items.filter((i) => (atcFilter === 'ALL' ? true : i.classification === atcFilter)) || []

  return (
    <main className="main-area font-sans">
      <Topbar />

      <div className="content space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--primary)] mb-1">
              <Radar size={14} /> India Distribution Grid Intelligence
            </div>
            <h1 className="font-sans text-2xl md:text-3xl font-semibold text-[var(--foreground)]">
              AT&amp;C Theft Triangulation &amp; Surgical Load Advisor
            </h1>
            <p className="text-sm text-[var(--muted-foreground)] mt-1">
              Separate feeder hooking/meter-bypass from genuine thermal overloads, and rebalance 3-phase heatwave stress without blind blackouts.
            </p>
          </div>

          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)]"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh Telemetry
          </button>
        </div>

        {/* Hardware Telemetry Stream Strip */}
        {streamStatus && (
          <div className="bg-[var(--card)] rounded-[var(--radius)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-[var(--border)]">
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
              <span className="inline-flex items-center gap-1.5 text-[var(--green)]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    streamStatus.modbusListening ? 'bg-[var(--green)] animate-pulse' : 'bg-[var(--muted-foreground)]'
                  }`}
                />
                Modbus-TCP :{streamStatus.modbusTcpPort} ({streamStatus.modbusListening ? 'LISTENING' : 'OFFLINE'})
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--blue)]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    streamStatus.mqttListening ? 'bg-[var(--blue)] animate-pulse' : 'bg-[var(--muted-foreground)]'
                  }`}
                />
                MQTT/JSON :{streamStatus.mqttTcpPort} ({streamStatus.mqttListening ? 'LISTENING' : 'OFFLINE'})
              </span>
              <span className="text-[var(--muted-foreground)]">
                Frames Ingested: <strong className="text-[var(--foreground)]">{streamStatus.framesIngested}</strong>
              </span>
            </div>
            <button
              type="button"
              disabled={pushingFrame}
              onClick={handleTestHardwareFrame}
              className="px-4 py-2 rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-medium text-[var(--primary-foreground)] disabled:opacity-50"
            >
              {pushingFrame ? 'Ingesting...' : 'Push Live Hardware Frame'}
            </button>
          </div>
        )}

        {/* Mode Tabs */}
        <div className="flex flex-wrap gap-3 border-b border-[var(--border)] pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('atc')}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'atc'
                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                : 'bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)] hover:bg-[var(--muted)]'
            }`}
          >
            <ShieldAlert size={16} /> AT&amp;C Loss &amp; Theft Triangulation
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('surgical')}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'surgical'
                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                : 'bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)] hover:bg-[var(--muted)]'
            }`}
          >
            <Sliders size={16} /> Heatwave Surgical Load Advisor
          </button>
        </div>

        {error && (
          <div className="p-4 rounded-[var(--radius)] bg-[var(--red-bg)] border border-[var(--red-border)] text-[var(--red-text)] text-sm">
            {error} — Ensure the backend API is running on port 4000.
          </div>
        )}

        {/* TAB 1: AT&C LOSS & THEFT */}
        {activeTab === 'atc' && atcData && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--muted-foreground)]">ASSETS ANALYZED</div>
                <div className="text-2xl font-bold text-[var(--foreground)] mt-1">{atcData.summary.total_analyzed}</div>
              </div>
              <div className="bg-[var(--red-bg)] border border-[var(--red-border)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--red-text)]">SUSPECTED HOOKING / THEFT</div>
                <div className="text-2xl font-bold text-[var(--red-text)] mt-1">{atcData.summary.suspected_theft_count}</div>
              </div>
              <div className="bg-[var(--amber-bg)] border border-[var(--amber-border)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--amber-text)]">TECHNICAL OVERLOADS</div>
                <div className="text-2xl font-bold text-[var(--amber-text)] mt-1">{atcData.summary.technical_overload_count}</div>
              </div>
              <div className="bg-[var(--card-raised)] border border-[var(--border)] text-[var(--ivory)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--sand)] flex items-center gap-1">
                  <IndianRupee size={12} /> EST. MONTHLY LEAKAGE
                </div>
                <div className="text-2xl font-bold text-[var(--ivory)] mt-1">
                  ₹{atcData.summary.est_monthly_leakage_lakhs} L
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['ALL', 'All Feeders & DTs'],
                  ['SUSPECTED_HOOKING_THEFT', 'Suspected Theft Only'],
                  ['TECHNICAL_OVERLOAD', 'Technical Overload Only'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAtcFilter(key)}
                  className={`px-4 py-1.5 rounded-lg text-xs font-medium border ${
                    atcFilter === key
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
                      : 'bg-[var(--background)] text-[var(--foreground)] border-[var(--border)] hover:bg-[var(--muted)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {filteredAtcItems.map((item) => {
                const badgeStyle =
                  item.classification === 'SUSPECTED_HOOKING_THEFT'
                    ? 'bg-[var(--red-bg)] text-[var(--red-text)] border-[var(--red-border)]'
                    : item.classification === 'TECHNICAL_OVERLOAD'
                      ? 'bg-[var(--amber-bg)] text-[var(--amber-text)] border-[var(--amber-border)]'
                      : 'bg-[var(--green-bg)] text-[var(--green-text)] border-[var(--green-border)]'

                return (
                  <div
                    key={item.asset_id}
                    className="bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius)] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-semibold text-[var(--foreground)]">{item.asset_name}</span>
                        <span className="text-xs font-mono text-[var(--muted-foreground)]">
                          {item.asset_id} · {item.region}
                        </span>
                        <span className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full border ${badgeStyle}`}>
                          {item.classification.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">{item.evidence}</p>
                    </div>

                    <div className="grid grid-cols-3 gap-5 text-right shrink-0">
                      <div>
                        <div className="text-[11px] font-mono text-[var(--muted-foreground)]">TECH LOSS</div>
                        <div className="text-sm font-bold text-[var(--foreground)]">{item.technical_loss_pct}%</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-mono text-[var(--muted-foreground)]">UNEXPLAINED</div>
                        <div className="text-sm font-bold text-[var(--red-text)]">{item.unexplained_delta_pct}%</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-mono text-[var(--muted-foreground)]">EST. LEAKAGE</div>
                        <div className="text-sm font-bold text-[var(--primary)]">₹{item.est_monthly_leakage_lakhs} L/mo</div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* TAB 2: SURGICAL LOAD ADVISOR */}
        {activeTab === 'surgical' && surgicalData && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--amber-text)] flex items-center gap-1">
                  <Flame size={12} /> STRESSED ASSETS
                </div>
                <div className="text-2xl font-bold text-[var(--foreground)] mt-1">{surgicalData.summary.stressed_assets}</div>
              </div>
              <div className="bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--muted-foreground)]">AVG PHASE UNBALANCE</div>
                <div className="text-2xl font-bold text-[var(--primary)] mt-1">
                  {surgicalData.summary.avg_phase_unbalance_pct}%
                </div>
              </div>
              <div className="bg-[var(--green-bg)] border border-[var(--green-border)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--green-text)] flex items-center gap-1">
                  <Users size={12} /> KEPT ONLINE
                </div>
                <div className="text-2xl font-bold text-[var(--green-text)] mt-1">
                  {surgicalData.summary.customers_protected_from_blackout.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-[var(--card-raised)] border border-[var(--border)] text-[var(--ivory)] rounded-[var(--radius)] p-5">
                <div className="text-xs font-mono text-[var(--sand)] flex items-center gap-1">
                  <Clock size={12} /> THERMAL MARGIN GAINED
                </div>
                <div className="text-2xl font-bold text-[var(--ivory)] mt-1">
                  +{surgicalData.summary.total_hours_to_failure_gained} hrs
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {surgicalData.recommendations.map((rec) => {
                const dispatchedWo = dispatchedMap[rec.asset_id]
                const urgencyColor =
                  rec.urgency === 'CRITICAL'
                    ? 'bg-[var(--red-bg)] text-[var(--red-text)] border-[var(--red-border)]'
                    : rec.urgency === 'HIGH'
                      ? 'bg-[var(--amber-bg)] text-[var(--amber-text)] border-[var(--amber-border)]'
                      : 'bg-[var(--green-bg)] text-[var(--green-text)] border-[var(--green-border)]'

                return (
                  <div
                    key={rec.asset_id}
                    className="bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius)] p-6 flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold text-lg text-[var(--foreground)]">{rec.asset_name}</div>
                          <div className="text-xs font-mono text-[var(--muted-foreground)]">
                            {rec.asset_id} · {rec.region} · Ambient {rec.ambient_temp_c}°C · Hotspot {rec.hotspot_temp_c}°C
                          </div>
                        </div>
                        <span className={`text-[11px] font-mono px-2.5 py-1 rounded-full border ${urgencyColor}`}>
                          {rec.urgency}
                        </span>
                      </div>

                      {/* R / Y / B Phase Load Bars */}
                      <div className="grid grid-cols-3 gap-3 bg-[var(--background)] p-3.5 rounded-[var(--radius)] border border-[var(--border)]">
                        {(['r', 'y', 'b'] as const).map((phase) => {
                          const val = rec.phases[phase]
                          const phaseColor =
                            phase === 'r' ? 'var(--phase-r)' : phase === 'y' ? 'var(--phase-y)' : 'var(--phase-b)'
                          const valTone =
                            val >= 100
                              ? 'text-[var(--red)]'
                              : val >= 85
                              ? 'text-[var(--amber)]'
                              : 'text-[var(--foreground)]'
                          return (
                            <div key={phase}>
                              <div className="flex justify-between text-xs font-mono mb-1">
                                <span className="text-[var(--muted-foreground)] uppercase flex items-center gap-1.5">
                                  <span
                                    className="inline-block w-2 h-2 rounded-full"
                                    style={{ backgroundColor: phaseColor }}
                                  />
                                  Phase {phase}
                                </span>
                                <span className={`${valTone} font-semibold`}>{val}%</span>
                              </div>
                              <div className="h-2 bg-[var(--border)] rounded-full overflow-hidden">
                                <div
                                  className="h-full transition-all"
                                  style={{
                                    width: `${Math.min(100, val)}%`,
                                    backgroundColor: phaseColor,
                                  }}
                                />
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      <div>
                        <div className="text-sm font-semibold text-[var(--primary)] mb-2">{rec.action_title}</div>
                        <ul className="space-y-1.5">
                          {rec.action_steps.map((step) => (
                            <li key={step} className="text-xs text-[var(--foreground)] flex items-start gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] mt-1.5 shrink-0" />
                              {step}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {rec.urgency !== 'STABLE' && (
                      <div className="flex items-center justify-between pt-3 border-t border-[var(--muted)]">
                        <div className="text-xs font-mono text-[var(--green)]">
                          +{rec.hours_to_failure_gained}h life gained · {rec.customers_protected.toLocaleString('en-IN')} online
                        </div>

                        {dispatchedWo ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--green)]">
                            <CheckCircle2 size={15} /> Dispatched ({dispatchedWo})
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={dispatchingId === rec.asset_id}
                            onClick={() => handleDispatch(rec)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] font-medium text-xs transition-all disabled:opacity-50"
                          >
                            <Send size={13} />
                            {dispatchingId === rec.asset_id ? 'Dispatching...' : 'Dispatch Surgical Action'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
