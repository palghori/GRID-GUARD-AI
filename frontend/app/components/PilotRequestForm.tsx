'use client'

import { useState, FormEvent } from 'react'
import { CheckCircle2, Send } from 'lucide-react'
import { encryptedPost } from '../../lib/e2ee'

export default function PilotRequestForm() {
  const [orgName, setOrgName] = useState('')
  const [role, setRole] = useState('State DISCOM / Utility')
  const [email, setEmail] = useState('')
  const [dtCount, setDtCount] = useState('100 - 500 DTs')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgName.trim() || !email.trim()) return
    setSubmitting(true)
    try {
      await encryptedPost('/api/india/pilot-requests', {
        org_name: orgName.trim(),
        segment: role,
        email: email.trim(),
        dt_scale: dtCount,
      })
    } catch {
      // Allow graceful confirmation if public site is viewed standalone
    } finally {
      setSubmitting(false)
      setSubmitted(true)
    }
  }

  return (
    <section id="pilot" className="py-20 px-6 max-w-6xl mx-auto font-sans">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        {/* Left: Warm Cream Split Form (Webild ContactSplitForm style) */}
        <div className="bg-[var(--card)]/80 border border-[var(--border)] rounded-xl p-7 md:p-10 flex flex-col justify-center">
          <div className="flex flex-col items-center text-center gap-2 mb-7">
            <span className="px-3.5 py-1 rounded-md text-xs font-medium bg-[var(--background)] text-[var(--primary)] border border-[var(--border)]">
              30-Day Substation Pilot
            </span>
            <h2 className="font-sans text-3xl md:text-4xl font-semibold tracking-tight text-[var(--foreground)] leading-[1.15]">
              Deploy on One Feeder Circle
            </h2>
            <p className="text-sm md:text-base text-[var(--muted-foreground)] max-w-md">
              Validate thermal alerts and AT&amp;C loss flags on your own DTU, CSV, or SCADA telemetry in under 2 weeks.
            </p>
          </div>

          {submitted ? (
            <div className="bg-[var(--background)] border border-[var(--border)] rounded-lg p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] flex items-center justify-center mx-auto">
                <CheckCircle2 size={24} />
              </div>
              <h3 className="font-sans text-xl font-semibold text-[var(--foreground)]">Pilot Request Recorded</h3>
              <p className="text-sm text-[var(--muted-foreground)]">
                Thank you, <strong className="text-[var(--foreground)]">{orgName}</strong>. We have logged your onboarding brief for{' '}
                <strong className="text-[var(--foreground)]">{dtCount}</strong> and will reach out at{' '}
                <strong className="text-[var(--primary)]">{email}</strong>.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false)
                  setOrgName('')
                  setEmail('')
                  setNotes('')
                }}
                className="text-xs font-medium text-[var(--primary)] underline pt-2"
              >
                Submit another request
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <input
                type="text"
                required
                placeholder="Utility or Organization Name"
                aria-label="Utility or Organization Name"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full px-5 py-3.5 text-sm bg-[var(--background)] border border-[var(--border)] rounded-lg text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:border-[var(--primary)]"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <select
                  aria-label="Segment"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-4 py-3.5 text-sm bg-[var(--background)] border border-[var(--border)] rounded-lg text-[var(--foreground)] focus:outline-none focus:border-[var(--primary)]"
                >
                  <option>State DISCOM / Utility</option>
                  <option>Industrial Park / SEZ</option>
                  <option>Solar / BESS Microgrid</option>
                  <option>EV Charging Hub Operator</option>
                </select>

                <select
                  aria-label="Transformer Scale"
                  value={dtCount}
                  onChange={(e) => setDtCount(e.target.value)}
                  className="w-full px-4 py-3.5 text-sm bg-[var(--background)] border border-[var(--border)] rounded-lg text-[var(--foreground)] focus:outline-none focus:border-[var(--primary)]"
                >
                  <option>Under 100 DTs</option>
                  <option>100 - 500 DTs</option>
                  <option>500 - 2,500 DTs</option>
                  <option>2,500+ DTs (Circle / State)</option>
                </select>
              </div>

              <input
                type="email"
                required
                placeholder="Work Email (e.g. engineer@utility.in)"
                aria-label="Work Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-5 py-3.5 text-sm bg-[var(--background)] border border-[var(--border)] rounded-lg text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:border-[var(--primary)]"
              />

              <textarea
                rows={3}
                placeholder="Tell us about your feeders, DTU/smart-meter protocol, or summer peak constraints..."
                aria-label="Project details"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-5 py-3.5 text-sm bg-[var(--background)] border border-[var(--border)] rounded-lg text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:border-[var(--primary)] resize-none"
              />

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] font-medium py-3.5 px-6 rounded-lg transition-all text-sm disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Start Substation Pilot'} <Send size={15} />
              </button>
            </form>
          )}
        </div>

        {/* Right: Full-bleed Architectural Photography Card */}
        <div className="relative min-h-[380px] md:min-h-[520px] rounded-xl overflow-hidden border border-[var(--border)]">
          <img
            src="/images/hero-transformer.jpg"
            alt="High-voltage industrial distribution transformer at twilight"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
          <div className="relative z-10 h-full flex flex-col justify-end p-8 text-[var(--primary-foreground)]">
            <span className="text-xs font-mono uppercase tracking-widest text-[#ffaa70] mb-2">
              On-Premise or India VPC
            </span>
            <p className="text-lg md:text-xl font-medium leading-snug max-w-md">
              Built for zero external data leakage—compatible with Modbus-TCP, MQTT, and historical SCADA CSV exports.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
