'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  Clock,
  Cpu,
  Database,
  Globe,
  Layers,
  Lock,
  Radio,
  Shield,
  ShieldCheck,
  Thermometer,
  User,
  Zap,
} from 'lucide-react'
import RoiCalculator from './components/RoiCalculator'
import PilotRequestForm from './components/PilotRequestForm'
import {
  Reveal,
  ScrollProgressBar,
  useProgressiveMotion,
  useScrolled,
} from './components/MotionPrimitives'
import {
  fetchCurrentSession,
  logoutCurrentSession,
  subscribeToSessionSync,
  SessionUser,
} from '../lib/authClient'

const previewTabs = [
  {
    id: 'overview',
    label: 'Overview',
    image: '/images/hero-substation.jpg',
    badge: '11kV / 33kV Grid',
    healthPct: 92,
    healthLabel: 'Healthy',
    thermalTemp: '82°C',
    thermalAsset: 'DT-1024 · Feeder North',
    atcScore: '98%',
    atcStatus: 'Suspicious Activity',
    atcBars: [35, 50, 42, 68, 76, 95],
    sparkPath: 'M2 24 C14 22, 22 14, 34 15 C44 16, 48 6, 58 4',
    phases: { r: 34, y: 33, b: 33 },
    href: '/dashboard',
  },
  {
    id: 'intelligence',
    label: 'Intelligence',
    image: '/images/hero-transformer.jpg',
    badge: 'AT&C & DGA AI',
    healthPct: 86,
    healthLabel: 'Monitored',
    thermalTemp: '87°C',
    thermalAsset: 'DT-2048 · Zone East',
    atcScore: '94%',
    atcStatus: 'Meter Bypass Flag',
    atcBars: [48, 62, 56, 82, 90, 74],
    sparkPath: 'M2 22 C12 18, 22 10, 34 12 C44 14, 48 8, 58 3',
    phases: { r: 41, y: 31, b: 28 },
    href: '/india-intelligence',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    image: '/images/hero-solar.jpg',
    badge: 'Solar & BESS Feed',
    healthPct: 95,
    healthLabel: 'Balanced',
    thermalTemp: '74°C',
    thermalAsset: 'DT-3109 · Park Microgrid',
    atcScore: '12%',
    atcStatus: 'Normal Technical Loss',
    atcBars: [22, 28, 32, 24, 30, 18],
    sparkPath: 'M2 18 C14 20, 24 19, 36 16 C46 14, 52 15, 58 13',
    phases: { r: 33, y: 34, b: 33 },
    href: '/assets',
  },
  {
    id: 'reports',
    label: 'Reports',
    image: '/images/hero-substation.jpg',
    badge: 'CERC / SERC RCA',
    healthPct: 91,
    healthLabel: 'Compliant',
    thermalTemp: '79°C',
    thermalAsset: 'Circle Summary · Today',
    atcScore: '89%',
    atcStatus: 'Audit Ready',
    atcBars: [40, 58, 65, 72, 80, 88],
    sparkPath: 'M2 23 C14 19, 26 17, 36 13 C46 10, 52 9, 58 7',
    phases: { r: 35, y: 33, b: 32 },
    href: '/reports',
  },
] as const

const summaryMetrics = [
  { value: '48–72h', label: 'Early warning window', Icon: Clock },
  { value: '250 DTs', label: 'Illustrative circle model', Icon: Layers },
  { value: 'AT&C', label: 'Theft vs. technical overload', Icon: Shield },
  { value: 'EN / HI / GU', label: 'Vernacular field dispatch', Icon: Globe },
] as const

const approachSteps = [
  {
    step: '01. INGEST',
    description: 'Modbus-TCP, MQTT, SCADA CSV',
    Icon: Database,
  },
  {
    step: '02. TRIANGULATE',
    description: 'Thermal, DGA & AT&C AI',
    Icon: Cpu,
  },
  {
    step: '03. DISPATCH',
    description: 'R/Y/B phase advisor, multilingual crew checklists, and RCA reports',
    Icon: Radio,
  },
] as const

