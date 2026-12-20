'use client'

import { useState, FormEvent } from 'react'
import { ArrowRight, CheckCircle2, ChevronDown, Lock, ShieldCheck } from 'lucide-react'
import { Reveal } from './MotionPrimitives'
import { encryptedPost } from '../../lib/e2ee'

const pilotSteps = [
  {
    phase: 'Week 1',
    detail: 'Connect Modbus-TCP, MQTT, or SCADA CSV feeds with no RTU replacement.',
  },
  {
    phase: 'Week 2',
    detail: 'Calibrate thermal hotspot alerts, DGA trends, and AT&C loss baselines.',
  },
  {
    phase: 'Day 30',
    detail: 'Review avoided-outage impact and SERC/CERC RCA readiness dossier.',
  },
] as const

const inputClass =
  'w-full px-3.5 py-2.5 text-[14px] bg-white border border-[#DED2C2] rounded-[10px] text-[#3B2114] placeholder:text-[#9A8879] transition-colors focus:outline-none focus:border-[#C2501B] focus:ring-2 focus:ring-[#DC6A2F]/15'

const labelClass =
  'block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6D5748] mb-1.5'

export default function PilotRequestForm() {
  const [orgName, setOrgName] = useState('')
  const [utilityType, setUtilityType] = useState('State DISCOM / Utility')
  const [dtCount, setDtCount] = useState('100 – 500 DTs')
  const [email, setEmail] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await encryptedPost('/api/india/pilot-requests', {
        org_name: orgName,
        utility_type: utilityType,
        dt_count: dtCount,
        email,
        notes,
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        throw new Error(json.error || 'Failed to submit pilot request')
      }
      setSubmitted(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to backend API.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section id="pilot" className="gg-wrap py-20">
      <Reveal className="rounded-[20px] overflow-hidden border border-[#DCCEBD] bg-[#FCF9F4] shadow-[0_20px_54px_rgba(59,33,20,0.09)] grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Espresso Editorial Brief */}
        <div
          className="lg:col-span-5 p-8 sm:p-10 lg:p-11 flex flex-col justify-between gap-8 text-[#FCF9F4]"
          style={{
            background:
              'radial-gradient(ellipse 90% 60% at 0% 0%, rgba(194, 80, 27, 0.24), transparent 60%), linear-gradient(165deg, #472818 0%, #341C11 65%, #2B160D 100%)',
          }}
        >
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#B18A63]/35 bg-[#B18A63]/15 px-3 py-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E9CFAF]">
              30-Day Substation Pilot
            </span>
            <h2 className="font-[family-name:var(--font-heading)] text-[32px] sm:text-[36px] leading-[1.1] tracking-[-0.015em] font-medium text-[#FCF9F4]">
              Deploy on one feeder circle
            </h2>
            <p className="text-[14.5px] leading-[1.6] text-[#DFD2C2] max-w-sm">
              Validate thermal alerts and AT&amp;C loss flags on your own telemetry in under two weeks. On-premise or India VPC.
            </p>
          </div>

          <div className="space-y-4 border-t border-[#FCF9F4]/12 pt-6">
            {pilotSteps.map((item) => (
              <div key={item.phase} className="grid grid-cols-[62px_1fr] gap-3 items-baseline">
                <span className="text-[11px] font-mono uppercase tracking-[0.06em] text-[#E3A272] font-semibold">
                  {item.phase}
                </span>
                <p className="text-[13.5px] leading-[1.5] text-[#EFE6DA]">{item.detail}</p>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[12px] text-[#CFC0AE] pt-2">
            <ShieldCheck size={15} className="text-[#E3A272] shrink-0" />
            <span>Zero hardware lock-in · India data residency</span>
          </div>
        </div>

        {/* Right: Crisp Ivory Intake Form */}
        <div className="lg:col-span-7 p-8 sm:p-10 lg:p-12 flex flex-col justify-center bg-[#FCF9F4]">
          {submitted ? (
            <div className="bg-white border border-[#E4D9C9] rounded-[16px] p-9 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-[#DCFCE7] border border-[#86EFAC] text-[#15803D] flex items-center justify-center mx-auto">
                <CheckCircle2 size={22} />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-[family-name:var(--font-heading)] text-[24px] font-medium text-[#3B2114]">
                  Pilot request received
                </h3>
                <p className="text-[14px] text-[#6D5748] max-w-md mx-auto leading-relaxed">
                  Onboarding details for <strong className="text-[#3B2114]">{orgName}</strong> ({dtCount}) have been queued for <strong className="text-[#3B2114]">{email}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false)
                  setOrgName('')
                  setEmail('')
                  setNotes('')
                }}
                className="text-xs font-semibold text-[#C2501B] hover:text-[#3B2114] underline underline-offset-4 pt-2 cursor-pointer transition-colors"
              >
                Submit another request
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#EAE0D3]">
                <h3 className="font-[family-name:var(--font-heading)] text-[20px] font-medium text-[#3B2114]">
                  Circle &amp; contact details
                </h3>
                <span className="text-[12px] text-[#7B695B]">
                  Response within 1 business day
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pilot-utility-type" className={labelClass}>
                    Organization Type
                  </label>
                  <div className="relative">
                    <select
                      id="pilot-utility-type"
                      value={utilityType}
                      onChange={(e) => setUtilityType(e.target.value)}
                      className={`${inputClass} appearance-none pr-10 cursor-pointer`}
                    >
                      <option>State DISCOM / Utility</option>
                      <option>Industrial Park / SEZ</option>
                      <option>Solar / BESS Microgrid</option>
                      <option>EV Charging Network</option>
                    </select>
                    <ChevronDown
                      size={15}
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#7B695B]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="pilot-dt-scale" className={labelClass}>
                    Transformer Scale
                  </label>
                  <div className="relative">
                    <select
                      id="pilot-dt-scale"
                      value={dtCount}
                      onChange={(e) => setDtCount(e.target.value)}
                      className={`${inputClass} appearance-none pr-10 cursor-pointer`}
                    >
                      <option>50 – 100 DTs</option>
                      <option>100 – 500 DTs</option>
                      <option>500 – 2,500 DTs</option>
                      <option>2,500+ Circle Scale</option>
                    </select>
                    <ChevronDown
                      size={15}
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#7B695B]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pilot-org-name" className={labelClass}>
                    Utility / Company Name
                  </label>
                  <input
                    id="pilot-org-name"
                    type="text"
                    required
                    placeholder="e.g. PGVCL Rajkot Circle"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="pilot-email" className={labelClass}>
                    Official Email
                  </label>
                  <input
                    id="pilot-email"
                    type="email"
                    required
                    placeholder="ops@discom.in"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="pilot-notes" className={labelClass}>
                  Feeder &amp; Telemetry Notes <span className="font-normal normal-case tracking-normal text-[#9A8879]">(Optional)</span>
                </label>
                <textarea
                  id="pilot-notes"
                  rows={3}
                  placeholder="Share feeder voltage (11kV / 33kV) or SCADA / DTU protocol..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={`${inputClass} resize-none`}
                />
              </div>

              {error && (
                <div className="rounded-[10px] bg-[#FEE2E2] border border-[#FCA5A5] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  {error}
                </div>
              )}

              <div className="pt-1 space-y-2.5">
                <button
                  type="submit"
                  disabled={submitting}
                  className="gg-cta-primary w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#3B2114] hover:bg-[#523222] text-[#FCF9F4] py-3.5 px-6 text-[14.5px] font-semibold cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {submitting ? 'Submitting request...' : 'Start substation pilot'}
                  {!submitting && <ArrowRight size={15} className="gg-arrow" />}
                </button>
                <p className="flex items-center justify-center gap-1.5 text-[11.5px] text-[#7B695B]">
                  <Lock size={11} aria-hidden="true" />
                  <span>Encrypted in-browser before submission</span>
                </p>
              </div>
            </form>
          )}
        </div>
      </Reveal>
    </section>
  )
}
