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
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#3b1922] mb-1">
              <Radar size={14} /> India Distribution Grid Intelligence
            </div>
            <h1 className="font-sans text-2xl md:text-3xl font-semibold text-[#1c1215]">
              AT&amp;C Theft Triangulation &amp; Surgical Load Advisor
            </h1>
            <p className="text-sm text-[#5e4f53] mt-1">
              Separate feeder hooking/meter-bypass from genuine thermal overloads, and rebalance 3-phase heatwave stress without blind blackouts.
            </p>
          </div>

          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#ebe3da] border border-[#d5c9bc] text-xs font-medium text-[#1c1215] hover:bg-[#e1d6ca]"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh Telemetry
          </button>
        </div>

        {/* Hardware Telemetry Stream Strip */}
        {streamStatus && (
          <div className="bg-[#faf7f3] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-[#ddd2c6]">
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
              <span className="inline-flex items-center gap-1.5 text-[#15803d]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    streamStatus.modbusListening ? 'bg-[#15803d] animate-pulse' : 'bg-[#8a797d]'
                  }`}
                />
                Modbus-TCP :{streamStatus.modbusTcpPort} ({streamStatus.modbusListening ? 'LISTENING' : 'OFFLINE'})
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#1d4ed8]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    streamStatus.mqttListening ? 'bg-[#1d4ed8] animate-pulse' : 'bg-[#8a797d]'
                  }`}
                />
                MQTT/JSON :{streamStatus.mqttTcpPort} ({streamStatus.mqttListening ? 'LISTENING' : 'OFFLINE'})
              </span>
              <span className="text-[#5e4f53]">
                Frames Ingested: <strong className="text-[#1c1215]">{streamStatus.framesIngested}</strong>
              </span>
            </div>
            <button
              type="button"
              disabled={pushingFrame}
              onClick={handleTestHardwareFrame}
              className="px-4 py-2 rounded-full bg-[#3b1922] hover:bg-[#281016] text-xs font-medium text-[#f4efe9] disabled:opacity-50"
            >
              {pushingFrame ? 'Ingesting...' : 'Push Live Hardware Frame'}
            </button>
          </div>
        )}

        {/* Mode Tabs */}
        <div className="flex flex-wrap gap-3 border-b border-[#ddd2c6] pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('atc')}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium transition-all ${
              activeTab === 'atc'
                ? 'bg-[#3b1922] text-[#f4efe9]'
                : 'bg-[#ebe3da] text-[#3b2d31] border border-[#d5c9bc] hover:bg-[#e1d6ca]'
            }`}
          >
            <ShieldAlert size={16} /> AT&amp;C Loss &amp; Theft Triangulation
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('surgical')}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium transition-all ${
              activeTab === 'surgical'
                ? 'bg-[#3b1922] text-[#f4efe9]'
                : 'bg-[#ebe3da] text-[#3b2d31] border border-[#d5c9bc] hover:bg-[#e1d6ca]'
            }`}
          >
            <Sliders size={16} /> Heatwave Surgical Load Advisor
          </button>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-[#fff1f2] border border-[#fecdd3] text-[#9f1239] text-sm">
            {error} — Ensure the backend API is running on port 4000.
          </div>
        )}

        {/* TAB 1: AT&C LOSS & THEFT */}
        {activeTab === 'atc' && atcData && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#faf7f3] border border-[#ddd2c6] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#5e4f53]">ASSETS ANALYZED</div>
                <div className="text-2xl font-bold text-[#1c1215] mt-1">{atcData.summary.total_analyzed}</div>
              </div>
              <div className="bg-[#fff1f2] border border-[#fecdd3] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#9f1239]">SUSPECTED HOOKING / THEFT</div>
                <div className="text-2xl font-bold text-[#9f1239] mt-1">{atcData.summary.suspected_theft_count}</div>
              </div>
              <div className="bg-[#fef3c7] border border-[#fde68a] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#92400e]">TECHNICAL OVERLOADS</div>
                <div className="text-2xl font-bold text-[#92400e] mt-1">{atcData.summary.technical_overload_count}</div>
              </div>
              <div className="bg-[#3b1922] text-[#f4efe9] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#e7dad6] flex items-center gap-1">
                  <IndianRupee size={12} /> EST. MONTHLY LEAKAGE
                </div>
                <div className="text-2xl font-bold text-white mt-1">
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
                  className={`px-4 py-1.5 rounded-full text-xs font-medium border ${
                    atcFilter === key
                      ? 'bg-[#3b1922] text-[#f4efe9] border-[#3b1922]'
                      : 'bg-[#ebe3da] text-[#3b2d31] border-[#d5c9bc] hover:bg-[#e1d6ca]'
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
                    ? 'bg-[#fff1f2] text-[#9f1239] border-[#fecdd3]'
                    : item.classification === 'TECHNICAL_OVERLOAD'
                      ? 'bg-[#fef3c7] text-[#92400e] border-[#fde68a]'
                      : 'bg-[#f0fdf4] text-[#166534] border-[#bbf7d0]'

                return (
                  <div
                    key={item.asset_id}
                    className="bg-[#faf7f3] border border-[#ddd2c6] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-semibold text-[#1c1215]">{item.asset_name}</span>
                        <span className="text-xs font-mono text-[#5e4f53]">
                          {item.asset_id} · {item.region}
                        </span>
                        <span className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full border ${badgeStyle}`}>
                          {item.classification.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-[#5e4f53] leading-relaxed">{item.evidence}</p>
                    </div>

                    <div className="grid grid-cols-3 gap-5 text-right shrink-0">
                      <div>
                        <div className="text-[11px] font-mono text-[#6e5d61]">TECH LOSS</div>
                        <div className="text-sm font-bold text-[#1c1215]">{item.technical_loss_pct}%</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-mono text-[#6e5d61]">UNEXPLAINED</div>
                        <div className="text-sm font-bold text-[#9f1239]">{item.unexplained_delta_pct}%</div>
                      </div>
                      <div>
                        <div className="text-[11px] font-mono text-[#6e5d61]">EST. LEAKAGE</div>
                        <div className="text-sm font-bold text-[#3b1922]">₹{item.est_monthly_leakage_lakhs} L/mo</div>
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
              <div className="bg-[#faf7f3] border border-[#ddd2c6] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#92400e] flex items-center gap-1">
                  <Flame size={12} /> STRESSED ASSETS
                </div>
                <div className="text-2xl font-bold text-[#1c1215] mt-1">{surgicalData.summary.stressed_assets}</div>
              </div>
              <div className="bg-[#faf7f3] border border-[#ddd2c6] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#5e4f53]">AVG PHASE UNBALANCE</div>
                <div className="text-2xl font-bold text-[#3b1922] mt-1">
                  {surgicalData.summary.avg_phase_unbalance_pct}%
                </div>
              </div>
              <div className="bg-[#f0fdf4] border border-[#bbf7d0] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#166534] flex items-center gap-1">
                  <Users size={12} /> KEPT ONLINE
                </div>
                <div className="text-2xl font-bold text-[#166534] mt-1">
                  {surgicalData.summary.customers_protected_from_blackout.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-[#3b1922] text-[#f4efe9] rounded-2xl p-5">
                <div className="text-xs font-mono text-[#e7dad6] flex items-center gap-1">
                  <Clock size={12} /> THERMAL MARGIN GAINED
                </div>
                <div className="text-2xl font-bold text-white mt-1">
                  +{surgicalData.summary.total_hours_to_failure_gained} hrs
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {surgicalData.recommendations.map((rec) => {
                const dispatchedWo = dispatchedMap[rec.asset_id]
                const urgencyColor =
                  rec.urgency === 'CRITICAL'
                    ? 'bg-[#fff1f2] text-[#9f1239] border-[#fecdd3]'
                    : rec.urgency === 'HIGH'
                      ? 'bg-[#fef3c7] text-[#92400e] border-[#fde68a]'
                      : 'bg-[#f0fdf4] text-[#166534] border-[#bbf7d0]'

                return (
                  <div
                    key={rec.asset_id}
                    className="bg-[#faf7f3] border border-[#ddd2c6] rounded-2xl p-6 flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold text-lg text-[#1c1215]">{rec.asset_name}</div>
                          <div className="text-xs font-mono text-[#5e4f53]">
                            {rec.asset_id} · {rec.region} · Ambient {rec.ambient_temp_c}°C · Hotspot {rec.hotspot_temp_c}°C
                          </div>
                        </div>
                        <span className={`text-[11px] font-mono px-2.5 py-1 rounded-full border ${urgencyColor}`}>
                          {rec.urgency}
                        </span>
                      </div>

                      {/* R / Y / B Phase Load Bars */}
                      <div className="grid grid-cols-3 gap-3 bg-[#ebe3da] p-3.5 rounded-2xl border border-[#d5c9bc]">
                        {(['r', 'y', 'b'] as const).map((phase) => {
                          const val = rec.phases[phase]
                          const barColor =
                            val >= 100 ? 'bg-[#9f1239]' : val >= 85 ? 'bg-[#b45309]' : 'bg-[#15803d]'
                          return (
                            <div key={phase}>
                              <div className="flex justify-between text-xs font-mono mb-1">
                                <span className="text-[#5e4f53] uppercase">Phase {phase}</span>
                                <span className="text-[#1c1215] font-semibold">{val}%</span>
                              </div>
                              <div className="h-2 bg-[#d5c9bc] rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${barColor}`}
                                  style={{ width: `${Math.min(100, val)}%` }}
                                />
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      <div>
                        <div className="text-sm font-semibold text-[#3b1922] mb-2">{rec.action_title}</div>
                        <ul className="space-y-1.5">
                          {rec.action_steps.map((step) => (
                            <li key={step} className="text-xs text-[#493b3f] flex items-start gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#3b1922] mt-1.5 shrink-0" />
                              {step}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {rec.urgency !== 'STABLE' && (
                      <div className="flex items-center justify-between pt-3 border-t border-[#e6ddd2]">
                        <div className="text-xs font-mono text-[#15803d]">
                          +{rec.hours_to_failure_gained}h life gained · {rec.customers_protected.toLocaleString('en-IN')} online
                        </div>

                        {dispatchedWo ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#15803d]">
                            <CheckCircle2 size={15} /> Dispatched ({dispatchedWo})
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={dispatchingId === rec.asset_id}
                            onClick={() => handleDispatch(rec)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#3b1922] hover:bg-[#281016] text-[#f4efe9] font-medium text-xs transition-all disabled:opacity-50"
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
