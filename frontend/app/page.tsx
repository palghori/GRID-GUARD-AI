'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Lock } from 'lucide-react'
import RoiCalculator from './components/RoiCalculator'
import PilotRequestForm from './components/PilotRequestForm'
import { fetchCurrentSession, logoutCurrentSession, subscribeToSessionSync, SessionUser } from '../lib/authClient'

const heroShowcase = [
  {
    src: '/images/hero-substation.jpg',
    tag: '11kV / 33kV Substation',
    caption: '11kV / 33kV distribution substation telemetry & AT&C feeder forensics',
  },
  {
    src: '/images/hero-transformer.jpg',
    tag: 'Thermal & DGA AI',
    caption: '48–72h early warning on winding hotspots & dissolved gas degradation',
  },
  {
    src: '/images/hero-solar.jpg',
    tag: 'Microgrids & EV Hubs',
    caption: 'Surgical R/Y/B phase balancing during 45°C+ summer peak loads',
  },
]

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
]

const workflowSteps = [
  {
    kicker: '01 · Telemetry Ingestion',
    title: 'Ingest from DTUs, meters or SCADA',
    description: 'Connect over Modbus-TCP, MQTT, or CSV batch upload in days without replacing legacy RTUs.',
  },
  {
    kicker: '02 · Risk Triangulation',
    title: 'Thermal stress vs. commercial leakage',
    description:
      'Winding hotspot trajectories, power factor, and midnight load ratios pinpoint fault vs. theft in ₹ Lakhs.',
  },
  {
    kicker: '03 · Surgical Execution',
    title: 'Dispatch phase balancing & checklists',
    description:
      'Operators approve targeted phase shifts and dispatch vernacular instructions directly to field crews.',
  },
]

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
      setSlideIdx((prev) => (prev + 1) % heroShowcase.length)
    }, 5200)
    return () => clearInterval(timer)
  }, [])

  const controlHref = (target: string) =>
    authUser ? target : `/login?next=${encodeURIComponent(target)}`

  return (
    <div className="gg gg-public min-h-screen overflow-x-hidden selection:bg-[var(--bronze)] selection:text-[var(--espresso)]">
      {/* Top Architectural Navigation */}
      <header className="gg-wrap">
        <div className="gg-nav">
          <Link href="/" className="gg-logo no-underline flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-[var(--radius)] bg-[var(--walnut)] text-[var(--ivory)] text-xs font-bold grid place-items-center">
              G
            </span>
            <span>GridGuard</span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8 text-[15px] text-[var(--mocha)]">
            <a href="#capabilities" className="hover:text-[var(--espresso)] transition-colors">
              Capabilities
            </a>
            <a href="#architecture" className="hover:text-[var(--espresso)] transition-colors">
              Architecture
            </a>
            <a href="#roi-calculator" className="hover:text-[var(--espresso)] transition-colors">
              ROI
            </a>
            <a href="#faq" className="hover:text-[var(--espresso)] transition-colors">
              FAQ
            </a>
            <a href="#pilot" className="hover:text-[var(--espresso)] transition-colors">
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

      {/* 1. Asymmetric Editorial Hero (Cream canvas + Ivory showcase card) */}
      <section className="gg-wrap">
        <div className="gg-hero">
          <div className="space-y-6">
            <p className="t-label">Predictive grid &amp; transformer intelligence</p>
            <h1 className="t-display text-[var(--espresso)]">
              Grid intelligence that protects before failure strikes.
            </h1>
            <p className="t-body text-[var(--mocha)] max-w-xl">
              Prevent 11kV &amp; 33kV distribution transformer burnouts, triangulate AT&amp;C power theft, and automate CERC/SERC compliance across India.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link href={controlHref('/dashboard')} className="gg-btn gg-btn-solid">
                {!authUser && <Lock size={14} />}
                {authUser ? 'Enter Command Center' : 'Sign In · Console'}
              </Link>
              <a href="#capabilities" className="gg-btn gg-btn-line">
                Explore capabilities
              </a>
            </div>
          </div>

          {/* Product Showcase Card (Ivory frame + selector tabs) */}
          <div className="bg-[var(--ivory)] border border-[var(--sand)] rounded-[var(--radius)] p-3 space-y-3">
            <div className="gg-photo min-h-[340px]">
              {heroShowcase.map((img, i) => (
                <img
                  key={img.src}
                  src={img.src}
                  alt={img.caption}
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${
                    slideIdx === i ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />
              ))}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#30231E]/85 to-transparent pointer-events-none"
              />
              <div className="relative z-10 w-full p-4 flex items-end justify-between gap-4 text-[var(--ivory)] text-[13px]">
                <span>{heroShowcase[slideIdx].caption}</span>
                <span className="t-num font-mono text-xs text-[var(--warm-beige)] shrink-0">
                  0{slideIdx + 1} / 0{heroShowcase.length}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {heroShowcase.map((item, i) => (
                <button
                  key={item.tag}
                  type="button"
                  onClick={() => setSlideIdx(i)}
                  className={`px-2.5 py-2 text-left text-xs rounded-[var(--radius)] border transition-colors cursor-pointer ${
                    slideIdx === i
                      ? 'bg-[var(--walnut)] text-[var(--ivory)] border-[var(--walnut)] font-semibold'
                      : 'bg-[var(--cream)] text-[var(--mocha)] border-[var(--sand)] hover:bg-[var(--warm-beige)]'
                  }`}
                >
                  {item.tag}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <hr className="gg-rule" />

      {/* 2. Tailored Grid Intelligence (Ivory-hover Index Rows on Cream) */}
      <section id="capabilities" className="gg-wrap gg-section">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-end mb-10">
          <div className="md:col-span-5">
            <p className="t-label mb-2">Core Platform</p>
            <h2 className="t-h2 text-[var(--espresso)]">Tailored grid intelligence</h2>
          </div>
          <div className="md:col-span-7">
            <p className="t-body text-[var(--mocha)] max-w-xl">
              Purpose-built for Indian DISCOM economics—uniting transformer health, AT&amp;C loss triangulation, and surgical load control in one system.
            </p>
          </div>
        </div>

        <div className="gg-index">
          {capabilityRows.map((row) => (
            <Link key={row.num} href={controlHref(row.href)} className="gg-row no-underline">
              <span className="n t-num">{row.num}</span>
              <span className="t-h4 text-[var(--espresso)]">{row.title}</span>
              <span className="t-small text-[var(--mocha)]">{row.description}</span>
              <span className="more t-small text-[var(--walnut)] text-right font-semibold inline-flex items-center justify-end gap-1.5">
                {row.tag} <ArrowRight size={13} />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* 3. Dark Walnut Architectural Band — From Substation Edge to Field Crew */}
      <section id="architecture" className="bg-[var(--walnut)] text-[var(--ivory)] border-t border-b border-[var(--mocha)]">
        <div className="gg-wrap gg-section space-y-10">
          <div className="space-y-2">
            <p className="text-[12px] uppercase tracking-[0.12em] font-semibold text-[var(--bronze)]">
              Three-Stage Pipeline
            </p>
            <h2 className="t-h2 text-[var(--ivory)]">From substation edge to field crew</h2>
          </div>

          <div className="gg-steps">
            {workflowSteps.map((step) => (
              <div key={step.kicker} className="gg-step space-y-2.5">
                <p className="text-[12px] uppercase tracking-[0.1em] font-semibold text-[var(--bronze)]">
                  {step.kicker}
                </p>
                <h3 className="t-h3 text-[var(--ivory)]">{step.title}</h3>
                <p className="t-small text-[var(--warm-beige)]">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Interactive ₹ ROI Calculator (Warm Beige Band + Dark Walnut Card) */}
      <div className="bg-[var(--warm-beige)] border-b border-[var(--sand)]">
        <RoiCalculator />
      </div>

      {/* 5. Frequently Asked (Split Layout on Cream) */}
      <section id="faq" className="gg-wrap gg-section">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-4 space-y-2">
            <p className="t-label">Technical Clarity</p>
            <h2 className="t-h2 text-[var(--espresso)]">Frequently asked</h2>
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
                    <span className="text-xs text-[var(--bronze)] shrink-0">
                      {isOpen ? '▼' : '▶'}
                    </span>
                    <span className="t-h4 text-[var(--espresso)]">{item.question}</span>
                  </button>
                  {isOpen && (
                    <p className="t-small text-[var(--mocha)] mt-3 pl-6 max-w-2xl">
                      {item.answer}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* 6. 30-Day Substation Pilot Form (Warm Beige Band + Ivory Form Card) */}
      <div className="bg-[var(--warm-beige)] border-t border-[var(--sand)]">
        <PilotRequestForm />
      </div>

      {/* 7. Minimal Editorial Footer */}
      <footer className="bg-[var(--cream)]">
        <div className="gg-wrap">
          <div className="gg-foot">
            <span className="gg-logo">GridGuard</span>
            <span>© 2026 GridGuard AI · Predictive Grid Intelligence for India</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
