'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Lock } from 'lucide-react'
import RoiCalculator from './components/RoiCalculator'
import PilotRequestForm from './components/PilotRequestForm'
import { fetchCurrentSession, logoutCurrentSession, subscribeToSessionSync, SessionUser } from '../lib/authClient'

const heroImages = [
  {
    src: '/images/hero-substation.jpg',
    caption: '11kV / 33kV distribution substation',
  },
  {
    src: '/images/hero-transformer.jpg',
    caption: 'Predictive thermal & DGA transformer diagnostics',
  },
  {
    src: '/images/hero-solar.jpg',
    caption: 'Solar, BESS & industrial park microgrid protection',
  },
]

const capabilityRows = [
  {
    num: '01',
    title: 'AT&C theft triangulation',
    description: 'Commercial loss and nighttime feeder audit.',
    tag: 'India-first',
    href: '/india-intelligence',
  },
  {
    num: '02',
    title: 'Surgical phase advisor',
    description: 'R/Y/B balancing with a 45°C+ heatwave mode.',
    tag: 'Zero blackouts',
    href: '/india-intelligence',
  },
  {
    num: '03',
    title: '48–72h thermal & DGA AI',
    description: 'Isolation Forest on hotspot and oil moisture.',
    tag: 'Predictive ML',
    href: '/dashboard',
  },
  {
    num: '04',
    title: 'Automated SERC / CERC RCA',
    description: 'PDF audit trail with a pre-fault sensor timeline.',
    tag: 'Compliance',
    href: '/reports',
  },
  {
    num: '05',
    title: 'Hardware edge ingestion',
    description: 'Modbus-TCP (:5502), MQTT (:5883), CSV live stream.',
    tag: 'Edge',
    href: '/integrations',
  },
  {
    num: '06',
    title: 'Vernacular crew dispatch',
    description: 'Pole-ready Hindi and Gujarati checklists.',
    tag: 'Field sync',
    href: '/work-orders',
  },
]

const workflowSteps = [
  {
    kicker: '01 · Telemetry',
    title: 'Ingest from DTUs, meters or SCADA',
    description: 'Start a feeder pilot in days, without replacing legacy RTUs.',
  },
  {
    kicker: '02 · Risk Engine',
    title: 'Thermal stress vs. leakage',
    description:
      'Hotspot temperature, power factor and nighttime load point to root causes and ₹ leakage.',
  },
  {
    kicker: '03 · Execution',
    title: 'Dispatch phase balancing',
    description:
      'Operators approve actions and send checklists in Hindi, Gujarati or English.',
  },
]

const faqItems = [
  {
    question: 'How does GridGuard detect failure 48–72 hours early?',
    answer:
      'Hotspot trajectories, phase unbalance, DGA trends and heatwave forecasts combine into a failure-probability score days before a trip or burnout.',
  },
  {
    question: 'Do we need to replace existing RTUs?',
    answer:
      'No. GridGuard AI streams directly over Modbus-TCP (:5502), MQTT/JSON (:5883), or scheduled SCADA CSV batch uploads.',
  },
  {
    question: 'How does theft triangulation avoid false alarms?',
    answer:
      'It correlates nighttime feeder load spikes with transformer thermal curves and ambient heatwave forecasts to separate hooking or meter bypass from legitimate cooling load.',
  },
  {
    question: 'Can field teams get checklists in regional languages?',
    answer:
      'Yes. Work orders generate structured pole-ready checklists in English, Hindi, and Gujarati for immediate WhatsApp crew dispatch.',
  },
  {
    question: 'Does it generate CERC / SERC RCA reports?',
    answer:
      'Yes. Every incident compiles pre-fault telemetry, weather data, and crew dispatch timelines into a downloadable PDF Root Cause Analysis report.',
  },
]