const capabilityRows = [
  {
    num: '01',
    title: 'AT&C theft triangulation',
    description: 'Separates nighttime feeder hooking & meter bypass from genuine thermal overload.',
    tag: 'India-first',
    href: '/india-intelligence',
  },
  {
    num: '02',
    title: 'Surgical phase advisor',
    description: 'Recommends single-phase R/Y/B tap shifts in 45°C+ heatwaves without blind blackouts.',
    tag: 'Zero blackouts',
    href: '/india-intelligence',
  },
  {
    num: '03',
    title: '48–72h thermal & DGA AI',
    description: 'Isolation Forest & failure probability scoring on winding hotspot and oil moisture.',
    tag: 'Predictive ML',
    href: '/dashboard',
  },
  {
    num: '04',
    title: 'Automated SERC / CERC RCA',
    description: 'Exports regulatory PDF dossiers with pre-fault sensor timelines and crew logs.',
    tag: 'Compliance',
    href: '/reports',
  },
  {
    num: '05',
    title: 'Hardware edge ingestion',
    description: 'Streams live Modbus-TCP (:5502), MQTT/JSON (:5883), or batch SCADA CSVs.',
    tag: 'Edge',
    href: '/integrations',
  },
  {
    num: '06',
    title: 'Vernacular crew dispatch',
    description: 'Generates pole-ready Hindi, Gujarati, and English field checklists for linemen.',
    tag: 'Field sync',
    href: '/work-orders',
  },
] as const

const faqItems = [
  {
    question: 'How does GridGuard detect failure 48–72 hours early?',
    answer:
      'Hotspot trajectories, R/Y/B phase unbalance, Dissolved Gas Analysis (DGA) trends, and heatwave forecasts combine into a calibrated failure-probability score before a burnout.',
  },
  {
    question: 'Do we need to replace existing RTUs?',
    answer:
      'No. GridGuard AI streams directly over Modbus-TCP (:5502), MQTT/JSON (:5883), or scheduled SCADA CSV batch uploads.',
  },
  {
    question: 'How does theft triangulation avoid false alarms?',
    answer:
      'It correlates midnight feeder load anomalies against transformer thermal signatures and seasonal weather curves to distinguish unauthorized hooking from legitimate cooling load.',
  },
  {
    question: 'Can field teams get checklists in regional languages?',
    answer:
      'Yes. Work orders generate structured pole-ready checklists in English, Hindi (हिन्दी), and Gujarati (ગુજરાતી) for immediate WhatsApp crew dispatch.',
  },
  {
    question: 'Does it generate CERC / SERC RCA reports?',
    answer:
      'Yes. Every incident compiles pre-fault telemetry, weather data, and crew dispatch timelines into a downloadable PDF Root Cause Analysis report.',
  },
] as const

