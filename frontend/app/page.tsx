'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowUpRight,
  ChevronRight,
  Lock,
  Menu,
  Plus,
  X,
} from 'lucide-react'
import RoiCalculator from './components/RoiCalculator'
import PilotRequestForm from './components/PilotRequestForm'
import { fetchCurrentSession, logoutCurrentSession, subscribeToSessionSync, SessionUser } from '../lib/authClient'

const heroSlides = [
  {
    src: '/images/hero-substation.jpg',
    label: '11kV / 33kV Distribution Substations',
    caption: 'Real-time thermal & load triangulation across feeders',
  },
  {
    src: '/images/hero-transformer.jpg',
    label: 'Predictive Thermal & DGA Engine',
    caption: '48–72 hour early warning before winding failure',
  },
  {
    src: '/images/hero-solar.jpg',
    label: 'Solar, BESS & Industrial Microgrids',
    caption: 'Surgical phase balancing without blind blackouts',
  },
  {
    src: '/images/hero-substation.jpg',
    label: 'AT&C Commercial Loss Detection',
    caption: 'Isolate nighttime hooking and meter bypass automatically',
  },
  {
    src: '/images/hero-transformer.jpg',
    label: 'Vernacular Field Copilot',
    caption: 'Pole-ready Hindi & Gujarati crew dispatch checklists',
  },
]

const capabilityCards = [
  {
    title: 'AT&C Theft Triangulation',
    variant: 'Commercial Loss · Nighttime Feeder Audit',
    badge: 'India-First USP',
    image: '/images/hero-substation.jpg',
    href: '/india-intelligence',
  },
  {
    title: 'Surgical Phase Advisor',
    variant: 'R/Y/B Balancing · 45°C+ Heatwave Mode',
    badge: 'Zero Blackouts',
    image: '/images/hero-transformer.jpg',
    href: '/india-intelligence',
  },
  {
    title: '48–72h Thermal & DGA AI',
    variant: 'Isolation Forest · Hotspot & Oil Moisture',
    badge: 'Predictive ML',
    image: '/images/hero-solar.jpg',
    href: '/dashboard',
  },
  {
    title: 'Automated SERC / CERC RCA',
    variant: 'PDF Audit Trail · Pre-Fault Sensor Timeline',
    badge: 'Compliance',
    image: '/images/hero-transformer.jpg',
    href: '/reports',
  },
  {
    title: 'Hardware Edge Ingestion',
    variant: 'Modbus-TCP (:5502) · MQTT (:5883) · CSV',
    badge: 'Live Stream',
    image: '/images/hero-substation.jpg',
    href: '/integrations',
  },
  {
    title: 'Vernacular Crew Dispatch',
    variant: 'Hindi & Gujarati · Pole-Ready Checklists',
    badge: 'Field Sync',
    image: '/images/hero-solar.jpg',
    href: '/work-orders',
  },
]

const workflowSteps = [
  {
    step: '01 · Hardware & Telemetry',
    title: 'Ingest from DTUs, Smart Meters, or SCADA CSVs',
    description:
      'Stream live readings via native Modbus-TCP (:5502), MQTT/JSON (:5883), or REST batch CSV upload. Start a feeder pilot in days without replacing legacy RTUs.',
    image: '/images/hero-substation.jpg',
  },
  {
    step: '02 · ML Risk Engine',
    title: 'Triangulate Thermal Stress vs. Commercial Leakage',
    description:
      'Our failure probability models evaluate winding hotspot temperature, power factor, nighttime load ratios, and regional heatwave forecasts to pinpoint root causes and ₹ leakage.',
    image: '/images/hero-transformer.jpg',
  },
  {
    step: '03 · Surgical Execution',
    title: 'Dispatch Phase Balancing & Vernacular Checklists',
    description:
      'Operators approve targeted phase-rebalancing actions and copy pole-ready Hindi, Gujarati, or English checklists directly to field crews for on-site verification.',
    image: '/images/hero-solar.jpg',
  },
]