export default function LandingPage() {
  const [slideIdx, setSlideIdx] = useState(0)
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [authUser, setAuthUser] = useState<SessionUser | null>(null)

  useEffect(() => {
    fetchCurrentSession().then((res) => setAuthUser(res?.user || null))
    return subscribeToSessionSync((ev) => setAuthUser(ev.type === 'SIGNED_IN' ? ev.user : null))
  }, [])

  useEffect(() => {
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % heroImages.length)
    }, 4800)
    return () => clearInterval(timer)
  }, [])

  const controlHref = (target: string) =>
    authUser ? target : `/login?next=${encodeURIComponent(target)}`

  return (
    <div className="gg min-h-screen overflow-x-hidden selection:bg-[var(--primary)] selection:text-[var(--primary-foreground)]">
      {/* Top Header */}
      <header className="gg-wrap">
        <div className="gg-nav">
          <Link href="/" className="gg-logo no-underline">
            GridGuard
          </Link>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8 text-[15px] text-[var(--muted-foreground)]">
            <a href="#capabilities" className="hover:text-[var(--ink)] transition-colors">
              Capabilities
            </a>
            <a href="#architecture" className="hover:text-[var(--ink)] transition-colors">
              Architecture
            </a>
            <a href="#roi-calculator" className="hover:text-[var(--ink)] transition-colors">
              ROI
            </a>
            <a href="#faq" className="hover:text-[var(--ink)] transition-colors">
              FAQ
            </a>
            <a href="#pilot" className="hover:text-[var(--ink)] transition-colors">
              Contact
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            {authUser ? (
              <button
                type="button"
                onClick={() => logoutCurrentSession()}
                className="gg-btn gg-btn-line"
              >
                Sign Out ({authUser.role})
              </button>
            ) : (
              <Link href="/login" className="gg-btn gg-btn-line">
                Sign In
              </Link>
            )}
            <Link href={controlHref('/dashboard')} className="gg-btn gg-btn-solid">
              {!authUser && <Lock size={13} />}
              {authUser ? 'Open Console' : 'Launch Console'}
            </Link>
          </div>
        </div>
      </header>

      {/* 1. Asymmetric Hero */}
      <section className="gg-wrap">
        <div className="gg-hero">
          <div className="space-y-5">
            <p className="t-label">Predictive grid &amp; transformer intelligence</p>
            <h1 className="t-display text-[var(--ink)]">
              Grid intelligence that protects before failure strikes.
            </h1>
            <p className="t-body text-[var(--muted-foreground)] max-w-xl">
              Prevent 11kV &amp; 33kV distribution transformer burnouts, triangulate AT&amp;C power theft, and automate CERC/SERC compliance across India.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link href={controlHref('/dashboard')} className="gg-btn gg-btn-solid">
                {!authUser && <Lock size={14} />}
                {authUser ? 'Open Console' : 'Sign In · Console'}
              </Link>
              <a href="#capabilities" className="gg-btn gg-btn-line">
                Our capabilities
              </a>
            </div>
          </div>

          <div className="gg-photo">
            {heroImages.map((img, i) => (
              <img
                key={img.src}
                src={img.src}
                alt={img.caption}
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
                  slideIdx === i ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />
            ))}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[var(--ink)]/70 to-transparent pointer-events-none"
            />
            <div className="relative z-10 w-full p-4 flex items-center justify-between gap-4 text-[var(--cream)] text-[13px]">
              <span>{heroImages[slideIdx].caption}</span>
              <span className="t-num opacity-80">0{slideIdx + 1} / 0{heroImages.length}</span>
            </div>
          </div>
        </div>
      </section>

      <hr className="gg-rule" />

      {/* 2. Tailored Grid Intelligence (Index Rows) */}
      <section id="capabilities" className="gg-wrap gg-section">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-end mb-10">
          <div className="md:col-span-5">
            <h2 className="t-h2 text-[var(--ink)]">Tailored grid intelligence</h2>
          </div>
          <div className="md:col-span-7">
            <p className="t-body text-[var(--muted-foreground)] max-w-xl">
              Built for Indian DISCOM economics: transformer health, AT&amp;C loss triangulation and surgical load control in one place.
            </p>
          </div>
        </div>

        <div className="gg-index">
          {capabilityRows.map((row) => (
            <Link key={row.num} href={controlHref(row.href)} className="gg-row no-underline">
              <span className="n t-num">{row.num}</span>
              <span className="t-h4 text-[var(--ink)]">{row.title}</span>
              <span className="t-small text-[var(--muted-foreground)]">{row.description}</span>
              <span className="more t-small text-[var(--accent)] text-right font-medium">{row.tag}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* 3. Sand Band — From Substation Edge to Field Crew */}
      <section id="architecture" className="bg-[var(--sand)] border-t border-b border-[var(--line)]">
        <div className="gg-wrap gg-section space-y-10">
          <h2 className="t-h2 text-[var(--ink)]">From substation edge to field crew</h2>

          <div className="gg-steps">
            {workflowSteps.map((step) => (
              <div key={step.kicker} className="gg-step space-y-2.5">
                <p className="t-label">{step.kicker}</p>
                <h3 className="t-h3 text-[var(--ink)]">{step.title}</h3>
                <p className="t-small text-[var(--muted-foreground)]">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Interactive ₹ ROI Calculator (Dark Brown Block) */}
      <RoiCalculator />

      {/* 5. Frequently Asked (Split Layout) */}
      <section id="faq" className="gg-wrap gg-section">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-4">
            <h2 className="t-h2 text-[var(--ink)]">Frequently asked</h2>
          </div>

          <div className="lg:col-span-8 gg-faq">
            {faqItems.map((item, idx) => {
              const isOpen = openFaq === idx
              return (
                <div key={item.question} className="gg-faq-item py-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full text-left flex items-baseline gap-3 cursor-pointer"
                  >
                    <span className="text-xs text-[var(--accent)] shrink-0">
                      {isOpen ? '▼' : '▶'}
                    </span>
                    <span className="t-h4 text-[var(--ink)]">{item.question}</span>
                  </button>
                  {isOpen && (
                    <p className="t-small text-[var(--muted-foreground)] mt-3 pl-6 max-w-2xl">
                      {item.answer}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* 6. 30-Day Substation Pilot Form (Sand Container) */}
      <PilotRequestForm />

      {/* 7. Minimal Editorial Footer */}
      <footer className="gg-wrap">
        <div className="gg-foot">
          <span className="gg-logo">GridGuard</span>
          <span>© 2026 GridGuard AI · Predictive Grid Intelligence for India</span>
        </div>
      </footer>
    </div>
  )
}