export default function LandingPage() {
  const rootRef = useRef<HTMLDivElement>(null)
  const [activeTabIdx, setActiveTabIdx] = useState(0)
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [authUser, setAuthUser] = useState<SessionUser | null>(null)
  const [previewReady, setPreviewReady] = useState(false)

  useProgressiveMotion(rootRef)
  const isScrolled = useScrolled(40)

  useEffect(() => {
    fetchCurrentSession().then((res) => setAuthUser(res?.user || null))
    return subscribeToSessionSync((ev) => setAuthUser(ev.type === 'SIGNED_IN' ? ev.user : null))
  }, [])

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setPreviewReady(true))
    return () => window.cancelAnimationFrame(raf)
  }, [])

  const activePreview = previewTabs[activeTabIdx]
  const controlHref = (target: string) =>
    authUser ? target : `/login?next=${encodeURIComponent(target)}`

  const arcRadius = 38
  const halfCircumference = Math.PI * arcRadius
  const targetDashOffset = halfCircumference * (1 - activePreview.healthPct / 100)
  const dashOffset = previewReady ? targetDashOffset : halfCircumference

  return (
    <div
      ref={rootRef}
      className="gg gg-public min-h-screen overflow-x-clip bg-[#FAF5EE] text-[#3B2114] selection:bg-[#DC6A2F] selection:text-white"
    >
      <ScrollProgressBar />

      {/* Warm Atmospheric Hero Zone */}
      <div
        className="relative"
        style={{
          background:
            'radial-gradient(ellipse 80% 55% at 70% 10%, rgba(239, 223, 204, 0.72), transparent 70%), linear-gradient(180deg, #FBF7F1 0%, #F4EAE0 65%, #EFE2D3 100%)',
        }}
      >
        {/* Top Floating Pill Navigation */}
        <header className="sticky top-0 z-40 gg-wrap pt-4 pb-2 gg-hero-nav">
          <div className={`gg-nav ${isScrolled ? 'gg-nav-scrolled' : ''}`}>
            <div className="flex items-center gap-4">
              <Link href="/" className="flex items-center gap-2.5 no-underline">
                <span className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-[#C67438] to-[#4B2818] text-white grid place-items-center shadow-sm">
                  <Zap size={16} strokeWidth={2.4} />
                </span>
                <span className="font-[family-name:var(--font-body)] font-bold tracking-[0.04em] text-[15px] text-[#3B2114]">
                  GRIDGUARD AI
                </span>
              </Link>
              <span className="hidden lg:block h-5 w-px bg-[#E4D9C9]" />
            </div>

            <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-[14px] font-medium text-[#5E4738]">
              <a href="#platform" className="hover:text-[#3B2114] transition-colors">
                Platform
              </a>
              <a href="#approach" className="hover:text-[#3B2114] transition-colors">
                Intelligence
              </a>
              <a href="#capabilities" className="hover:text-[#3B2114] transition-colors">
                Solutions
              </a>
              <a href="#roi-calculator" className="hover:text-[#3B2114] transition-colors">
                ROI
              </a>
              <a href="#faq" className="hover:text-[#3B2114] transition-colors">
                About
              </a>
            </nav>

            <div className="flex items-center gap-3">
              <span className="hidden sm:block h-5 w-px bg-[#E4D9C9]" />
              {authUser ? (
                <button
                  type="button"
                  onClick={() => logoutCurrentSession()}
                  className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#3B2114] hover:text-[#C2501B] px-2.5 py-1.5 transition-colors cursor-pointer"
                >
                  <User size={15} /> Sign Out
                </button>
              ) : (
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#3B2114] hover:text-[#C2501B] px-2.5 py-1.5 no-underline transition-colors"
                >
                  <User size={15} /> Sign In
                </Link>
              )}
              <a
                href={authUser ? '/dashboard' : '#pilot'}
                className="gg-cta-primary inline-flex items-center gap-2 rounded-full bg-[#4B2818] hover:bg-[#361B0F] text-[#FCF9F4] px-5 py-2.5 text-[13.5px] font-semibold no-underline shadow-sm"
              >
                {authUser ? 'Open Console' : 'Request a Pilot'}
                <ArrowRight size={14} className="gg-arrow" />
              </a>
            </div>
          </div>
        </header>

        {/* Hero Section */}
        <section id="platform" className="gg-wrap relative z-10">
          <div className="gg-hero">
            {/* Left Copy & CTAs */}
            <div className="space-y-6">
              <div
                className="gg-hero-in inline-flex items-center gap-2 rounded-full bg-[#EFE3D4] border border-[#DFCEBA] px-3.5 py-1.5 text-[11px] font-bold tracking-[0.09em] uppercase text-[#7B4B2A]"
                style={{ '--hero-delay': '40ms', '--hero-dur': '450ms', '--hero-y': '12px' } as React.CSSProperties}
              >
                <Zap size={12} className="text-[#D4652A]" />
                Predictive Grid &amp; Transformer Intelligence
              </div>

              <h1
                className="gg-hero-in font-[family-name:var(--font-heading)] text-[44px] sm:text-[56px] leading-[1.03] tracking-[-0.025em] font-semibold text-[#3B2114]"
                style={{ '--hero-delay': '100ms', '--hero-dur': '600ms', '--hero-y': '16px' } as React.CSSProperties}
              >
                Predict Grid Failures. Prevent the Outage.
              </h1>

              <p
                className="gg-hero-in text-[16.5px] leading-[1.6] text-[#5E4738] max-w-[490px]"
                style={{ '--hero-delay': '180ms', '--hero-dur': '520ms', '--hero-y': '12px' } as React.CSSProperties}
              >
                AI-powered transformer health, theft intelligence, and preventive field operations for India&apos;s 11kV and 33kV distribution grids.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link
                  href={controlHref('/dashboard')}
                  className="gg-hero-in gg-cta-primary inline-flex items-center gap-2.5 rounded-full bg-[#4B2818] hover:bg-[#341A0E] text-[#FCF9F4] px-6 py-3.5 text-[14.5px] font-semibold no-underline shadow-md"
                  style={{ '--hero-delay': '240ms', '--hero-dur': '500ms', '--hero-y': '10px' } as React.CSSProperties}
                >
                  {!authUser && <Lock size={14} />}
                  {authUser ? 'Open Command Center' : 'Explore the Platform'}
                  <ArrowRight size={15} className="gg-arrow" />
                </Link>
                <a
                  href="#pilot"
                  className="gg-hero-in gg-cta-secondary inline-flex items-center gap-2 rounded-full bg-[#FCF9F4] hover:bg-[#F3EAE0] border border-[#D7C6B3] text-[#3B2114] px-6 py-3.5 text-[14.5px] font-medium no-underline"
                  style={{ '--hero-delay': '320ms', '--hero-dur': '500ms', '--hero-y': '10px' } as React.CSSProperties}
                >
                  Request a 30-Day Pilot
                  <ArrowRight size={15} className="gg-arrow" />
                </a>
              </div>

              <div
                className="gg-hero-in flex items-center gap-2 text-[13px] font-medium text-[#6D5748] pt-1"
                style={{ '--hero-delay': '380ms', '--hero-dur': '460ms', '--hero-y': '8px' } as React.CSSProperties}
              >
                <ShieldCheck size={16} className="text-[#7B4B2A] shrink-0" />
                <span>Built for DISCOMs · Industrial Parks · Solar &amp; BESS · EV Charging Hubs</span>
              </div>
            </div>

            {/* Right Framed Platform Showcase Card */}
            <div className="gg-hero-preview rounded-[20px] bg-[#FCF9F4] border border-[#DFD2C3] shadow-[0_24px_60px_rgba(59,33,20,0.12)] overflow-hidden transition-colors duration-200 hover:border-[#CFBCAE]">
              {/* Preview App Bar */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#EAE0D3] bg-[#FDFBF8]">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.04em] text-[#3B2114]">
                    <span className="w-4 h-4 rounded bg-[#B16A39] text-white grid place-items-center">
                      <Zap size={10} />
                    </span>
                    GRIDGUARD AI
                  </span>
                  <div className="hidden sm:flex items-center gap-3 text-[11.5px]" role="tablist" aria-label="Platform preview views">
                    {previewTabs.map((tab, idx) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={activeTabIdx === idx}
                        onClick={() => setActiveTabIdx(idx)}
                        className={`px-1.5 py-0.5 rounded transition-colors duration-200 cursor-pointer ${
                          activeTabIdx === idx
                            ? 'font-semibold text-[#3B2114] underline underline-offset-4 decoration-[#D4652A] decoration-2'
                            : 'text-[#867568] hover:text-[#3B2114]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 text-[11px] text-[#5E4738]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#15803D]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" /> Live
                  </span>
                  <Bell size={13} className="text-[#867568]" />
                  <span className="w-5 h-5 rounded-full bg-[#C67438] text-white text-[10px] font-bold grid place-items-center">
                    A
                  </span>
                </div>
              </div>

              {/* Preview Body Grid */}
              <div className="p-3.5 bg-[#F6EFE6] grid grid-cols-1 sm:grid-cols-12 gap-3">
                {/* Left Column: Visual Substation Feed + 2 Mini Alert Cards */}
                <div className="sm:col-span-7 flex flex-col gap-3">
                  <Link
                    href={controlHref(activePreview.href)}
                    className="group relative rounded-[14px] overflow-hidden border border-[#DED2C3] min-h-[210px] block no-underline transition-colors duration-200 hover:border-[#C5B099]"
                  >
                    <img
                      key={activePreview.id}
                      src={activePreview.image}
                      alt={activePreview.badge}
                      className="gg-preview-img gg-tab-panel w-full h-[215px] object-cover"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-[#241610]/65 via-transparent to-[#241610]/20"
                    />
                    <span className="absolute top-3 left-3 rounded-full bg-[#241610]/75 text-[#FCF9F4] text-[10.5px] font-medium px-2.5 py-1 backdrop-blur-xs">
                      {activePreview.badge}
                    </span>

                    {/* Node status pins */}
                    <span className="absolute top-14 left-12 w-5 h-5 rounded-full bg-[#16A34A] border-2 border-white text-white grid place-items-center shadow">
                      <Check size={10} strokeWidth={3} />
                    </span>
                    <span className="absolute bottom-14 left-20 w-5 h-5 rounded-full bg-[#16A34A] border-2 border-white text-white grid place-items-center shadow">
                      <Check size={10} strokeWidth={3} />
                    </span>
                    <span className="absolute top-16 right-8 w-5 h-5 rounded-full bg-[#16A34A] border-2 border-white text-white grid place-items-center shadow">
                      <Check size={10} strokeWidth={3} />
                    </span>
                    <span className="absolute bottom-11 right-16 w-7 h-7 rounded-full bg-[#F59E0B] border-2 border-white text-[#241610] grid place-items-center shadow-lg">
                      <AlertTriangle size={13} strokeWidth={2.5} />
                    </span>
                  </Link>

                  <div className="grid grid-cols-2 gap-3 min-w-0">
                    {/* Thermal Alert Card */}
                    <div className="rounded-[12px] bg-[#FFFFFF] border border-[#E7DDD0] p-3 min-w-0 overflow-hidden flex flex-col justify-between gap-2 transition-colors duration-200 hover:border-[#D4C3AF]">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5E4738] min-w-0">
                        <Thermometer size={12} className="text-[#DC2626] shrink-0" />
                        <span className="truncate whitespace-nowrap">Thermal Alert</span>
                      </div>
                      <div className="flex items-end justify-between gap-2 min-w-0">
                        <div className="min-w-0 flex-1">
                          <div className="font-[family-name:var(--font-heading)] text-[21px] font-bold leading-none text-[#B91C1C] t-num">
                            {activePreview.thermalTemp}
                          </div>
                          <div className="text-[10px] text-[#867568] truncate mt-1">
                            {activePreview.thermalAsset}
                          </div>
                        </div>
                        <svg viewBox="0 0 60 28" className="w-11 h-6 shrink-0" aria-hidden="true">
                          <path
                            key={activePreview.id}
                            d={activePreview.sparkPath}
                            fill="none"
                            stroke="#DC2626"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            pathLength={100}
                            strokeDasharray={100}
                            strokeDashoffset={previewReady ? 0 : 100}
                            className="gg-spark-path"
                          />
                        </svg>
                      </div>
                    </div>

                    {/* AT&C Intelligence Card */}
                    <div className="rounded-[12px] bg-[#FFFFFF] border border-[#E7DDD0] p-3 min-w-0 overflow-hidden flex flex-col justify-between gap-2 transition-colors duration-200 hover:border-[#D4C3AF]">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5E4738] min-w-0">
                        <Shield size={12} className="text-[#3B2114] shrink-0" />
                        <span className="truncate whitespace-nowrap">AT&amp;C Intelligence</span>
                      </div>
                      <div className="flex items-end justify-between gap-2 min-w-0">
                        <div className="min-w-0 flex-1">
                          <div className="font-[family-name:var(--font-heading)] text-[21px] font-bold leading-none text-[#3B2114] t-num">
                            {activePreview.atcScore}
                          </div>
                          <div className="text-[10px] text-[#867568] truncate mt-1">
                            {activePreview.atcStatus}
                          </div>
                        </div>
                        <div className="flex items-end gap-[3px] h-6 shrink-0" aria-hidden="true">
                          {activePreview.atcBars.map((h, i) => (
                            <span
                              key={i}
                              className="gg-atc-bar w-[4px] rounded-t bg-[#7B4B2A]/85"
                              style={{ height: previewReady ? `${h}%` : '8%' }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Health Arc + R/Y/B Phase Bars + Recent Activity */}
                <div className="sm:col-span-5 flex flex-col gap-3">
                  {/* Grid Health Overview */}
                  <div className="rounded-[12px] bg-[#FFFFFF] border border-[#E7DDD0] p-3 transition-colors duration-200 hover:border-[#D4C3AF]">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-semibold text-[#3B2114]">Grid Health Overview</span>
                      <span className="text-[10px] text-[#867568]">Last 24h</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="relative w-24 h-14 flex items-end justify-center">
                        <svg viewBox="0 0 100 56" className="w-full h-full">
                          <path
                            d="M 12 48 A 38 38 0 0 1 88 48"
                            fill="none"
                            stroke="#EFE7DC"
                            strokeWidth="8"
                            strokeLinecap="round"
                          />
                          <path
                            d="M 12 48 A 38 38 0 0 1 88 48"
                            fill="none"
                            stroke="#16A34A"
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={halfCircumference}
                            strokeDashoffset={dashOffset}
                            className="gg-arc-path"
                          />
                        </svg>
                        <div className="absolute bottom-0 text-center">
                          <div className="text-[17px] font-bold leading-none text-[#1E1916] t-num">
                            {activePreview.healthPct}%
                          </div>
                          <div className="text-[9.5px] font-medium text-[#15803D]">{activePreview.healthLabel}</div>
                        </div>
                      </div>
                      <svg viewBox="0 0 72 34" className="w-20 h-9" aria-hidden="true">
                        <path
                          d="M2 28 L16 20 L30 23 L44 12 L58 15 L70 5"
                          fill="none"
                          stroke="#16A34A"
                          strokeWidth="2"
                          strokeLinecap="round"
                          pathLength={100}
                          strokeDasharray={100}
                          strokeDashoffset={previewReady ? 0 : 100}
                          className="gg-spark-path"
                        />
                      </svg>
                    </div>
                  </div>

                  {/* Phase Load (R/Y/B) */}
                  <div className="rounded-[12px] bg-[#FFFFFF] border border-[#E7DDD0] p-3 space-y-2 transition-colors duration-200 hover:border-[#D4C3AF]">
                    <div className="text-[11px] font-semibold text-[#3B2114]">Phase Load (R/Y/B)</div>
                    {(
                      [
                        ['R', activePreview.phases.r, 'var(--phase-r)'],
                        ['Y', activePreview.phases.y, 'var(--phase-y)'],
                        ['B', activePreview.phases.b, 'var(--phase-b)'],
                      ] as const
                    ).map(([label, val, color]) => (
                      <div key={label} className="flex items-center gap-2 text-[10.5px]">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        <span className="w-3 font-semibold text-[#5E4738]">{label}</span>
                        <div className="flex-1 h-1.5 rounded-full bg-[#EFE7DC] overflow-hidden">
                          <div
                            className="gg-phase-fill h-full rounded-full"
                            style={{
                              width: previewReady ? `${val}%` : '0%',
                              backgroundColor: color,
                            }}
                          />
                        </div>
                        <span className="w-7 text-right font-mono text-[#3B2114]">{val}%</span>
                      </div>
                    ))}
                  </div>

                  {/* Recent Activity */}
                  <div className="rounded-[12px] bg-[#FFFFFF] border border-[#E7DDD0] p-3 space-y-1.5 transition-colors duration-200 hover:border-[#D4C3AF]">
                    <div className="text-[11px] font-semibold text-[#3B2114]">Recent Activity</div>
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="flex items-center gap-1.5 text-[#3B2114]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                        Work Order Assigned
                      </span>
                      <span className="text-[#867568]">2 min ago</span>
                    </div>
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="flex items-center gap-1.5 text-[#3B2114]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]" />
                        Alert Acknowledged
                      </span>
                      <span className="text-[#867568]">5 min ago</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4-Column Metric Summary Bar */}
          <div className="rounded-[16px] bg-[#FCF9F4] border border-[#DFD2C3] shadow-[0_10px_30px_rgba(59,33,20,0.06)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#EAE0D3]">
            {summaryMetrics.map((m, idx) => (
              <Reveal key={m.value} delay={idx * 70} className="px-6 py-5 flex items-center gap-4">
                <div className="gg-metric-icon w-10 h-10 rounded-full bg-[#F3EAE0] border border-[#E5D7C6] text-[#7B4B2A] grid place-items-center shrink-0">
                  <m.Icon size={18} />
                </div>
                <div>
                  <div className="font-[family-name:var(--font-body)] text-[20px] font-bold leading-tight text-[#3B2114] t-num">
                    {m.value}
                  </div>
                  <div className="text-[13px] text-[#6D5748] mt-0.5">{m.label}</div>
                </div>
              </Reveal>
            ))}
          </div>

          {/* OUR APPROACH — 3 Cards with Arrow Connectors */}
          <div id="approach" className="py-16 space-y-8">
            <Reveal className="text-center space-y-2.5">
              <div className="inline-flex items-center gap-4 text-[11.5px] font-semibold tracking-[0.18em] uppercase text-[#7B4B2A]">
                <span className="w-12 h-px bg-[#D7C6B3]" />
                OUR APPROACH
                <span className="w-12 h-px bg-[#D7C6B3]" />
              </div>
              <h2 className="font-[family-name:var(--font-heading)] text-[28px] sm:text-[34px] font-semibold text-[#3B2114]">
                From reactive maintenance to predictive grid intelligence
              </h2>
            </Reveal>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
              {approachSteps.map((item, idx) => (
                <div key={item.step} className="relative flex items-stretch">
                  <Reveal
                    delay={idx * 100}
                    className="flex-1 rounded-[16px] bg-[#FCF9F4]/95 border border-[#DFD2C3] px-6 py-5 flex items-center gap-4 shadow-[0_6px_22px_rgba(59,33,20,0.05)]"
                  >
                    <div className="gg-metric-icon w-12 h-12 rounded-full bg-[#EFE3D4] border border-[#DECBB5] text-[#6E4427] grid place-items-center shrink-0">
                      <item.Icon size={20} />
                    </div>
                    <div>
                      <div className="text-[14px] font-bold tracking-[0.04em] text-[#3B2114]">
                        {item.step}
                      </div>
                      <p className="text-[13.5px] text-[#6D5748] mt-0.5 leading-snug">
                        {item.description}
                      </p>
                    </div>
                  </Reveal>
                  {idx < approachSteps.length - 1 && (
                    <Reveal
                      delay={idx * 100 + 60}
                      direction="left"
                      className="hidden md:grid place-items-center w-6 -mr-3 z-10 text-[#896B53]"
                    >
                      <ArrowRight size={16} aria-hidden="true" />
                    </Reveal>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Capabilities Index Section */}
      <section id="capabilities" className="gg-wrap gg-section">
        <Reveal className="grid grid-cols-1 md:grid-cols-12 gap-8 items-end mb-10">
          <div className="md:col-span-5">
            <p className="t-label mb-2">Core Platform</p>
            <h2 className="t-h2 text-[#3B2114]">Tailored grid intelligence</h2>
          </div>
          <div className="md:col-span-7">
            <p className="t-body text-[#6D5748] max-w-xl">
              Purpose-built for Indian DISCOM economics—uniting transformer health, AT&amp;C loss triangulation, and surgical load control in one system.
            </p>
          </div>
        </Reveal>

        <div className="gg-index">
          {capabilityRows.map((row, idx) => (
            <Reveal key={row.num} delay={idx * 50} hairline>
              <Link href={controlHref(row.href)} className="gg-row gg-row-link no-underline">
                <span className="n t-num text-[#C2501B]">{row.num}</span>
                <span className="t-h4 text-[#3B2114]">{row.title}</span>
                <span className="t-small text-[#6D5748]">{row.description}</span>
                <span className="more t-small text-[#4B2818] text-right font-semibold inline-flex items-center justify-end gap-1.5">
                  {row.tag} <ArrowRight size={13} className="gg-arrow" />
                </span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Interactive ₹ ROI Calculator */}
      <div className="bg-[#EFE7DC] border-y border-[#E4D9C9]">
        <RoiCalculator />
      </div>

      {/* Frequently Asked */}
      <section id="faq" className="gg-wrap gg-section">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <Reveal className="lg:col-span-4 space-y-2">
            <p className="t-label">Technical Clarity</p>
            <h2 className="t-h2 text-[#3B2114]">Frequently asked</h2>
          </Reveal>

          <div className="lg:col-span-8 gg-faq">
            {faqItems.map((item, idx) => {
              const isOpen = openFaq === idx
              const panelId = `faq-panel-${idx}`
              return (
                <Reveal key={item.question} delay={idx * 45} className="gg-faq-item py-5">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full text-left flex items-center justify-between gap-4 cursor-pointer rounded-sm"
                  >
                    <span className="t-h4 text-[#3B2114]">{item.question}</span>
                    <span className={`gg-faq-chevron text-[#C2501B] shrink-0 ${isOpen ? 'is-open' : ''}`}>
                      <ChevronDown size={18} aria-hidden="true" />
                    </span>
                  </button>
                  <div
                    id={panelId}
                    role="region"
                    className={`gg-faq-panel ${isOpen ? 'is-open' : ''}`}
                  >
                    <div className="gg-faq-inner">
                      <p className="t-small text-[#6D5748] pt-3 max-w-2xl">
                        {item.answer}
                      </p>
                    </div>
                  </div>
                </Reveal>
              )
            })}
          </div>
        </div>
      </section>

      {/* 30-Day Substation Pilot Form */}
      <div className="bg-[#EFE7DC] border-t border-[#E4D9C9]">
        <PilotRequestForm />
      </div>

      {/* Footer */}
      <footer className="bg-[#FAF5EE]">
        <Reveal direction="none" className="gg-wrap">
          <div className="gg-foot">
            <span className="gg-logo flex items-center gap-2">
              <Zap size={15} className="text-[#C2501B]" /> GridGuard AI
            </span>
            <span>© 2026 GridGuard AI · Predictive Grid &amp; Transformer Intelligence for India</span>
          </div>
        </Reveal>
      </footer>
    </div>
  )
}
