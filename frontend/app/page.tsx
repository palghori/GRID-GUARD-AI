'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Lock,
  Radar,
  Sliders,
} from 'lucide-react'
import RoiCalculator from './components/RoiCalculator'
import PilotRequestForm from './components/PilotRequestForm'
import { fetchCurrentSession, logoutCurrentSession, subscribeToSessionSync, SessionUser } from '../lib/authClient'

const heroSlides = [
  {
    src: '/images/hero-substation.jpg',
    caption:
      'Prevent 11kV & 33kV distribution transformer burnouts, triangulate AT&C power theft, and automate CERC/SERC compliance across India.',
    label: '11kV / 33kV Distribution Substations',
  },
  {
    src: '/images/hero-transformer.jpg',
    caption:
      'Detect winding hotspots, DGA insulation breakdown, and 3-phase unbalance 48–72 hours before a catastrophic summer failure.',
    label: 'Predictive Thermal & DGA Engine',
  },
  {
    src: '/images/hero-solar.jpg',
    caption:
      'Protect solar-BESS microgrids, industrial parks, and high-load EV hubs with surgical phase balancing instead of blind blackouts.',
    label: 'Solar, BESS & Industrial Microgrids',
  },
  {
    src: '/images/hero-substation.jpg',
    caption:
      'Stream live telemetry over Modbus-TCP, MQTT, or SCADA CSV exports—and dispatch bilingual Hindi & Gujarati checklists to field linemen.',
    label: 'Hardware Stream & Field Copilot',
  },
]

const capabilityCards = [
  {
    title: 'AT&C Theft Triangulation',
    description:
      'Separate genuine thermal overloads from unexplained nighttime feeder spikes caused by hooking or meter bypass.',
    image: '/images/hero-substation.jpg',
    tag: 'Commercial Loss',
  },
  {
    title: 'Surgical Phase Advisor',
    description:
      'Combine 45°C+ heatwave forecasts with R/Y/B phase unbalance to shift single-phase taps instead of cutting whole feeders.',
    image: '/images/hero-transformer.jpg',
    tag: 'Load Control',
  },
  {
    title: '48–72h Thermal & DGA AI',
    description:
      'Isolation Forest & failure probability models catch oil moisture, dissolved gases, and winding hotspots days early.',
    image: '/images/hero-solar.jpg',
    tag: 'Predictive ML',
  },
  {
    title: 'Automated SERC / CERC RCA',
    description:
      'Compile pre-fault telemetry, weather, and crew dispatch timelines into downloadable PDF compliance reports.',
    image: '/images/hero-transformer.jpg',
    tag: 'Regulatory Audit',
  },
]

const workflowSteps = [
  {
    num: '01',
    title: 'Ingest',
    subtitle: 'Modbus-TCP (:5502), MQTT (:5883), or SCADA CSV',
    description:
      'Stream live readings from DTUs and smart meters or upload batch SCADA logs. Start a feeder pilot in days without replacing legacy RTUs.',
    image: '/images/hero-substation.jpg',
  },
  {
    num: '02',
    title: 'Triangulate',
    subtitle: 'Thermal stress vs. commercial leakage',
    description:
      'Evaluate winding hotspot temperature, power factor, nighttime load ratios, and regional heatwave forecasts to pinpoint root causes and ₹ leakage.',
    image: '/images/hero-transformer.jpg',
  },
  {
    num: '03',
    title: 'Dispatch',
    subtitle: 'Surgical balancing & vernacular checklists',
    description:
      'Approve targeted phase-rebalancing actions and copy pole-ready Hindi, Gujarati, or English checklists directly to field crews.',
    image: '/images/hero-solar.jpg',
  },
]

