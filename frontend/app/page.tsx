'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gauge,
  Lock,
  Radar,
  ShieldCheck,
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
    tag: 'India-First USP',
  },
  {
    title: 'Surgical Phase Advisor',
    description:
      'Combine 45°C+ heatwave forecasts with R/Y/B phase unbalance to shift single-phase taps instead of cutting whole feeders.',
    image: '/images/hero-transformer.jpg',
    tag: 'Zero Blind Blackouts',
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
    tag: 'Regulatory Ready',
  },
]

const workflowSteps = [
  {
    num: '01',
    tag: 'Step 01',
    title: 'Ingest',
    subtitle: 'Connect DTUs, smart meters, or SCADA CSVs',
    description:
      'Stream live readings via native Modbus-TCP (:5502), MQTT/JSON (:5883), or REST batch CSV upload. Start a feeder pilot in days without replacing legacy RTUs.',
    image: '/images/hero-substation.jpg',
  },
  {
    num: '02',
    tag: 'Step 02',
    title: 'Triangulate',
    subtitle: 'Diagnose thermal stress vs. commercial leakage',
    description:
      'Our ML risk engine evaluates winding hotspot temperature, power factor, nighttime load ratios, and regional heatwave forecasts to pinpoint root causes and ₹ leakage.',
    image: '/images/hero-transformer.jpg',
  },
  {
    num: '03',
    tag: 'Step 03',
    title: 'Dispatch',
    subtitle: 'Execute surgical balancing & vernacular checklists',
    description:
      'Operators approve targeted phase-rebalancing actions and copy pole-ready Hindi, Gujarati, or English checklists directly to field crews for WhatsApp verification.',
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
    }, 4800)
    return () => clearInterval(timer)
  }, [])

  const activeQuote = utilityQuotes[quoteIdx]

  return (
    <div className="min-h-screen bg-[#f4efe9] text-[#1c1215] font-sans overflow-x-hidden selection:bg-[#3b1922] selection:text-[#f4efe9]">
      {/* Floating Capsule Navbar — Webild Luxuria Style */}
      <nav
        aria-label="Primary navigation"
        className="fixed z-50 top-5 left-1/2 -translate-x-1/2 w-full max-w-6xl px-4 md:px-6"
      >
        <div className="flex items-center justify-between px-4 md:px-6 py-2.5 rounded-full backdrop-blur-md bg-[#f4efe9]/95 text-[#1c1215] border border-[#dfd5ca] shadow-[0_12px_36px_rgba(28,18,21,0.14)]">
          <Link href="/" className="text-base md:text-lg font-semibold tracking-tight text-[#1c1215] no-underline">
            GridGuard
          </Link>

          <div className="hidden md:flex items-center gap-7 text-sm font-medium text-[#3b2d31]">
            <a href="#about" className="hover:text-[#3b1922] transition-colors">
              About
            </a>
            <a href="#capabilities" className="hover:text-[#3b1922] transition-colors">
              Services
            </a>
            <a href="#deployments" className="hover:text-[#3b1922] transition-colors">
              Segments
            </a>
            <a href="#roi-calculator" className="hover:text-[#3b1922] transition-colors">
              ROI
            </a>
            <a href="#pilot" className="hover:text-[#3b1922] transition-colors">
              Contact
            </a>
          </div>

          <div className="flex items-center gap-2">
            {authUser ? (
              <button
                type="button"
                onClick={() => logoutCurrentSession()}
                className="hidden sm:inline-flex items-center justify-center h-9 px-4 text-xs font-medium rounded-full text-[#1c1215] hover:bg-[#ebe3da] transition-colors"
              >
                Sign Out ({authUser.role})
              </button>
            ) : (
              <Link
                href="/login"
                className="hidden sm:inline-flex items-center justify-center h-9 px-4 text-xs font-medium rounded-full text-[#1c1215] hover:bg-[#ebe3da] transition-colors"
              >
                Sign In
              </Link>
            )}
            <Link
              href={controlHref('/dashboard')}
              className="inline-flex items-center justify-center gap-1.5 h-9 md:h-10 px-5 text-xs md:text-sm font-medium rounded-full bg-[#3b1922] hover:bg-[#281016] text-[#f4efe9] transition-colors"
            >
              {!authUser && <Lock size={13} />}
              {authUser ? 'Launch Console' : 'Sign In · Console'}
            </Link>
          </div>
        </div>
      </nav>

      {/* 1. Full-Bleed Hero Brand Carousel — Webild Luxuria Style */}
      <section
        id="hero"
        aria-label="Hero showcase"
        className="relative w-full h-svh min-h-[640px] overflow-hidden flex flex-col justify-end bg-[#120d0f]"
      >
        {heroSlides.map((slide, i) => (
          <div
            key={slide.label}
            className={`absolute inset-0 transition-opacity duration-700 ${
              slideIdx === i ? 'opacity-100 z-0' : 'opacity-0 pointer-events-none'
            }`}
            aria-hidden={slideIdx !== i}
          >
            <img
              src={slide.src}
              alt={slide.label}
              className="w-full h-full object-cover scale-[1.02]"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/20 to-[#0e0a0b]/90" />
          </div>
        ))}

        {/* Bottom progressive blur & gradient veil */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[55svh] z-10 backdrop-blur-[6px] [mask-image:linear-gradient(to_bottom,transparent,black_70%)] pointer-events-none"
        />

        <div className="relative z-20 w-full max-w-6xl px-6 mx-auto pb-6 md:pb-8 flex flex-col gap-5">
          {/* Top split row: Description left, Dual Pill CTAs right */}
          <div className="w-full flex flex-col md:flex-row md:justify-between items-start md:items-end gap-4">
            <div className="w-full md:w-1/2 space-y-2">
              <span className="inline-block text-[11px] font-mono uppercase tracking-widest text-[#ffaa70]">
                {heroSlides[slideIdx].label}
              </span>
              <p className="text-base md:text-lg text-[#f4efe9] leading-snug font-normal max-w-xl">
                {heroSlides[slideIdx].caption}
              </p>
            </div>

            <div className="w-full md:w-1/2 flex justify-start md:justify-end">
              <div className="flex flex-wrap gap-3">
                <Link
                  href={controlHref('/dashboard')}
                  className="inline-flex items-center justify-center gap-2 h-11 px-7 text-sm font-medium rounded-full bg-[#3b1922] hover:bg-[#2a1118] text-[#f4efe9] transition-all shadow-lg"
                >
                  {!authUser && <Lock size={14} />}
                  {authUser ? 'Open Console' : 'Sign In to Open Console'}
                </Link>
                <a
                  href="#deployments"
                  className="inline-flex items-center justify-center h-11 px-7 text-sm font-medium rounded-full bg-[#f4efe9] hover:bg-white text-[#1c1215] transition-all shadow-lg"
                >
                  Explore
                </a>
              </div>
            </div>
          </div>

          {/* Oversized Edge-to-Edge Brand Wordmark */}
          <h1 className="font-sans font-semibold text-white tracking-[-0.04em] leading-[0.88] text-[17vw] sm:text-[15vw] md:text-[138px] lg:text-[168px] select-none">
            GridGuard
          </h1>

          {/* Segmented Slide Progress Bar */}
          <div className="flex gap-3 pt-1">
            {heroSlides.map((slide, i) => (
              <button
                key={slide.label}
                type="button"
                aria-label={`View slide ${i + 1}: ${slide.label}`}
                aria-current={slideIdx === i}
                onClick={() => setSlideIdx(i)}
                className="relative h-1 w-full rounded-full overflow-hidden bg-white/25 cursor-pointer"
              >
                <span
                  className={`block h-full rounded-full transition-all duration-500 ${
                    slideIdx === i ? 'w-full bg-white' : 'w-0 bg-white/60'
                  }`}
                />
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 2. AboutText — Centered Editorial Statement */}
      <section id="about" className="py-24 px-6 max-w-5xl mx-auto text-center flex flex-col items-center gap-6">
        <h2 className="font-sans text-3xl sm:text-4xl md:text-5xl leading-[1.14] font-semibold tracking-tight text-[#1c1215]">
          We protect India&apos;s 11kV and 33kV distribution grids before thermal runaway, phase unbalance, or power theft turns into an outage.
        </h2>
        <div className="flex flex-wrap justify-center gap-3 mt-1">
          <Link
            href={controlHref('/india-intelligence')}
            className="inline-flex items-center justify-center gap-2 h-11 px-7 text-sm font-medium rounded-full bg-[#3b1922] hover:bg-[#281016] text-[#f4efe9] transition-colors"
          >
            {!authUser && <Lock size={14} />}
            {authUser ? 'India Grid AI' : 'Sign In · India Grid AI'}
          </Link>
          <a
            href="#roi-calculator"
            className="inline-flex items-center justify-center h-11 px-7 text-sm font-medium rounded-full bg-[#ebe3da] hover:bg-[#e1d6ca] text-[#1c1215] border border-[#d8cec3] transition-colors"
          >
            Calculate ₹ Savings
          </a>
        </div>
      </section>

      {/* 3. FeaturesMediaCards — Core Capabilities */}
      <section id="capabilities" className="py-20 px-6 max-w-6xl mx-auto border-t border-[#e0d6cb]">
        <div className="flex flex-col items-center text-center gap-3 mb-12">
          <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-[#ebe3da] text-[#3b1922] border border-[#d8cec3]">
            Capabilities
          </span>
          <h2 className="font-sans text-3xl md:text-5xl font-semibold tracking-tight text-[#1c1215]">
            Tailored Grid Intelligence
          </h2>
          <p className="text-base md:text-lg text-[#5e4f53] max-w-2xl">
            Purpose-built for Indian DISCOM economics—combining transformer health, AT&amp;C loss triangulation, and surgical load control.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {capabilityCards.map((card) => (
            <div
              key={card.title}
              className="bg-[#ebe3da]/75 border border-[#ddd2c6] rounded-2xl p-3.5 flex flex-col gap-4 hover:shadow-lg transition-shadow"
            >
              <div className="relative aspect-square rounded-xl overflow-hidden bg-[#1c1215]">
                <img src={card.image} alt={card.title} className="w-full h-full object-cover" />
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#f4efe9]/95 text-[#1c1215]">
                  {card.tag}
                </span>
              </div>
              <div className="px-1.5 pb-2 space-y-1.5">
                <h3 className="font-sans text-lg font-semibold text-[#1c1215]">{card.title}</h3>
                <p className="text-sm text-[#5e4f53] leading-relaxed">{card.description}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. FeaturesDetailedSteps — How It Works */}
      <section id="how-it-works" className="py-20 px-6 max-w-6xl mx-auto border-t border-[#e0d6cb]">
        <div className="flex flex-col items-center text-center gap-3 mb-12">
          <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-[#ebe3da] text-[#3b1922] border border-[#d8cec3]">
            How It Works
          </span>
          <h2 className="font-sans text-3xl md:text-5xl font-semibold tracking-tight text-[#1c1215]">
            From Substation Edge to Field Crew
          </h2>
          <p className="text-base md:text-lg text-[#5e4f53] max-w-2xl">
            Three auditable stages uniting hardware ingestion, ML risk triangulation, and rapid crew execution.
          </p>
        </div>

        <div className="flex flex-col gap-6">
          {workflowSteps.map((step) => (
            <div
              key={step.num}
              className="bg-[#ebe3da]/75 border border-[#ddd2c6] rounded-3xl p-6 md:p-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-center"
            >
              <div className="md:col-span-7 flex flex-col justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="px-3 py-1 rounded-full text-xs font-mono bg-[#3b1922] text-[#f4efe9]">
                    {step.tag}
                  </span>
                  <span className="text-xs font-mono text-[#6e5d61]">{step.subtitle}</span>
                </div>
                <div className="flex items-baseline gap-4">
                  <span className="font-sans text-4xl md:text-6xl font-bold text-[#c9bbb0] select-none">
                    {step.num}
                  </span>
                  <h3 className="font-sans text-2xl md:text-4xl font-semibold text-[#1c1215]">{step.title}</h3>
                </div>
                <p className="text-sm md:text-base text-[#5e4f53] leading-relaxed max-w-xl">
                  {step.description}
                </p>
              </div>

              <div className="md:col-span-5">
                <div className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-[#d8cec3]">
                  <img src={step.image} alt={step.title} className="w-full h-full object-cover" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. FeaturesTaggedCards — Grid Segments */}
      <section id="deployments" className="py-20 px-6 max-w-6xl mx-auto border-t border-[#e0d6cb]">
        <div className="flex flex-col items-center text-center gap-3 mb-12">
          <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-[#ebe3da] text-[#3b1922] border border-[#d8cec3]">
            Deployments
          </span>
          <h2 className="font-sans text-3xl md:text-5xl font-semibold tracking-tight text-[#1c1215]">
            Built Across Every Distribution Layer
          </h2>
          <p className="text-base md:text-lg text-[#5e4f53] max-w-2xl">
            Where legacy transmission SCADA is too expensive or blind, GridGuard AI delivers immediate asset and revenue visibility.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {deploymentSegments.map((item) => (
            <div
              key={item.title}
              className="bg-[#ebe3da]/75 border border-[#ddd2c6] rounded-2xl p-6 flex flex-col justify-between gap-6 hover:border-[#3b1922]/40 transition-colors"
            >
              <div className="space-y-3">
                <span className="inline-block px-3 py-1 rounded-full text-xs font-mono bg-[#f4efe9] text-[#3b1922] border border-[#d8cec3]">
                  {item.tag}
                </span>
                <h3 className="font-sans text-xl font-semibold text-[#1c1215]">{item.title}</h3>
                <p className="text-sm text-[#5e4f53] leading-relaxed">{item.description}</p>
              </div>

              <Link
                href={controlHref(item.href)}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#3b1922] hover:gap-3 transition-all"
              >
                {!authUser && <Lock size={12} />}
                {authUser ? 'Explore Module' : 'Sign In to Explore'} <ArrowRight size={14} />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* 6. Interactive ₹ ROI Calculator */}
      <div className="border-t border-[#e0d6cb]">
        <RoiCalculator />
      </div>

      {/* 7. TestimonialSplitCards — Field & Utility Perspectives */}
      <section id="impact" className="py-20 px-6 max-w-6xl mx-auto border-t border-[#e0d6cb]">
        <div className="flex flex-col items-center text-center gap-3 mb-12">
          <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-[#ebe3da] text-[#3b1922] border border-[#d8cec3]">
            Operational Impact
          </span>
          <h2 className="font-sans text-3xl md:text-5xl font-semibold tracking-tight text-[#1c1215]">
            Engineered for Real Utility Workflows
          </h2>
        </div>

        <div className="bg-[#ebe3da]/80 border border-[#ddd2c6] rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-7 p-8 md:p-12 flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <span className="inline-block px-3 py-1 rounded-full text-xs font-mono bg-[#f4efe9] text-[#3b1922] border border-[#d8cec3]">
                {activeQuote.tag}
              </span>
              <h3 className="font-sans text-2xl md:text-3xl font-semibold text-[#1c1215] leading-snug">
                {activeQuote.title}
              </h3>
              <p className="text-base text-[#493b3f] leading-relaxed">&ldquo;{activeQuote.quote}&rdquo;</p>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-[#d8cec3]">
              <div>
                <div className="text-sm font-semibold text-[#1c1215]">{activeQuote.name}</div>
                <div className="text-xs text-[#6e5d61]">{activeQuote.meta}</div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous highlight"
                  onClick={() =>
                    setQuoteIdx((prev) => (prev - 1 + utilityQuotes.length) % utilityQuotes.length)
                  }
                  className="w-10 h-10 rounded-full bg-[#f4efe9] border border-[#d8cec3] flex items-center justify-center text-[#1c1215] hover:bg-white"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  aria-label="Next highlight"
                  onClick={() => setQuoteIdx((prev) => (prev + 1) % utilityQuotes.length)}
                  className="w-10 h-10 rounded-full bg-[#3b1922] text-[#f4efe9] flex items-center justify-center hover:bg-[#281016]"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 relative min-h-[280px] md:min-h-[400px]">
            <img
              src={activeQuote.image}
              alt={activeQuote.title}
              className="absolute inset-0 w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* 8. ContactSplitForm — 30-Day Pilot */}
      <div className="border-t border-[#e0d6cb]">
        <PilotRequestForm />
      </div>

      {/* 9. FooterMinimal — Oversized Wordmark Card */}
      <footer className="py-16 px-6 max-w-6xl mx-auto">
        <div className="bg-[#ebe3da] border border-[#ddd2c6] rounded-3xl px-8 md:px-12 pb-8 pt-6">
          <div className="font-sans font-semibold text-[#1c1215] tracking-[-0.04em] leading-[0.95] text-[14vw] sm:text-[12vw] md:text-[110px] lg:text-[138px] py-4 select-none">
            GridGuard
          </div>
          <div className="h-px w-full bg-[#1c1215]/20 my-5" />
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <span className="text-sm text-[#5e4f53]">
              © 2026 GridGuard AI | Predictive Grid &amp; Transformer Intelligence for India
            </span>
            <div className="flex items-center gap-3">
              <Link
                href={controlHref('/dashboard')}
                title={authUser ? 'Operations Command Center' : 'Sign In to open Command Center'}
                className="w-10 h-10 rounded-full bg-[#3b1922] text-[#f4efe9] flex items-center justify-center hover:bg-[#281016] transition-colors"
              >
                <Gauge size={16} />
              </Link>
              <Link
                href={controlHref('/india-intelligence')}
                title={authUser ? 'India Grid AI (AT&C & Surgical Advisor)' : 'Sign In to open India Grid AI'}
                className="w-10 h-10 rounded-full bg-[#3b1922] text-[#f4efe9] flex items-center justify-center hover:bg-[#281016] transition-colors"
              >
                <Radar size={16} />
              </Link>
              <Link
                href={controlHref('/work-orders')}
                title={authUser ? 'Vernacular Field Dispatch' : 'Sign In to open Field Dispatch'}
                className="w-10 h-10 rounded-full bg-[#3b1922] text-[#f4efe9] flex items-center justify-center hover:bg-[#281016] transition-colors"
              >
                <Sliders size={16} />
              </Link>
              <Link
                href="/login"
                title="RBAC Sign In"
                className="w-10 h-10 rounded-full bg-[#3b1922] text-[#f4efe9] flex items-center justify-center hover:bg-[#281016] transition-colors"
              >
                <Lock size={16} />
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}
