'use client'
import { API_BASE } from '../../lib/api'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronRight,
  Download,
  MoreHorizontal,
  Network,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import Link from 'next/link'
import Topbar from '../components/Topbar'

type Asset = {
  asset_id: string
  asset_name: string
  asset_type: string
  region: string
  health_score: number
  failure_probability: number
  anomaly_status: string
  criticality: string
  health_status: string
  risk_band: string
  customers_served: number
  maintenance_status: string
  contributors: string
}

function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode
  tone?: 'neutral' | 'red' | 'amber' | 'green' | 'blue'
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

function Panel({
  title,
  eyebrow,
  children,
  action,
}: {
  title: string
  eyebrow?: string
  children: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/**
 * Dotted-matrix mini column chart inspired by the Pulseflow KPI card motif.
 * Renders 8 columns x 5 dot rows using real bounded weights.
 */
function DottedMatrixSparkline({
  values,
  color,
}: {
  values: number[]
  color: string
}) {
  const rows = 5
  const cols = values.slice(0, 8)
  return (
    <div className="flex items-end gap-[4px] shrink-0" aria-hidden="true">
      {cols.map((level, colIdx) => {
        const activeDots = Math.max(1, Math.min(rows, Math.round(level * rows)))
        return (
          <div key={colIdx} className="flex flex-col-reverse gap-[3px]">
            {Array.from({ length: rows }).map((_, rowIdx) => {
              const filled = rowIdx < activeDots
              return (
                <span
                  key={rowIdx}
                  className="w-[4.5px] h-[4.5px] rounded-full transition-colors"
                  style={{
                    backgroundColor: filled ? color : '#EAE4DA',
                    opacity: filled ? 0.45 + (rowIdx / rows) * 0.55 : 1,
                  }}
                />
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Semicircular segmented gauge matching Image 2's OEE breakdown arc.
 */
function SemicircularSegmentedGauge({
  percentage,
  label,
  sublabel,
}: {
  percentage: number
  label: string
  sublabel: string
}) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setReady(true))
    return () => window.cancelAnimationFrame(raf)
  }, [])

  const totalSegments = 26
  const filledSegments = Math.round((Math.max(0, Math.min(100, percentage)) / 100) * totalSegments)
  const cx = 140
  const cy = 128
  const innerR = 78
  const outerR = 104
  const tickR1 = 112
  const tickR2 = 120

  return (
    <div className="relative flex flex-col items-center justify-center pt-2">
      <svg viewBox="0 0 280 148" className="w-full max-w-[300px] overflow-visible" role="img" aria-label={`${percentage}% ${label}`}>
        {/* Outer tick scale */}
        {Array.from({ length: 45 }).map((_, i) => {
          const angle = Math.PI + (i / 44) * Math.PI
          const x1 = cx + Math.cos(angle) * tickR1
          const y1 = cy + Math.sin(angle) * tickR1
          const x2 = cx + Math.cos(angle) * (i % 4 === 0 ? tickR2 : tickR1 + 4)
          const y2 = cy + Math.sin(angle) * (i % 4 === 0 ? tickR2 : tickR1 + 4)
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#DED5C8"
              strokeWidth={i % 4 === 0 ? 1.5 : 1}
            />
          )
        })}

        {/* Segmented blocks — fills sequentially left to right */}
        {Array.from({ length: totalSegments }).map((_, idx) => {
          const a0 = Math.PI + (idx / totalSegments) * Math.PI + 0.015
          const a1 = Math.PI + ((idx + 1) / totalSegments) * Math.PI - 0.015
          const x1 = cx + Math.cos(a0) * innerR
          const y1 = cy + Math.sin(a0) * innerR
          const x2 = cx + Math.cos(a0) * outerR
          const y2 = cy + Math.sin(a0) * outerR
          const x3 = cx + Math.cos(a1) * outerR
          const y3 = cy + Math.sin(a1) * outerR
          const x4 = cx + Math.cos(a1) * innerR
          const y4 = cy + Math.sin(a1) * innerR
          const isFilled = ready && idx < filledSegments
          const fill = isFilled
            ? idx > totalSegments * 0.72
              ? '#D4581F'
              : '#EE864D'
            : '#EFECE6'

          return (
            <path
              key={idx}
              d={`M ${x1} ${y1} L ${x2} ${y2} L ${x3} ${y3} L ${x4} ${y4} Z`}
              fill={fill}
              className="dash-seg"
              style={{ transitionDelay: `${idx * 22}ms` }}
            />
          )
        })}
      </svg>

      <div className="absolute bottom-3 text-center">
        <div className="font-[family-name:var(--font-body)] text-[34px] font-bold tracking-tight text-[#1E1916] leading-none t-num">
          {percentage}%
        </div>
        <div className="text-xs font-medium text-[#756B63] mt-1">{label}</div>
        <div className="text-[11px] text-[#947D6D]">{sublabel}</div>
      </div>
    </div>
  )
}

export default function Page() {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'probability' | 'health'>('probability')
  const [chartView, setChartView] = useState<'regions' | 'top'>('regions')
  const [topoMode, setTopoMode] = useState<'topology' | 'phase'>('topology')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [showSimulation, setShowSimulation] = useState(false)
  const [scenario, setScenario] = useState('Current conditions')
  const [activeScenario, setActiveScenario] = useState('Current conditions')

  const [loading, setLoading] = useState(true)
  const [chartsReady, setChartsReady] = useState(false)
  const [assets, setAssets] = useState<Asset[]>([])
  const [kpis, setKpis] = useState<any>(null)
  const [alerts, setAlerts] = useState<any[]>([])
  const [acknowledged, setAcknowledged] = useState<string[]>([])

  useEffect(() => {
    if (loading) return
    const raf = window.requestAnimationFrame(() => setChartsReady(true))
    return () => window.cancelAnimationFrame(raf)
  }, [loading])

  useEffect(() => {
    async function loadData() {
      try {
        const [kpisRes, riskRes, alertsRes] = await Promise.all([
          fetch(`${API_BASE}/api/dashboard/kpis`, { credentials: 'include' }).then((r) => r.json()),
          fetch(`${API_BASE}/api/dashboard/fleet-risk`, { credentials: 'include' }).then((r) => r.json()),
          fetch(`${API_BASE}/api/alerts`, { credentials: 'include' }).then((r) => r.json()),
        ])

        setKpis(kpisRes.kpis)
        setAssets(riskRes.data || [])
        setAlerts(alertsRes.data || [])
      } catch (err) {
        console.error('Failed to fetch dashboard data', err)
      } finally {
        setLoading(false)
      }
    }
    loadData()
  }, [])

  const simulatedAssets = useMemo(() => {
    if (activeScenario === 'Current conditions') return assets
    return assets.map((a) => {
      const multiplier = activeScenario === 'Heatwave + 48h' ? 1.5 : 1.3
      const newProb = Math.min(1, (a.failure_probability || 0) * multiplier + 0.1)
      const newHealth = Math.max(0, (a.health_score || 100) - (activeScenario === 'Heatwave + 48h' ? 20 : 15))
      return {
        ...a,
        failure_probability: newProb,
        health_score: newHealth,
        risk_band: newProb > 0.7 ? 'CRITICAL' : newProb > 0.4 ? 'HIGH' : 'LOW',
      }
    })
  }, [assets, activeScenario])

  const filteredAssets = useMemo(() => {
    const filtered = simulatedAssets.filter((asset) =>
      `${asset.asset_id} ${asset.asset_name} ${asset.region}`.toLowerCase().includes(query.toLowerCase())
    )
    return filtered.sort((a, b) =>
      sort === 'health'
        ? (a.health_score || 0) - (b.health_score || 0)
        : (b.failure_probability || 0) - (a.failure_probability || 0)
    )
  }, [simulatedAssets, query, sort])

  const fleetHealthBreakdown = useMemo(() => {
    if (simulatedAssets.length === 0) {
      return { avgHealth: 0, healthyCount: 0, elevatedCount: 0, criticalCount: 0 }
    }
    let sum = 0
    let healthyCount = 0
    let elevatedCount = 0
    let criticalCount = 0
    for (const a of simulatedAssets) {
      const h = a.health_score || 0
      sum += h
      if (h >= 65) healthyCount += 1
      else if (h >= 40) elevatedCount += 1
      else criticalCount += 1
    }
    return {
      avgHealth: Math.round(sum / simulatedAssets.length),
      healthyCount,
      elevatedCount,
      criticalCount,
    }
  }, [simulatedAssets])

  const regionalBars = useMemo(() => {
    if (chartView === 'top') {
      return [...simulatedAssets]
        .sort((a, b) => (b.failure_probability || 0) - (a.failure_probability || 0))
        .slice(0, 10)
        .map((a) => ({
          label: a.asset_id,
          pct: Math.round((a.failure_probability || 0) * 100),
        }))
    }
    const map = new Map<string, { totalProb: number; count: number }>()
    for (const a of simulatedAssets) {
      const key = (a.region || 'Unknown').split(' ')[0]
      const prev = map.get(key) || { totalProb: 0, count: 0 }
      map.set(key, {
        totalProb: prev.totalProb + (a.failure_probability || 0),
        count: prev.count + 1,
      })
    }
    return Array.from(map.entries())
      .slice(0, 10)
      .map(([label, v]) => ({
        label,
        pct: Math.round((v.totalProb / Math.max(1, v.count)) * 100),
      }))
  }, [simulatedAssets, chartView])

  const maxBarPct = useMemo(
    () => Math.max(1, ...regionalBars.map((b) => b.pct)),
    [regionalBars]
  )

  const topologyData = useMemo(() => {
    const coords: Array<{ x: number; y: number; labelPos: 'top' | 'bottom' }> = [
      { x: 112, y: 128, labelPos: 'top' },
      { x: 242, y: 92, labelPos: 'top' },
      { x: 378, y: 108, labelPos: 'top' },
      { x: 492, y: 140, labelPos: 'top' },
      { x: 152, y: 214, labelPos: 'bottom' },
      { x: 298, y: 184, labelPos: 'bottom' },
      { x: 428, y: 218, labelPos: 'bottom' },
      { x: 522, y: 204, labelPos: 'bottom' },
    ]

    const grouped = new Map<
      string,
      {
        name: string
        count: number
        healthSum: number
        probSum: number
        customers: number
        criticalCount: number
        elevatedCount: number
        topAssetId: string
        topProb: number
      }
    >()

    for (const a of simulatedAssets) {
      const regionKey = (a.region || 'Central').trim() || 'Central'
      const prev = grouped.get(regionKey) || {
        name: regionKey,
        count: 0,
        healthSum: 0,
        probSum: 0,
        customers: 0,
        criticalCount: 0,
        elevatedCount: 0,
        topAssetId: a.asset_id,
        topProb: -1,
      }
      const prob = a.failure_probability || 0
      const health = a.health_score || 0
      const isCrit =
        health < 40 || a.risk_band?.toUpperCase() === 'CRITICAL' || a.risk_band?.toUpperCase() === 'HIGH'
      const isElev = !isCrit && (health < 65 || a.risk_band?.toUpperCase() === 'MEDIUM')

      grouped.set(regionKey, {
        name: regionKey,
        count: prev.count + 1,
        healthSum: prev.healthSum + health,
        probSum: prev.probSum + prob,
        customers: prev.customers + (a.customers_served || 0),
        criticalCount: prev.criticalCount + (isCrit ? 1 : 0),
        elevatedCount: prev.elevatedCount + (isElev ? 1 : 0),
        topAssetId: prob > prev.topProb ? a.asset_id : prev.topAssetId,
        topProb: Math.max(prev.topProb, prob),
      })
    }

    const sortedRegions = Array.from(grouped.values())
      .sort((a, b) => b.probSum / Math.max(1, b.count) - a.probSum / Math.max(1, a.count))
      .slice(0, coords.length)

    const nodes = sortedRegions.map((r, idx) => {
      const pos = coords[idx]
      const avgHealth = Math.round(r.healthSum / Math.max(1, r.count))
      const avgProb = Math.round((r.probSum / Math.max(1, r.count)) * 100)
      const tone: 'red' | 'amber' | 'green' =
        r.criticalCount > 0 || avgHealth < 45
          ? 'red'
          : r.elevatedCount > 0 || avgHealth < 68
          ? 'amber'
          : 'green'
      const shortName = r.name.split(/[\s-]+/)[0]
      return {
        id: r.name,
        shortName,
        x: pos.x,
        y: pos.y,
        labelPos: pos.labelPos,
        count: r.count,
        avgHealth,
        avgProb,
        customers: r.customers,
        criticalCount: r.criticalCount,
        elevatedCount: r.elevatedCount,
        tone,
        topAssetId: r.topAssetId,
      }
    })

    const edgePairs: Array<[number, number]> = [
      [0, 1],
      [1, 2],
      [2, 3],
      [0, 4],
      [1, 5],
      [2, 5],
      [2, 6],
      [3, 6],
      [3, 7],
      [4, 5],
      [5, 6],
      [6, 7],
    ]

    const phaseVars = ['var(--phase-r)', 'var(--phase-y)', 'var(--phase-b)']
    const toneWeight = { green: 0, amber: 1, red: 2 } as const
    const toneColor = { green: '#22C55E', amber: '#F59E0B', red: '#EF4444' } as const

    const edges = edgePairs
      .filter(([a, b]) => a < nodes.length && b < nodes.length)
      .map(([a, b], idx) => {
        const from = nodes[a]
        const to = nodes[b]
        const worst = toneWeight[from.tone] >= toneWeight[to.tone] ? from.tone : to.tone
        return {
          id: `${from.id}-${to.id}`,
          from,
          to,
          riskColor: toneColor[worst],
          phaseColor: phaseVars[idx % 3],
          phaseLabel: idx % 3 === 0 ? 'R' : idx % 3 === 1 ? 'Y' : 'B',
        }
      })

    const criticalNodes = nodes.filter((n) => n.tone === 'red').length
    const defaultNodeId = nodes[0]?.id ?? null
    return { nodes, edges, criticalNodes, defaultNodeId }
  }, [simulatedAssets])

  const scenarioDelta = scenario === 'Heatwave + 48h' ? 16 : scenario === 'Storm front' ? 11 : 0
  const appliedDelta = activeScenario === 'Heatwave + 48h' ? 16 : activeScenario === 'Storm front' ? 11 : 0

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen w-full">
        <div className="pulse-dot w-6 h-6" />
      </div>
    )
  }

  const kpiCards = kpis
    ? [
        {
          label: 'Total Assets',
          value: kpis.total_assets,
          unit: 'Units',
          delta: 'Across 8 regions',
          tone: 'up' as const,
          href: '/assets',
          color: '#EA7438',
          bars: [0.45, 0.72, 0.56, 0.88, 0.64, 0.94, 0.7, 0.82],
        },
        {
          label: 'At-Risk Transformers',
          value: kpis.at_risk + appliedDelta,
          unit: 'DTs',
          delta: `${kpis.open_work_orders} open WOs`,
          tone: 'warn' as const,
          href: '/india-intelligence',
          color: '#F59E0B',
          bars: [0.35, 0.55, 0.42, 0.78, 0.62, 0.85, 0.5, 0.68],
        },
        {
          label: 'Critical Priority',
          value: kpis.critical + (appliedDelta ? 2 : 0),
          unit: 'Alerts',
          delta: `${kpis.crews_available}/${kpis.total_crews} crews ready`,
          tone: 'down' as const,
          href: '/incidents',
          color: '#DC2626',
          bars: [0.5, 0.4, 0.7, 0.9, 0.55, 0.45, 0.8, 0.6],
        },
        {
          label: 'Outage Exposure',
          value: ((kpis.outage_exposure + appliedDelta * 1700) / 1000).toFixed(1),
          unit: 'k Customers',
          delta: activeScenario === 'Current conditions' ? 'Live telemetry' : activeScenario,
          tone: 'blue' as const,
          href: '/work-orders',
          color: '#3B82F6',
          bars: [0.6, 0.75, 0.48, 0.66, 0.88, 0.52, 0.74, 0.92],
        },
      ]
    : []

  return (
    <>
      <main className="main-area">
        <Topbar />

        <div className="content space-y-5">
          {/* Header Bar matching Image 2 */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="breadcrumb">
                OPERATIONS / <span>COMMAND CENTER</span>
              </div>
              <h1 className="font-[family-name:var(--font-body)] text-[26px] font-bold tracking-tight text-[#1E1916] mt-1">
                Overview
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-white border border-[#E6E0D6] text-sm">
                <Search size={14} className="text-[#756B63]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search assets, feeders..."
                  aria-label="Search assets"
                  className="bg-transparent outline-none text-[#1E1916] placeholder:text-[#948980] w-44 text-[13px]"
                />
              </div>

              <Badge tone={activeScenario === 'Current conditions' ? 'green' : 'amber'}>
                {activeScenario === 'Current conditions'
                  ? 'Live API Data'
                  : `Scenario: ${activeScenario}`}
              </Badge>

              <Link
                href="/reports"
                className="button text-[13px] no-underline"
              >
                <Download size={14} /> Export Report
              </Link>

              <button
                type="button"
                className="button primary text-[13px]"
                onClick={() => setShowSimulation(true)}
              >
                <Sparkles size={14} /> Run Simulation
              </button>
            </div>
          </div>

          {/* Row 1: 4 Signature KPI Cards with Dotted Matrix Charts */}
          {kpis && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {kpiCards.map((card, idx) => (
                <div
                  key={card.label}
                  className="dash-kpi-in bg-white border border-[#E8E2D8] rounded-[16px] p-5 flex flex-col justify-between gap-4 shadow-[0_1px_3px_rgba(30,25,22,0.03)] hover:border-[#D4C8B8] transition-colors"
                  style={{ '--dash-delay': `${idx * 45}ms` } as React.CSSProperties}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[13.5px] font-semibold text-[#1E1916]">
                      {card.label}
                    </span>
                    <Link
                      href={card.href}
                      aria-label={`Open ${card.label}`}
                      className="w-7 h-7 rounded-full border border-[#E8E2D8] bg-[#FAF8F4] text-[#756B63] hover:text-[#1E1916] hover:bg-[#EFE7DC] grid place-items-center transition-colors"
                    >
                      <ArrowUpRight size={13} />
                    </Link>
                  </div>

                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-[family-name:var(--font-body)] text-[30px] font-bold tracking-tight text-[#1E1916] leading-none t-num">
                          {card.value}
                        </span>
                        <span className="text-xs font-medium text-[#756B63]">{card.unit}</span>
                      </div>
                      <div className="mt-2 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#756B63]">
                        <span
                          className={`inline-block w-1.5 h-1.5 rounded-full ${
                            card.tone === 'down'
                              ? 'bg-[#DC2626]'
                              : card.tone === 'warn'
                              ? 'bg-[#D97706]'
                              : card.tone === 'blue'
                              ? 'bg-[#2563EB]'
                              : 'bg-[#16A34A]'
                          }`}
                        />
                        {card.delta}
                      </div>
                    </div>

                    <DottedMatrixSparkline values={card.bars} color={card.color} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Row 2: 2-Column Analytical Split (Pill Bar Chart + Semicircular Gauge) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Failure Risk Trend Bar Chart */}
            <section className="lg:col-span-7 bg-white border border-[#E8E2D8] rounded-[16px] p-5 shadow-[0_1px_3px_rgba(30,25,22,0.03)] flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-[family-name:var(--font-body)] text-[16px] font-bold text-[#1E1916] m-0">
                    Regional &amp; Asset Risk Exposure
                  </h2>
                  <p className="text-xs text-[#756B63] mt-0.5">
                    Mean calibrated failure probability derived from live SQLite telemetry
                  </p>
                </div>

                <div className="flex items-center gap-1.5 bg-[#F6F4EF] border border-[#E8E2D8] rounded-full p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setChartView('regions')}
                    className={`px-3 py-1 rounded-full font-medium transition-colors ${
                      chartView === 'regions'
                        ? 'bg-white text-[#1E1916] shadow-xs'
                        : 'text-[#756B63] hover:text-[#1E1916]'
                    }`}
                  >
                    By Region
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartView('top')}
                    className={`px-3 py-1 rounded-full font-medium transition-colors ${
                      chartView === 'top'
                        ? 'bg-white text-[#1E1916] shadow-xs'
                        : 'text-[#756B63] hover:text-[#1E1916]'
                    }`}
                  >
                    Top Assets
                  </button>
                </div>
              </div>

              <div className="mt-4 flex items-baseline gap-2">
                <span className="text-[28px] font-bold text-[#1E1916] tracking-tight t-num">
                  {kpis ? `${kpis.at_risk + appliedDelta}` : '0'}
                </span>
                <span className="text-xs text-[#756B63]">assets requiring preventive attention</span>
              </div>

              {/* Pill Bar Visualization matching Image 2 */}
              <div className="mt-6 h-[190px] flex items-end justify-between gap-2 sm:gap-3 pt-8 border-b border-[#F0ECE4] pb-2">
                {regionalBars.length > 0 ? (
                  regionalBars.map((bar, idx) => {
                    const isPeak = bar.pct === maxBarPct
                    const heightPct = Math.max(18, Math.round((bar.pct / Math.max(1, maxBarPct)) * 100))
                    return (
                      <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                        <div className="relative w-full max-w-[34px] h-full flex items-end justify-center">
                          {isPeak && (
                            <span
                              style={{
                                bottom: `calc(${chartsReady ? heightPct : 8}% + 6px)`,
                                transition: 'bottom 550ms var(--ease-gg)',
                              }}
                              className="absolute px-2 py-0.5 rounded-full bg-[#D4581F] text-white text-[10px] font-bold shadow-sm whitespace-nowrap t-num"
                            >
                              {bar.pct}%
                            </span>
                          )}
                          <div
                            className="dash-bar-fill w-full rounded-t-[10px] rounded-b-[4px]"
                            style={{
                              height: chartsReady ? `${heightPct}%` : '8%',
                              transitionDelay: `${idx * 24}ms`,
                              background: isPeak
                                ? 'linear-gradient(180deg, #F08045 0%, #D4581F 100%)'
                                : '#EDE9E2',
                            }}
                            title={`${bar.label}: ${bar.pct}%`}
                          />
                        </div>
                        <span className="text-[11px] font-medium text-[#756B63] truncate max-w-full">
                          {bar.label}
                        </span>
                      </div>
                    )
                  })
                ) : (
                  <div className="w-full text-center text-xs text-[#756B63] py-12">
                    No regional risk metrics available.
                  </div>
                )}
              </div>
            </section>

            {/* Right: Semicircular Segmented Grid Health Gauge */}
            <section className="lg:col-span-5 bg-white border border-[#E8E2D8] rounded-[16px] p-5 shadow-[0_1px_3px_rgba(30,25,22,0.03)] flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-[family-name:var(--font-body)] text-[16px] font-bold text-[#1E1916] m-0">
                    Grid Health Breakdown
                  </h2>
                  <p className="text-xs text-[#756B63] mt-0.5">
                    Fleet-wide transformer insulation &amp; load score
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#F6F4EF] border border-[#E8E2D8] text-[11px] font-medium text-[#5E554E]">
                  {simulatedAssets.length} Assets
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11.5px] text-[#5E554E] mt-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
                  Healthy ({fleetHealthBreakdown.healthyCount})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#EA7438]" />
                  Elevated ({fleetHealthBreakdown.elevatedCount})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#DC2626]" />
                  Critical ({fleetHealthBreakdown.criticalCount})
                </span>
              </div>

              <SemicircularSegmentedGauge
                percentage={fleetHealthBreakdown.avgHealth}
                label="Overall Fleet Health"
                sublabel={`${fleetHealthBreakdown.criticalCount} critical units flagged`}
              />
            </section>
          </div>

          {/* Row 3: Priority Fleet Risk Queue Table (Image 2 Clean Light Table) */}
          <Panel
            title="Fleet risk ranking"
            eyebrow="PRIORITY QUEUE"
            action={
              <div className="panel-actions">
                <div className="flex items-center gap-1.5 text-xs text-[#756B63]">
                  <SlidersHorizontal size={13} />
                </div>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as 'probability' | 'health')}
                  aria-label="Sort assets"
                >
                  <option value="probability">Sort: Failure risk</option>
                  <option value="health">Sort: Health score</option>
                </select>
              </div>
            }
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ASSET</th>
                    <th>HEALTH</th>
                    <th>FAILURE PROB.</th>
                    <th>ANOMALY</th>
                    <th>OUTAGE RISK</th>
                    <th>IMPACT</th>
                    <th>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAssets.slice(0, 10).map((asset) => (
                    <tr key={asset.asset_id}>
                      <td>
                        <div className="asset-name">
                          <span
                            className={`risk-dot ${
                              asset.risk_band === 'CRITICAL'
                                ? 'critical'
                                : asset.risk_band === 'HIGH'
                                ? 'high'
                                : 'low'
                            }`}
                          />
                          <div>
                            <strong>{asset.asset_id}</strong>
                            <span>
                              {asset.asset_name} · {asset.region}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="health-cell">
                          <div className="health-bar">
                            <i
                              style={{ width: `${asset.health_score || 0}%` }}
                              className={
                                (asset.health_score || 0) < 40
                                  ? 'red'
                                  : (asset.health_score || 0) < 65
                                  ? 'amber'
                                  : 'green'
                              }
                            />
                          </div>
                          <b>{asset.health_score || '?'}%</b>
                        </div>
                      </td>
                      <td>
                        <strong
                          className={
                            (asset.failure_probability || 0) > 0.7
                              ? 'text-red'
                              : (asset.failure_probability || 0) > 0.4
                              ? 'text-amber'
                              : 'text-green'
                          }
                        >
                          {Math.round((asset.failure_probability || 0) * 100)}%
                        </strong>
                      </td>
                      <td>
                        <Badge
                          tone={
                            asset.anomaly_status && asset.anomaly_status !== 'Normal'
                              ? 'amber'
                              : 'green'
                          }
                        >
                          {asset.anomaly_status || 'Normal'}
                        </Badge>
                      </td>
                      <td>
                        <Badge
                          tone={
                            asset.risk_band === 'CRITICAL'
                              ? 'red'
                              : asset.risk_band === 'HIGH'
                              ? 'amber'
                              : 'green'
                          }
                        >
                          {asset.risk_band || 'LOW'}
                        </Badge>
                      </td>
                      <td className="t-num font-medium">
                        {(asset.customers_served / 1000).toFixed(1)}k
                      </td>
                      <td>
                        <Link
                          href={`/assets/${asset.asset_id}`}
                          className="action-link font-semibold no-underline"
                        >
                          Inspect <ChevronRight size={13} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredAssets.length === 0 && (
                <div className="empty">No matching assets found.</div>
              )}
            </div>
          </Panel>

          {/* Row 4: Grid Topology + Alert Center */}
          <div className="dashboard-grid">
            <Panel
              title="Grid topology"
              eyebrow="SUBSTATION MESH"
              action={
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  <div className="flex items-center p-0.5 rounded-full bg-[#F3EFE9] border border-[#E8E2D8]">
                    <button
                      type="button"
                      onClick={() => setTopoMode('topology')}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                        topoMode === 'topology'
                          ? 'bg-white text-[#1E1916] shadow-xs'
                          : 'text-[#756B63] hover:text-[#1E1916]'
                      }`}
                    >
                      Topology
                    </button>
                    <button
                      type="button"
                      onClick={() => setTopoMode('phase')}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                        topoMode === 'phase'
                          ? 'bg-white text-[#1E1916] shadow-xs'
                          : 'text-[#756B63] hover:text-[#1E1916]'
                      }`}
                    >
                      Load Flow
                    </button>
                  </div>
                  <Link
                    href="/grid"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C2501B] hover:text-[#9A3C12] no-underline transition-colors whitespace-nowrap"
                  >
                    3D Twin <ArrowUpRight size={13} />
                  </Link>
                </div>
              }
            >
              {(() => {
                const { nodes, edges, defaultNodeId } = topologyData
                const activeId = hoveredNodeId ?? selectedNodeId ?? defaultNodeId
                const activeNode = nodes.find((n) => n.id === activeId) ?? nodes[0] ?? null
                const statusColor = (tone: 'red' | 'amber' | 'green') =>
                  tone === 'red' ? '#EF4444' : tone === 'amber' ? '#F59E0B' : '#22C55E'
                const statusLabel = (tone: 'red' | 'amber' | 'green') =>
                  tone === 'red' ? 'Critical' : tone === 'amber' ? 'At Risk' : 'Healthy'
                const statusBadgeStyle = (tone: 'red' | 'amber' | 'green') =>
                  tone === 'red'
                    ? 'bg-[#EF4444]/18 text-[#FCA5A5] border-[#EF4444]/35'
                    : tone === 'amber'
                    ? 'bg-[#F59E0B]/18 text-[#FCD34D] border-[#F59E0B]/35'
                    : 'bg-[#22C55E]/16 text-[#86EFAC] border-[#22C55E]/35'

                return (
                  <div className="topo-viewport">
                    <div className="topo-grid-bg" aria-hidden="true" />
                    <div className="topo-dot-matrix" aria-hidden="true" />

                    {/* Top Tactical HUD Bar */}
                    <div className="relative z-10 flex items-center justify-between gap-2 flex-wrap px-3.5 pt-3.5 pb-1">
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#1B130F]/80 backdrop-blur-md border border-[#E8D2BA]/15 text-[11px] font-medium text-[#F5ECE1]">
                        <span className="topo-live-dot w-2 h-2 rounded-full bg-[#22C55E] shrink-0" />
                        <span>Live Mesh</span>
                        <span className="text-[#C7B39C]">· {nodes.length} Substations</span>
                      </div>

                      {topoMode === 'topology' ? (
                        <div className="inline-flex items-center gap-3 px-2.5 py-1 rounded-full bg-[#1B130F]/75 backdrop-blur-md border border-[#E8D2BA]/12 text-[10.5px] font-medium text-[#D8C7B4]">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" /> Healthy
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" /> At risk
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" /> Critical
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-3 px-2.5 py-1 rounded-full bg-[#1B130F]/75 backdrop-blur-md border border-[#E8D2BA]/12 text-[10.5px] font-medium text-[#D8C7B4]">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2 h-1 rounded-full bg-[var(--phase-r)]" /> R Phase
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2 h-1 rounded-full bg-[var(--phase-y)]" /> Y Phase
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2 h-1 rounded-full bg-[var(--phase-b)]" /> B Phase
                          </span>
                        </div>
                      )}
                    </div>

                    {nodes.length === 0 ? (
                      <div className="relative z-10 flex flex-col items-center justify-center py-20 px-6 text-center">
                        <Network size={22} className="text-[#B18A63] mb-2" />
                        <p className="text-sm font-medium text-[#F5ECE1]">No substation telemetry loaded</p>
                        <p className="text-xs text-[#A89583] mt-1">
                          Connect a feeder dataset or switch scenario to render live mesh links.
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* Interactive SVG Mesh */}
                        <div className="relative z-10 px-1 pt-0 pb-1">
                          <svg
                            viewBox="0 0 600 288"
                            className="w-full h-[258px] sm:h-[272px] select-none"
                            role="img"
                            aria-label="Interactive substation grid topology mesh"
                          >
                            <defs>
                              <filter id="topoGlow" x="-60%" y="-60%" width="220%" height="220%">
                                <feGaussianBlur stdDeviation="4.5" result="blur" />
                                <feMerge>
                                  <feMergeNode in="blur" />
                                  <feMergeNode in="SourceGraphic" />
                                </feMerge>
                              </filter>
                              <radialGradient id="haloRed" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#EF4444" stopOpacity="0.48" />
                                <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
                              </radialGradient>
                              <radialGradient id="haloAmber" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.38" />
                                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                              </radialGradient>
                              <radialGradient id="haloGreen" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#22C55E" stopOpacity="0.34" />
                                <stop offset="100%" stopColor="#22C55E" stopOpacity="0" />
                              </radialGradient>
                            </defs>

                            {/* Subtle Polar Radar Rings & Crosshairs */}
                            <g stroke="rgba(232, 210, 186, 0.08)" fill="none" strokeWidth="0.9">
                              <circle cx="300" cy="148" r="64" strokeDasharray="3 5" />
                              <circle cx="300" cy="148" r="128" />
                              <circle cx="300" cy="148" r="198" strokeDasharray="2 7" />
                              <line x1="60" y1="148" x2="540" y2="148" strokeOpacity="0.55" />
                              <line x1="300" y1="22" x2="300" y2="274" strokeOpacity="0.55" />
                            </g>

                            {/* Corner Reticle Marks */}
                            <g stroke="rgba(210, 191, 165, 0.25)" strokeWidth="1" fill="none">
                              <path d="M22 30 V18 H34" />
                              <path d="M566 18 H578 V30" />
                              <path d="M22 258 V270 H34" />
                              <path d="M566 270 H578 V258" />
                            </g>

                            {/* Feeder / Transmission Corridors */}
                            {edges.map((edge) => {
                              const isConnected =
                                activeNode &&
                                (edge.from.id === activeNode.id || edge.to.id === activeNode.id)
                              const strokeCol = topoMode === 'phase' ? edge.phaseColor : edge.riskColor
                              const lineOpacity = !activeNode ? 0.78 : isConnected ? 1 : 0.26
                              const d = `M ${edge.from.x} ${edge.from.y} L ${edge.to.x} ${edge.to.y}`

                              return (
                                <g
                                  key={edge.id}
                                  style={{
                                    opacity: lineOpacity,
                                    transition: 'opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                                  }}
                                >
                                  {/* Ambient glowing track */}
                                  <path
                                    d={d}
                                    fill="none"
                                    stroke={strokeCol}
                                    strokeWidth={isConnected ? 6.5 : 4}
                                    strokeOpacity={isConnected ? 0.24 : 0.14}
                                    strokeLinecap="round"
                                  />
                                  {/* Solid core conductor */}
                                  <path
                                    d={d}
                                    fill="none"
                                    stroke={strokeCol}
                                    strokeWidth={isConnected ? 2 : 1.3}
                                    strokeOpacity={isConnected ? 0.85 : 0.55}
                                    strokeLinecap="round"
                                  />
                                  {/* Animated energy-flow pulse */}
                                  <path
                                    d={d}
                                    fill="none"
                                    stroke="#FFF4E8"
                                    strokeWidth={isConnected ? 1.5 : 1}
                                    strokeOpacity={isConnected ? 0.92 : 0.5}
                                    strokeDasharray="6 22"
                                    strokeLinecap="round"
                                    className="topo-flow-line"
                                  />
                                </g>
                              )
                            })}

                            {/* Substation Nodes */}
                            {nodes.map((node) => {
                              const isActive = activeNode?.id === node.id
                              const isDimmed =
                                !!activeNode &&
                                !isActive &&
                                !edges.some(
                                  (e) =>
                                    (e.from.id === activeNode.id && e.to.id === node.id) ||
                                    (e.to.id === activeNode.id && e.from.id === node.id)
                                )
                              const col = statusColor(node.tone)
                              const haloId =
                                node.tone === 'red'
                                  ? 'url(#haloRed)'
                                  : node.tone === 'amber'
                                  ? 'url(#haloAmber)'
                                  : 'url(#haloGreen)'
                              const pillWidth = Math.max(76, node.shortName.length * 6.5 + 44)
                              const pillX = node.x - pillWidth / 2
                              const pillY = node.labelPos === 'top' ? node.y - 42 : node.y + 22

                              return (
                                <g
                                  key={node.id}
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`${node.id} substation: ${node.avgHealth}% health, ${node.count} assets, ${statusLabel(node.tone)}`}
                                  data-active={isActive ? 'true' : 'false'}
                                  className="topo-node-v2"
                                  style={{ opacity: isDimmed ? 0.42 : 1 }}
                                  onClick={() => setSelectedNodeId(node.id)}
                                  onMouseEnter={() => setHoveredNodeId(node.id)}
                                  onMouseLeave={() => setHoveredNodeId(null)}
                                  onFocus={() => setSelectedNodeId(node.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault()
                                      setSelectedNodeId(node.id)
                                    }
                                  }}
                                >
                                  {/* Ambient glow halo */}
                                  <circle cx={node.x} cy={node.y} r={isActive ? 32 : 24} fill={haloId} />

                                  {/* Expanding pulse ring ONLY on critical nodes */}
                                  {node.tone === 'red' && (
                                    <circle
                                      cx={node.x}
                                      cy={node.y}
                                      r="13"
                                      fill="none"
                                      stroke={col}
                                      strokeWidth="1.5"
                                      className="topo-ping-ring"
                                    />
                                  )}

                                  {/* Outer tactical reticle */}
                                  <g className="topo-reticle">
                                    <circle
                                      cx={node.x}
                                      cy={node.y}
                                      r={isActive ? 17 : 14}
                                      fill="none"
                                      stroke={isActive ? '#F5ECE1' : col}
                                      strokeOpacity={isActive ? 0.8 : 0.45}
                                      strokeWidth={isActive ? 1.3 : 1}
                                      strokeDasharray={isActive ? '4 3' : 'none'}
                                    />
                                    {/* Core obsidian node housing */}
                                    <circle
                                      cx={node.x}
                                      cy={node.y}
                                      r="9.5"
                                      fill="#18110D"
                                      stroke={col}
                                      strokeWidth="2"
                                      filter={isActive ? 'url(#topoGlow)' : undefined}
                                    />
                                    {/* Inner status beacon */}
                                    <circle cx={node.x} cy={node.y} r="3.6" fill={col} />
                                  </g>

                                  {/* Frosted coordinate pill label */}
                                  <g pointerEvents="none">
                                    <rect
                                      x={pillX}
                                      y={pillY}
                                      width={pillWidth}
                                      height="20"
                                      rx="10"
                                      fill={isActive ? 'rgba(42, 30, 23, 0.96)' : 'rgba(22, 15, 11, 0.84)'}
                                      stroke={isActive ? col : 'rgba(232, 210, 186, 0.18)'}
                                      strokeWidth={isActive ? 1.15 : 0.8}
                                    />
                                    <text
                                      x={node.x}
                                      y={pillY + 13.5}
                                      textAnchor="middle"
                                      fill="#F5ECE1"
                                      fontSize="10"
                                      fontWeight="600"
                                      style={{ fontFamily: 'var(--font-body)' }}
                                    >
                                      {node.shortName}{' '}
                                      <tspan fill={col} fontWeight="700">
                                        {node.avgHealth}%
                                      </tspan>
                                    </text>
                                  </g>
                                </g>
                              )
                            })}
                          </svg>
                        </div>

                        {/* Floating Bottom Telemetry HUD Bar */}
                        {activeNode && (
                          <div className="relative z-10 mx-3 mb-3 px-3.5 py-2.5 rounded-[12px] bg-[#1F1611]/86 backdrop-blur-md border border-[#E8D2BA]/15 flex items-center justify-between gap-3 flex-wrap">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: statusColor(activeNode.tone),
                                  boxShadow: `0 0 10px ${statusColor(activeNode.tone)}`,
                                }}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-[12.5px] font-semibold text-[#FBF5EE] truncate">
                                    {activeNode.id}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-full border text-[9.5px] font-bold uppercase tracking-wider shrink-0 ${statusBadgeStyle(
                                      activeNode.tone
                                    )}`}
                                  >
                                    {statusLabel(activeNode.tone)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 mt-0.5 text-[11px] text-[#C8B5A1] flex-wrap t-num">
                                  <span>
                                    Health <strong className="text-[#F5ECE1]">{activeNode.avgHealth}%</strong>
                                  </span>
                                  <span>
                                    Risk <strong className="text-[#F5ECE1]">{activeNode.avgProb}%</strong>
                                  </span>
                                  <span>
                                    Assets <strong className="text-[#F5ECE1]">{activeNode.count}</strong>
                                  </span>
                                  <span>
                                    Impact{' '}
                                    <strong className="text-[#F5ECE1]">
                                      {activeNode.customers >= 1000
                                        ? `${(activeNode.customers / 1000).toFixed(1)}k`
                                        : activeNode.customers}
                                    </strong>
                                  </span>
                                </div>
                              </div>
                            </div>

                            <Link
                              href={`/assets/${encodeURIComponent(activeNode.topAssetId)}`}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#DC6A2F] hover:bg-[#C2501B] text-white text-[11.5px] font-semibold no-underline transition-colors shrink-0"
                            >
                              Inspect <ArrowUpRight size={12.5} />
                            </Link>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )
              })()}
            </Panel>

            <Panel title="Alert center" eyebrow="REQUIRES ATTENTION">
              <div className="alerts">
                {alerts
                  .filter((a) => !acknowledged.includes(a.alert_id))
                  .slice(0, 4)
                  .map((alert) => (
                    <div className="alert-row" key={alert.alert_id}>
                      <span
                        className={`alert-icon ${
                          alert.severity === 'CRITICAL'
                            ? 'red'
                            : alert.severity === 'WARNING'
                            ? 'amber'
                            : 'blue'
                        }`}
                      >
                        <AlertTriangle size={15} />
                      </span>
                      <div>
                        <strong>{alert.title}</strong>
                        <span>
                          {alert.asset_id} · {new Date(alert.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <button
                        className="ack"
                        onClick={() => {
                          setAcknowledged([...acknowledged, alert.alert_id])
                          fetch(`${API_BASE}/api/alerts/${alert.alert_id}/acknowledge`, {
                            method: 'POST',
                            credentials: 'include',
                          })
                          const savedRead = JSON.parse(
                            localStorage.getItem('gridguard_read_notifs') || '[]'
                          )
                          const nextRead = new Set([...savedRead, alert.alert_id])
                          localStorage.setItem(
                            'gridguard_read_notifs',
                            JSON.stringify(Array.from(nextRead))
                          )
                          window.dispatchEvent(new Event('gridguard_notifs_changed'))
                        }}
                      >
                        <Check size={14} /> Acknowledge
                      </button>
                    </div>
                  ))}
              </div>
              {acknowledged.length > 0 && (
                <div className="acknowledged">
                  <Check size={14} /> {acknowledged.length} alert(s) acknowledged
                </div>
              )}
            </Panel>
          </div>
        </div>
      </main>

      {showSimulation && (
        <div className="modal-backdrop dash-modal-backdrop" onClick={() => setShowSimulation(false)}>
          <div className="modal dash-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="eyebrow">SIMULATION LAB · DEMO</div>
                <h2>Run scenario analysis</h2>
              </div>
              <button className="icon-btn" onClick={() => setShowSimulation(false)}>
                <X size={18} />
              </button>
            </div>
            <p className="modal-copy">
              Explore how synthetic weather or load conditions change fleet risk. Results are illustrative decision support only.
            </p>
            <label className="field-label">
              Scenario
              <select value={scenario} onChange={(e) => setScenario(e.target.value)}>
                <option>Current conditions</option>
                <option>Heatwave + 48h</option>
                <option>Storm front</option>
              </select>
            </label>
            <div className="scenario-result">
              <div>
                <span>At-risk assets</span>
                <strong>
                  {kpis?.at_risk || 0} <em>{scenarioDelta ? `+${scenarioDelta}` : 'baseline'}</em>
                </strong>
              </div>
              <div>
                <span>Outage exposure</span>
                <strong>
                  {(kpis?.outage_exposure || 0) / 1000}k{' '}
                  <em>{scenarioDelta ? `+${(scenarioDelta * 1.7).toFixed(1)}k` : 'baseline'}</em>
                </strong>
              </div>
              <div>
                <span>Critical assets</span>
                <strong>
                  {kpis?.critical || 0} <em>{scenarioDelta ? '+2' : 'baseline'}</em>
                </strong>
              </div>
            </div>
            <div className="modal-actions">
              <button className="button" onClick={() => setShowSimulation(false)}>
                Cancel
              </button>
              <button
                className="button primary"
                onClick={() => {
                  setActiveScenario(scenario)
                  setShowSimulation(false)
                }}
              >
                <Sparkles size={15} /> Apply scenario
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