const deploymentSegments = [
  {
    tag: '11kV / 33kV',
    title: 'State DISCOM Circles',
    description:
      'Cut rural & semi-urban DT burnout rates and flag high-loss feeders with suspected hooking or meter bypass.',
    href: '/india-intelligence',
  },
  {
    tag: 'SEZ & Manufacturing',
    title: 'Industrial Parks',
    description:
      'Protect high-value plant transformers from harmonic distortion, phase unbalance, and unplanned production downtime.',
    href: '/dashboard',
  },
  {
    tag: 'Renewables',
    title: 'Solar & BESS Microgrids',
    description:
      'Monitor inverter step-up transformers and thermal envelopes across high-ambient desert and coastal plants.',
    href: '/weather',
  },
  {
    tag: 'E-Mobility',
    title: 'EV Charging Hubs',
    description:
      'Prevent evening fast-charger surges from overloading single phases on shared urban distribution transformers.',
    href: '/india-intelligence',
  },
  {
    tag: 'Cyclone Zones',
    title: 'Coastal Substations',
    description:
      'Run storm and heatwave stress simulations to pre-position field crews across vulnerable coastal feeders.',
    href: '/grid',
  },
  {
    tag: 'Compliance',
    title: 'SAIDI / SAIFI Audit Teams',
    description:
      'Generate instant PDF Root Cause Analysis reports with full sensor timelines and work-order audit trails.',
    href: '/reports',
  },
]

const utilityQuotes = [
  {
    tag: 'Distribution Circle',
    title: 'Separates feeder theft from genuine transformer stress',
    quote:
      'For the first time, our sub-division engineers can see whether a midnight load surge is a transformer heading toward thermal failure or unexplained commercial leakage on a specific feeder.',
    name: 'Chief Engineer · Operations Architecture',
    meta: '11kV / 33kV DISCOM Blueprint',
    image: '/images/hero-substation.jpg',
  },
  {
    tag: 'Summer Peak Management',
    title: 'Replaces blunt feeder blackouts with surgical phase shifts',
    quote:
      'During 45°C summer evenings, shifting single-phase AC and EV taps off an overloaded R-phase saves the transformer without plunging thousands of compliant households into darkness.',
    name: 'Substation Lead · Load Control',
    meta: 'Heatwave Surgical Advisor',
    image: '/images/hero-transformer.jpg',
  },
  {
    tag: 'Field Execution',
    title: 'Linemen get clear Hindi & Gujarati checklists on site',
    quote:
      'Instead of forwarding dense SCADA screenshots, control-room operators generate structured bilingual checklists ready for field crews in seconds.',
    name: 'Field Maintenance · Crew Dispatch',
    meta: 'Vernacular Work-Order Sync',
    image: '/images/hero-solar.jpg',
  },
]