const fieldStories = [
  {
    category: 'Distribution Circle',
    title: 'Separates Feeder Theft from Genuine Transformer Stress',
    excerpt:
      'Sub-division engineers see instantly whether a midnight load surge is a transformer heading toward thermal failure or unexplained commercial leakage.',
    image: '/images/hero-substation.jpg',
    authorName: 'Chief Engineer',
    meta: '11kV / 33kV DISCOM',
    href: '/india-intelligence',
  },
  {
    category: 'Summer Peak Control',
    title: 'Replaces Blunt Feeder Blackouts with Surgical Phase Shifts',
    excerpt:
      'During 45°C evenings, shifting single-phase AC and EV taps off an overloaded R-phase saves the transformer while keeping compliant homes powered.',
    image: '/images/hero-transformer.jpg',
    authorName: 'Substation Lead',
    meta: 'Heatwave Advisor',
    href: '/dashboard',
  },
  {
    category: 'Field Dispatch',
    title: 'Linemen Receive Clear Hindi & Gujarati Checklists On Site',
    excerpt:
      'Instead of forwarding dense SCADA screenshots, control-room operators generate structured bilingual checklists ready for field crews in seconds.',
    image: '/images/hero-solar.jpg',
    authorName: 'Crew Operations',
    meta: 'Vernacular Sync',
    href: '/work-orders',
  },
]

const faqItems = [
  {
    question: 'How does GridGuard AI detect transformer failure 48–72 hours early?',
    answer:
      'Our ML pipeline combines top-oil and winding hotspot trajectories, 3-phase current unbalance, dissolved gas trends (DGA), and local ambient heatwave forecasts to score failure probability days before a trip or burnout.',
  },
  {
    question: 'Do we need to replace existing RTUs or substation hardware?',
    answer:
      'No. GridGuard AI ingests directly over Modbus-TCP (:5502), MQTT/JSON (:5883), or scheduled SCADA CSV uploads—allowing a 30-day feeder circle pilot without hardware lock-in.',
  },
  {
    question: 'How does AT&C theft triangulation work without false alarms?',
    answer:
      'It compares nighttime feeder load anomalies against transformer thermal signatures and seasonal weather curves to distinguish unauthorized hooking or meter bypass from legitimate cooling demand.',
  },
  {
    question: 'Can field teams receive checklists in regional languages?',
    answer:
      'Yes. Work orders and inspection steps are automatically formatted in English, Hindi, and Gujarati so pole crews can act quickly on site.',
  },
  {
    question: 'Does it generate CERC / SERC regulatory Root Cause Analysis reports?',
    answer:
      'Yes. Every incident automatically compiles pre-fault sensor telemetry, weather conditions, and crew dispatch timestamps into an exportable PDF compliance dossier.',
  },
]