export default function LandingPage() {
  const [slideIdx, setSlideIdx] = useState(0)
  const [stepIdx, setStepIdx] = useState(0)
  const [quoteIdx, setQuoteIdx] = useState(0)
  const [authUser, setAuthUser] = useState<SessionUser | null>(null)

  useEffect(() => {
    fetchCurrentSession().then((res) => setAuthUser(res?.user || null))
    return subscribeToSessionSync((ev) => setAuthUser(ev.type === 'SIGNED_IN' ? ev.user : null))
  }, [])

  const controlHref = (target: string) =>
    authUser ? target : `/login?next=${encodeURIComponent(target)}`

  useEffect(() => {
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % heroSlides.length)
    }, 5200)
    return () => clearInterval(timer)
  }, [])

  const activeQuote = utilityQuotes[quoteIdx]

  return (
    <div className="min-h-screen bg-[#F4F5F3] text-[#141816] font-sans overflow-x-hidden selection:bg-[#0F3D33] selection:text-[#F4F5F3]">
      {/* Architectural Sticky Header */}
      <header className="sticky top-0 z-50 border-b border-[#D5D9D2] bg-[#F4F5F3]/95 backdrop-blur-sm">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-10 h-16 flex items-center justify-between gap-6">
          <Link href="/" className="flex items-center gap-2.5 text-[#141816] no-underline">
            <span className="w-6 h-6 rounded-sm bg-[#0F3D33] text-[#F4F5F3] text-xs font-bold grid place-items-center tracking-tight">
              G
            </span>
            <span className="text-sm font-semibold tracking-[0.06em] uppercase">
              GridGuard AI
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8 text-[13px] text-[#5A635E]">
            <a href="#capabilities" className="hover:text-[#141816] transition-colors">
              Capabilities
            </a>
            <a href="#how-it-works" className="hover:text-[#141816] transition-colors">
              Architecture
            </a>
            <a href="#deployments" className="hover:text-[#141816] transition-colors">
              Deployments
            </a>
            <a href="#roi-calculator" className="hover:text-[#141816] transition-colors">
              ROI Model
            </a>
            <a href="#pilot" className="hover:text-[#141816] transition-colors">
              Pilot
            </a>
          </nav>

          <div className="flex items-center gap-4">
            {authUser ? (
              <button
                type="button"
                onClick={() => logoutCurrentSession()}
                className="hidden sm:inline-flex text-xs text-[#5A635E] hover:text-[#141816] underline underline-offset-4 decoration-[#D5D9D2]"
              >
                Sign Out ({authUser.role})
              </button>
            ) : (
              <Link
                href="/login"
                className="hidden sm:inline-flex text-xs text-[#5A635E] hover:text-[#141816] underline underline-offset-4 decoration-[#D5D9D2]"
              >
                Sign In
              </Link>
            )}
            <Link
              href={controlHref('/dashboard')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold tracking-[0.04em] rounded-sm bg-[#0F3D33] hover:bg-[#0A2E26] text-[#F4F5F3] transition-colors"
            >
              {!authUser && <Lock size={12} />}
              {authUser ? 'Open Console' : 'Operations Console'}
            </Link>
          </div>
        </div>
      </header>

      {/* 1. Asymmetric Editorial Hero */}
      <section id="hero" aria-label="Hero showcase" className="border-b border-[#D5D9D2]">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-10 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-end">
          {/* Left Copy (7 cols) */}
          <div className="lg:col-span-7 space-y-6">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#0F3D33] font-semibold">
              11kV / 33kV Distribution Grid Intelligence · India
            </p>

            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-semibold leading-[1.06] tracking-[-0.03em] text-[#141816]">
              Prevent transformer burnouts before heatwaves or theft trigger an outage.
            </h1>

            <p className="text-base sm:text-[17px] text-[#5A635E] max-w-xl leading-[1.65]">
              {heroSlides[slideIdx].caption}
            </p>

            <div className="flex flex-wrap items-center gap-6 pt-2">
              <Link
                href={controlHref('/dashboard')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-sm bg-[#0F3D33] hover:bg-[#0A2E26] text-[#F4F5F3] text-xs uppercase tracking-[0.1em] font-semibold transition-colors"
              >
                {!authUser && <Lock size={13} />}
                {authUser ? 'Launch Command Center' : 'Sign In to Console'}
              </Link>
              <a
                href="#deployments"
                className="text-xs uppercase tracking-[0.1em] font-semibold text-[#141816] underline underline-offset-8 decoration-[#D5D9D2] hover:decoration-[#141816] transition-colors"
              >
                Explore Grid Segments →
              </a>
            </div>

            {/* Quiet Hairline-Divided Telemetry Strip */}
            <div className="pt-8 border-t border-[#D5D9D2] grid grid-cols-3 gap-6 max-w-xl">
              <div>
                <div className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums">48–72h</div>
                <div className="text-xs text-[#5A635E] mt-0.5">Early thermal warning</div>
              </div>
              <div>
                <div className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums">AT&amp;C</div>
                <div className="text-xs text-[#5A635E] mt-0.5">Theft vs. overload split</div>
              </div>
              <div>
                <div className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums">SERC</div>
                <div className="text-xs text-[#5A635E] mt-0.5">Automated PDF RCA</div>
              </div>
            </div>
          </div>

          {/* Right Framed Visual Plinth (5 cols) */}
          <div className="lg:col-span-5">
            <div className="bg-[#EAECE8] border border-[#D5D9D2] p-4 rounded-sm space-y-4">
              <div className="relative aspect-[4/3] overflow-hidden rounded-sm bg-[#141816]">
                {heroSlides.map((slide, i) => (
                  <img
                    key={`${slide.label}-${i}`}
                    src={slide.src}
                    alt={slide.label}
                    className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
                      slideIdx === i ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between gap-4 pt-1">
                <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#141816] truncate">
                  {heroSlides[slideIdx].label}
                </span>
                <span className="font-mono text-[11px] text-[#5A635E] tabular-nums shrink-0">
                  0{slideIdx + 1} / 0{heroSlides.length}
                </span>
              </div>

              <div className="flex gap-2">
                {heroSlides.map((slide, i) => (
                  <button
                    key={slide.label}
                    type="button"
                    aria-label={`View slide ${i + 1}: ${slide.label}`}
                    onClick={() => setSlideIdx(i)}
                    className={`h-1 flex-1 rounded-none transition-colors cursor-pointer ${
                      slideIdx === i ? 'bg-[#0F3D33]' : 'bg-[#D5D9D2] hover:bg-[#B8BEB4]'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Core Capabilities — Unboxed Editorial Grid */}
      <section id="capabilities" className="max-w-[1320px] mx-auto px-5 sm:px-10 py-16 lg:py-24 space-y-12">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-[#D5D9D2]">
          <div className="space-y-2 max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#0F3D33] font-semibold">
              Core Capabilities
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
              Tailored Grid Intelligence
            </h2>
          </div>
          <p className="text-sm text-[#5A635E] max-w-md leading-relaxed">
            Purpose-built for Indian DISCOM economics—uniting transformer health, AT&amp;C loss triangulation, and surgical load control.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-7 gap-y-10">
          {capabilityCards.map((card) => (
            <article key={card.title} className="group flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="aspect-[4/3] overflow-hidden rounded-sm bg-[#EAECE8] border border-[#D5D9D2]">
                  <img
                    src={card.image}
                    alt={card.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                  />
                </div>
                <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#0F3D33]">
                  {card.tag}
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-[#141816]">{card.title}</h3>
                <p className="text-sm text-[#5A635E] leading-relaxed">{card.description}</p>
              </div>
              <div className="h-px bg-[#D5D9D2]" />
            </article>
          ))}
        </div>
      </section>

      {/* 3. How It Works — Asymmetric Hairline Ledger */}
      <section id="how-it-works" className="border-t border-b border-[#D5D9D2] bg-[#EAECE8]/55">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-10 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#0F3D33] font-semibold">
                Operational Workflow
              </p>
              <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] leading-[1.12]">
                From substation edge to field crew in three auditable stages.
              </h2>
            </div>

            <div className="aspect-[4/3] overflow-hidden rounded-sm border border-[#D5D9D2] bg-[#141816]">
              <img
                src={workflowSteps[stepIdx].image}
                alt={workflowSteps[stepIdx].title}
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="lg:col-span-7 divide-y divide-[#D5D9D2] border-t border-b border-[#D5D9D2]">
            {workflowSteps.map((step, i) => {
              const active = stepIdx === i
              return (
                <button
                  key={step.num}
                  type="button"
                  onClick={() => setStepIdx(i)}
                  className={`w-full text-left py-7 px-4 grid grid-cols-12 gap-4 items-baseline transition-colors cursor-pointer ${
                    active ? 'bg-[#FFFFFF]' : 'hover:bg-[#FFFFFF]/50'
                  }`}
                >
                  <span className={`col-span-2 font-mono text-sm font-semibold ${active ? 'text-[#0F3D33]' : 'text-[#5A635E]'}`}>
                    {step.num}
                  </span>
                  <div className="col-span-10 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-xl font-semibold tracking-tight text-[#141816]">{step.title}</h3>
                      <span className="font-mono text-[11px] text-[#5A635E]">{step.subtitle}</span>
                    </div>
                    <p className="text-sm text-[#5A635E] leading-relaxed">{step.description}</p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      {/* 4. Deployments — Architectural Grid */}
      <section id="deployments" className="max-w-[1320px] mx-auto px-5 sm:px-10 py-16 lg:py-24 space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#D5D9D2]">
          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#0F3D33] font-semibold">
              Deployments
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
              Built Across Every Distribution Layer
            </h2>
          </div>
          <p className="text-sm text-[#5A635E] max-w-md">
            Where legacy transmission SCADA is blind, GridGuard AI delivers immediate asset and revenue visibility.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border-t border-l border-[#D5D9D2]">
          {deploymentSegments.map((item) => (
            <div
              key={item.title}
              className="p-7 border-r border-b border-[#D5D9D2] bg-[#FFFFFF] flex flex-col justify-between gap-6 hover:bg-[#FAFBF9] transition-colors"
            >
              <div className="space-y-2.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#0F3D33]">
                  {item.tag}
                </span>
                <h3 className="text-xl font-semibold tracking-tight text-[#141816]">{item.title}</h3>
                <p className="text-sm text-[#5A635E] leading-relaxed">{item.description}</p>
              </div>

              <Link
                href={controlHref(item.href)}
                className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.08em] font-semibold text-[#141816] hover:text-[#0F3D33] transition-colors"
              >
                {!authUser && <Lock size={12} />}
                {authUser ? 'Explore Module' : 'Sign In to Explore'} <ArrowRight size={13} />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Interactive ₹ ROI Calculator */}
      <div className="border-t border-[#D5D9D2]">
        <RoiCalculator />
      </div>

      {/* 6. Field & Utility Perspectives */}
      <section id="impact" className="border-t border-[#D5D9D2] bg-[#EAECE8]/55">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-10 py-16 lg:py-24">
          <div className="bg-[#FFFFFF] border border-[#D5D9D2] rounded-sm grid grid-cols-1 md:grid-cols-12 overflow-hidden">
            <div className="md:col-span-7 p-8 sm:p-12 flex flex-col justify-between gap-8">
              <div className="space-y-4">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#0F3D33] font-semibold">
                  {activeQuote.tag}
                </span>
                <h3 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#141816] leading-snug">
                  {activeQuote.title}
                </h3>
                <p className="text-base text-[#5A635E] leading-relaxed">&ldquo;{activeQuote.quote}&rdquo;</p>
              </div>

              <div className="flex items-center justify-between pt-5 border-t border-[#D5D9D2]">
                <div>
                  <div className="text-sm font-semibold text-[#141816]">{activeQuote.name}</div>
                  <div className="font-mono text-xs text-[#5A635E] mt-0.5">{activeQuote.meta}</div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Previous highlight"
                    onClick={() =>
                      setQuoteIdx((prev) => (prev - 1 + utilityQuotes.length) % utilityQuotes.length)
                    }
                    className="w-9 h-9 rounded-sm border border-[#D5D9D2] bg-[#F4F5F3] flex items-center justify-center text-[#141816] hover:bg-[#EAECE8] transition-colors"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label="Next highlight"
                    onClick={() => setQuoteIdx((prev) => (prev + 1) % utilityQuotes.length)}
                    className="w-9 h-9 rounded-sm bg-[#0F3D33] text-[#F4F5F3] flex items-center justify-center hover:bg-[#0A2E26] transition-colors"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>

            <div className="md:col-span-5 relative min-h-[280px] md:min-h-[380px] bg-[#141816]">
              <img
                src={activeQuote.image}
                alt={activeQuote.title}
                className="absolute inset-0 w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 7. 30-Day Pilot Form */}
      <div className="border-t border-[#D5D9D2]">
        <PilotRequestForm />
      </div>

      {/* 8. Architectural Footer */}
      <footer className="border-t border-[#D5D9D2] bg-[#F4F5F3]">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-10 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <div className="text-sm font-semibold tracking-[0.06em] uppercase">GridGuard AI</div>
            <p className="text-xs text-[#5A635E]">
              © 2026 GridGuard AI · Predictive Grid &amp; Transformer Intelligence for India
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#5A635E]">
            <Link href={controlHref('/dashboard')} className="inline-flex items-center gap-1.5 hover:text-[#141816]">
              <Gauge size={14} /> Command Center
            </Link>
            <Link href={controlHref('/india-intelligence')} className="inline-flex items-center gap-1.5 hover:text-[#141816]">
              <Radar size={14} /> India Grid AI
            </Link>
            <Link href={controlHref('/work-orders')} className="inline-flex items-center gap-1.5 hover:text-[#141816]">
              <Sliders size={14} /> Field Dispatch
            </Link>
            <Link href="/login" className="inline-flex items-center gap-1.5 hover:text-[#141816]">
              <Lock size={14} /> Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