export default function LandingPage() {
  const [slideIdx, setSlideIdx] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [authUser, setAuthUser] = useState<SessionUser | null>(null)
  const navRef = useRef<HTMLElement>(null)

  useEffect(() => {
    fetchCurrentSession().then((res) => setAuthUser(res?.user || null))
    return subscribeToSessionSync((ev) => setAuthUser(ev.type === 'SIGNED_IN' ? ev.user : null))
  }, [])

  useEffect(() => {
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % heroSlides.length)
    }, 4200)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    const onClick = (e: MouseEvent) => {
      if (menuOpen && navRef.current && !navRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [menuOpen])

  const controlHref = (target: string) =>
    authUser ? target : `/login?next=${encodeURIComponent(target)}`

  const navItems = [
    { name: 'Capabilities', href: '#capabilities' },
    { name: 'Architecture', href: '#how-it-works' },
    { name: 'Field Impact', href: '#impact' },
    { name: 'ROI Calculator', href: '#roi-calculator' },
    { name: 'FAQ', href: '#faq' },
    { name: 'Pilot Contact', href: '#pilot' },
  ]

  return (
    <div className="relative min-h-screen bg-[var(--background)] text-[var(--foreground)] font-sans overflow-x-hidden selection:bg-[var(--primary)] selection:text-[var(--primary-foreground)]">
      {/* Subtle Corner Glow Background (Luxe Minimal Perfume-Brand Style) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          className="absolute -top-40 -right-40 w-[560px] h-[560px] rounded-full opacity-[0.09] blur-3xl"
          style={{ background: 'radial-gradient(circle, var(--accent) 0%, var(--primary) 45%, transparent 72%)' }}
        />
        <div
          className="absolute top-[38%] -left-48 w-[480px] h-[480px] rounded-full opacity-[0.06] blur-3xl"
          style={{ background: 'radial-gradient(circle, var(--primary) 0%, transparent 70%)' }}
        />
      </div>

      {/* NavbarDropdown (Webild perfume-brand style) */}
      <nav
        ref={navRef}
        aria-label="Primary navigation"
        className="fixed z-50 top-5 left-1/2 -translate-x-1/2 w-full max-w-6xl px-4 sm:px-6"
      >
        <div className="flex items-center justify-between p-2.5 sm:px-4 sm:py-2.5 rounded-xl backdrop-blur-md bg-white/90 text-[var(--foreground)] border border-[var(--border)] shadow-[0_8px_30px_rgba(28,28,28,0.06)]">
          <Link href="/" className="pl-2 text-lg sm:text-xl font-semibold tracking-tight text-[var(--foreground)] no-underline">
            GridGuard
          </Link>

          <div className="hidden md:flex items-center gap-6 text-sm text-[var(--muted-foreground)]">
            <a href="#capabilities" className="hover:text-[var(--foreground)] transition-colors">Capabilities</a>
            <a href="#how-it-works" className="hover:text-[var(--foreground)] transition-colors">Architecture</a>
            <a href="#roi-calculator" className="hover:text-[var(--foreground)] transition-colors">ROI</a>
            <a href="#faq" className="hover:text-[var(--foreground)] transition-colors">FAQ</a>
            <a href="#pilot" className="hover:text-[var(--foreground)] transition-colors">Contact</a>
          </div>

          <div className="flex items-center gap-2">
            {authUser ? (
              <button
                type="button"
                onClick={() => logoutCurrentSession()}
                className="hidden sm:inline-flex items-center justify-center h-10 px-4 text-xs font-medium rounded-lg border border-[var(--border)] bg-white hover:bg-[var(--background)] text-[var(--foreground)] transition-colors"
              >
                Sign Out ({authUser.role})
              </button>
            ) : (
              <Link
                href="/login"
                className="hidden sm:inline-flex items-center justify-center h-10 px-4 text-xs font-medium rounded-lg border border-[var(--border)] bg-white hover:bg-[var(--background)] text-[var(--foreground)] transition-colors"
              >
                Sign In
              </Link>
            )}
            <Link
              href={controlHref('/dashboard')}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-5 text-xs sm:text-sm font-medium rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] transition-colors"
            >
              {!authUser && <Lock size={13} />}
              {authUser ? 'Open Console' : 'Launch Console'}
            </Link>
            <button
              type="button"
              aria-label="Toggle menu"
              onClick={() => setMenuOpen((v) => !v)}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[var(--border)] bg-white text-[var(--foreground)]"
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="mt-2 p-4 rounded-xl bg-white border border-[var(--border)] shadow-xl flex flex-col gap-2 md:hidden">
            {navItems.map((item) => (
              <a
                key={item.name}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-[var(--foreground)] hover:bg-[var(--background)]"
              >
                {item.name}
              </a>
            ))}
            {!authUser && (
              <Link
                href="/login"
                onClick={() => setMenuOpen(false)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-[var(--primary)] hover:bg-[var(--background)]"
              >
                Sign In
              </Link>
            )}
          </div>
        )}
      </nav>

      {/* 1. HeroBillboardTiltedCarousel (perfume-brand template hero) */}
      <section
        id="hero"
        aria-label="Hero section"
        className="relative z-10 flex flex-col items-center justify-center gap-10 w-full min-h-svh pt-28 pb-16"
      >
        <div className="flex flex-col items-center gap-4 w-full max-w-6xl px-6 mx-auto text-center">
          <div className="px-3.5 py-1 text-xs sm:text-sm bg-white border border-[var(--border)] rounded-md w-fit text-[var(--primary)] font-medium">
            Predictive Grid &amp; Transformer Intelligence
          </div>

          <h1 className="max-w-4xl text-4xl sm:text-5xl md:text-6xl leading-[1.12] font-semibold tracking-tight text-balance text-[var(--foreground)]">
            Grid Intelligence That Protects Before Failure Strikes
          </h1>

          <p className="max-w-2xl text-base md:text-lg leading-snug text-[var(--muted-foreground)] text-balance">
            Prevent 11kV &amp; 33kV distribution transformer burnouts, triangulate AT&amp;C power theft, and automate CERC/SERC compliance across India.
          </p>

          <div className="flex flex-wrap justify-center gap-3 mt-2">
            <Link
              href={controlHref('/dashboard')}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 text-sm font-medium rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] transition-colors"
            >
              {!authUser && <Lock size={14} />}
              {authUser ? 'Explore Command Center' : 'Sign In · Console'}
            </Link>
            <a
              href="#capabilities"
              className="inline-flex items-center justify-center h-11 px-6 text-sm font-medium rounded-lg bg-white hover:bg-[var(--subtle-surface)] text-[var(--foreground)] border border-[var(--border)] transition-colors"
            >
              Our Capabilities
            </a>
          </div>
        </div>

        {/* Tilted Card Slideshow */}
        <div className="relative w-full max-w-[1440px] mx-auto px-4 overflow-hidden">
          <div className="relative flex items-center justify-center h-[320px] sm:h-[360px] md:h-[400px]">
            {[-2, -1, 0, 1, 2].map((offset) => {
              const idx = (slideIdx + offset + heroSlides.length) % heroSlides.length
              const slide = heroSlides[idx]
              const abs = Math.abs(offset)
              const isCenter = offset === 0
              const scale = isCenter ? 1 : abs === 1 ? 0.88 : 0.78
              const translateX = offset * 78
              const translateY = isCenter ? 0 : abs === 1 ? 16 : 34
              const rotate = offset * 2.5
              const opacity = abs <= 1 ? 1 : 0.45

              return (
                <button
                  key={`${offset}-${idx}`}
                  type="button"
                  onClick={() => setSlideIdx(idx)}
                  aria-label={slide.label}
                  className="absolute w-[76%] sm:w-[54%] md:w-[42%] aspect-[16/10] p-2 sm:p-2.5 bg-white border border-[var(--border)] rounded-xl overflow-hidden shadow-[0_14px_40px_rgba(28,28,28,0.08)] transition-all duration-700 ease-out cursor-pointer text-left"
                  style={{
                    zIndex: isCenter ? 20 : 10 - abs,
                    opacity,
                    transform: `translateX(${translateX}%) translateY(${translateY}px) scale(${scale}) rotate(${rotate}deg)`,
                  }}
                >
                  <div className="relative w-full h-full rounded-lg overflow-hidden bg-[var(--foreground)]">
                    <img
                      src={slide.src}
                      alt={slide.label}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                    <div className="absolute bottom-3 left-3.5 right-3.5 text-white">
                      <div className="text-[11px] uppercase tracking-wider text-white/80 font-medium">
                        {slide.label}
                      </div>
                      <div className="text-xs sm:text-sm font-medium leading-snug mt-0.5">
                        {slide.caption}
                      </div>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>

          <div className="flex justify-center gap-2 mt-4">
            {heroSlides.map((slide, i) => (
              <button
                key={slide.label}
                type="button"
                aria-label={`Slide ${i + 1}`}
                onClick={() => setSlideIdx(i)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  slideIdx === i ? 'w-8 bg-[var(--primary)]' : 'w-2 bg-[var(--border)] hover:bg-[var(--muted-foreground)]'
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* 2. ProductVariantCards Style — Core Capabilities */}
      <section id="capabilities" className="relative z-10 py-20">
        <div className="flex flex-col gap-10">
          <div className="flex flex-col items-center w-full max-w-6xl px-6 mx-auto gap-3 text-center">
            <div className="px-3.5 py-1 text-xs sm:text-sm bg-white border border-[var(--border)] rounded-md w-fit text-[var(--primary)] font-medium">
              Core Platform
            </div>
            <h2 className="max-w-3xl text-3xl md:text-5xl leading-[1.15] font-semibold tracking-tight text-balance">
              Tailored Grid Intelligence
            </h2>
            <p className="max-w-2xl text-base md:text-lg leading-snug text-[var(--muted-foreground)] text-balance">
              Purpose-built for Indian DISCOM economics—combining transformer health, AT&amp;C loss triangulation, and surgical load control.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 w-full max-w-6xl px-6 mx-auto">
            {capabilityCards.map((card) => (
              <Link
                key={card.title}
                href={controlHref(card.href)}
                className="group flex flex-col gap-3.5 p-3.5 text-left bg-white border border-[var(--border)] rounded-xl hover:shadow-[0_12px_30px_rgba(28,28,28,0.06)] transition-all no-underline"
              >
                <div className="relative aspect-square rounded-lg overflow-hidden bg-[var(--muted)]">
                  <img
                    src={card.image}
                    alt={card.title}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 flex items-center justify-center group-hover:bg-black/15 transition-colors">
                    <span className="size-11 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] flex items-center justify-center opacity-0 scale-75 group-hover:opacity-100 group-hover:scale-100 transition-all duration-300 shadow-lg">
                      <ArrowUpRight size={18} />
                    </span>
                  </div>
                </div>

                <div className="px-1 pb-1 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-[var(--foreground)] leading-snug">{card.title}</h3>
                    <p className="text-xs sm:text-sm text-[var(--muted-foreground)] mt-1">{card.variant}</p>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[var(--background)] border border-[var(--border)] text-[var(--primary)]">
                    {card.badge}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 3. FeaturesAlternatingSplit — How It Works */}
      <section id="how-it-works" className="relative z-10 py-20">
        <div className="flex flex-col gap-10">
          <div className="flex flex-col items-center w-full max-w-6xl px-6 mx-auto gap-3 text-center">
            <div className="px-3.5 py-1 text-xs sm:text-sm bg-white border border-[var(--border)] rounded-md w-fit text-[var(--primary)] font-medium">
              Engineering Craft
            </div>
            <h2 className="max-w-3xl text-3xl md:text-5xl leading-[1.15] font-semibold tracking-tight text-balance">
              From Substation Edge to Field Crew
            </h2>
            <p className="max-w-2xl text-base md:text-lg leading-snug text-[var(--muted-foreground)] text-balance">
              Three auditable stages uniting hardware ingestion, ML risk triangulation, and rapid crew execution.
            </p>
          </div>

          <div className="flex flex-col gap-6 w-full max-w-6xl px-6 mx-auto">
            {workflowSteps.map((step, i) => (
              <div
                key={step.step}
                className="bg-white border border-[var(--border)] rounded-xl p-6 md:p-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-center"
              >
                <div className={`md:col-span-6 space-y-4 ${i % 2 === 1 ? 'md:order-2' : ''}`}>
                  <span className="inline-block px-3 py-1 rounded-md text-xs font-medium bg-[var(--primary)] text-[var(--primary-foreground)]">
                    {step.step}
                  </span>
                  <h3 className="text-2xl md:text-3xl font-semibold text-[var(--foreground)] leading-tight">
                    {step.title}
                  </h3>
                  <p className="text-sm md:text-base text-[var(--muted-foreground)] leading-relaxed">
                    {step.description}
                  </p>
                </div>

                <div className={`md:col-span-6 ${i % 2 === 1 ? 'md:order-1' : ''}`}>
                  <div className="aspect-[16/10] rounded-lg overflow-hidden border border-[var(--border)] bg-[var(--muted)]">
                    <img src={step.image} alt={step.title} className="w-full h-full object-cover" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. BlogSimpleCards Style — Operational Impact & Field Journal */}
      <section id="impact" className="relative z-10 py-20">
        <div className="flex flex-col gap-10">
          <div className="flex flex-col items-center w-full max-w-6xl px-6 mx-auto gap-3 text-center">
            <div className="px-3.5 py-1 text-xs sm:text-sm bg-white border border-[var(--border)] rounded-md w-fit text-[var(--primary)] font-medium">
              Field Journal
            </div>
            <h2 className="max-w-3xl text-3xl md:text-5xl leading-[1.15] font-semibold tracking-tight text-balance">
              Engineered for Real Utility Workflows
            </h2>
            <p className="max-w-2xl text-base md:text-lg leading-snug text-[var(--muted-foreground)] text-balance">
              Built with distribution circles, load control leads, and field maintenance engineers across India.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 w-full max-w-6xl px-6 mx-auto">
            {fieldStories.map((story) => (
              <Link
                key={story.title}
                href={controlHref(story.href)}
                className="group bg-white border border-[var(--border)] rounded-xl p-3.5 flex flex-col justify-between gap-4 hover:shadow-[0_12px_30px_rgba(28,28,28,0.06)] transition-all no-underline"
              >
                <div className="space-y-4">
                  <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-[var(--muted)]">
                    <img
                      src={story.image}
                      alt={story.title}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 flex items-center justify-center group-hover:bg-black/15 transition-colors">
                      <span className="size-11 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] flex items-center justify-center opacity-0 scale-75 group-hover:opacity-100 group-hover:scale-100 transition-all duration-300">
                        <ArrowUpRight size={18} />
                      </span>
                    </div>
                  </div>

                  <div className="px-1.5 space-y-2">
                    <span className="inline-block px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--primary)] text-[var(--primary-foreground)]">
                      {story.category}
                    </span>
                    <h3 className="text-xl font-semibold text-[var(--foreground)] leading-snug">{story.title}</h3>
                    <p className="text-sm text-[var(--muted-foreground)] leading-relaxed">{story.excerpt}</p>
                  </div>
                </div>

                <div className="px-1.5 pt-3 border-t border-[var(--border)] flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--foreground)]">{story.authorName}</span>
                  <span className="text-[var(--muted-foreground)]">{story.meta}</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Interactive ₹ ROI Calculator */}
      <div className="relative z-10">
        <RoiCalculator />
      </div>

      {/* 6. FaqSplitMedia (perfume-brand template FAQ) */}
      <section id="faq" className="relative z-10 py-20">
        <div className="w-full max-w-6xl px-6 mx-auto flex flex-col gap-10">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="px-3.5 py-1 text-xs sm:text-sm bg-white border border-[var(--border)] rounded-md w-fit text-[var(--primary)] font-medium">
              Support
            </div>
            <h2 className="max-w-3xl text-3xl md:text-5xl leading-[1.15] font-semibold tracking-tight text-balance">
              Frequently Asked Questions
            </h2>
            <p className="max-w-2xl text-base md:text-lg leading-snug text-[var(--muted-foreground)] text-balance">
              Everything utility engineers need to know about deployment, AT&amp;C diagnostics, and compliance.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-5 items-stretch">
            <div className="md:col-span-2 bg-white border border-[var(--border)] rounded-xl overflow-hidden min-h-[280px]">
              <img
                src="/images/hero-transformer.jpg"
                alt="Substation transformer diagnostics"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="md:col-span-3 flex flex-col gap-3">
              {faqItems.map((item, idx) => {
                const isOpen = openFaq === idx
                return (
                  <div
                    key={item.question}
                    className="bg-white border border-[var(--border)] rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                    >
                      <span className="text-sm sm:text-base font-semibold text-[var(--foreground)]">
                        {item.question}
                      </span>
                      <Plus
                        size={18}
                        className={`shrink-0 text-[var(--primary)] transition-transform duration-300 ${
                          isOpen ? 'rotate-45' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-sm text-[var(--muted-foreground)] leading-relaxed border-t border-[var(--border)]/60 pt-3">
                        {item.answer}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 7. Pilot Request Form */}
      <div className="relative z-10">
        <PilotRequestForm />
      </div>

      {/* 8. FooterBrand (Webild perfume-brand style) */}
      <footer className="relative z-10 w-full py-16 mt-12 rounded-t-xl overflow-hidden bg-[var(--primary)] text-[var(--primary-foreground)]">
        <div className="w-full max-w-6xl px-6 mx-auto flex flex-col gap-12 md:gap-16">
          <div className="font-semibold tracking-[-0.04em] leading-[0.9] text-[15vw] sm:text-[13vw] md:text-[118px] select-none">
            GridGuard
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-8">
            <div className="flex flex-col gap-3">
              <a href="#capabilities" className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> Capabilities
              </a>
              <a href="#how-it-works" className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> Architecture
              </a>
              <a href="#roi-calculator" className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> ROI Model
              </a>
            </div>

            <div className="flex flex-col gap-3">
              <Link href={controlHref('/dashboard')} className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> Command Center
              </Link>
              <Link href={controlHref('/india-intelligence')} className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> India Grid AI
              </Link>
              <Link href={controlHref('/work-orders')} className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> Field Dispatch
              </Link>
            </div>

            <div className="flex flex-col gap-3">
              <a href="#impact" className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> Field Journal
              </a>
              <a href="#faq" className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> FAQ
              </a>
              <a href="#pilot" className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> 30-Day Pilot
              </a>
            </div>

            <div className="flex flex-col gap-3">
              <Link href="/login" className="inline-flex items-center gap-2 text-sm font-semibold hover:opacity-75">
                <ChevronRight size={15} /> Operator Sign In
              </Link>
              <span className="text-xs text-[var(--primary-foreground)]/75 leading-relaxed pt-1">
                © 2026 GridGuard AI<br />Predictive Grid Intelligence for India
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}
