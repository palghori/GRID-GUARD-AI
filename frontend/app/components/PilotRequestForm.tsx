'use client'

import { useState, FormEvent } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { Reveal } from './MotionPrimitives'
import { encryptedPost } from '../../lib/e2ee'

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
      <Reveal className="bg-[var(--ivory)] border border-[var(--sand)] rounded-[var(--radius)] p-8 sm:p-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-3">
          <p className="t-label">30-day substation pilot</p>
          <h2 className="t-h2 text-[var(--espresso)]">Deploy on one feeder circle</h2>
          <p className="t-body text-[var(--mocha)] max-w-md">
            Validate thermal alerts and AT&amp;C loss flags on your own telemetry in under two weeks. On-premise or India VPC.
          </p>
        </div>

        <div className="lg:col-span-6">
          {submitted ? (
            <div className="bg-[var(--cream)] border border-[var(--sand)] rounded-[var(--radius)] p-7 text-center space-y-3">
              <div className="w-10 h-10 rounded-[var(--radius)] bg-[var(--bronze)] text-[var(--espresso)] flex items-center justify-center mx-auto">
                <CheckCircle2 size={20} />
              </div>
              <h3 className="t-h3 text-[var(--espresso)]">Pilot request logged</h3>
              <p className="t-small text-[var(--mocha)]">
                Onboarding details for <strong>{orgName}</strong> ({dtCount}) sent to <strong>{email}</strong>.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false)
                  setOrgName('')
                  setEmail('')
                  setNotes('')
                }}
                className="text-xs font-semibold text-[var(--walnut)] underline pt-1 cursor-pointer"
              >
                Submit another request
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={utilityType}
                  onChange={(e) => setUtilityType(e.target.value)}
                  className="w-full px-3.5 py-3 text-sm bg-[var(--cream)] border border-[var(--sand)] rounded-[var(--radius)] text-[var(--espresso)] focus:outline-none focus:border-[var(--bronze)]"
                >
                  <option>State DISCOM / Utility</option>
                  <option>Industrial Park / SEZ</option>
                  <option>Solar / BESS Microgrid</option>
                  <option>EV Charging Network</option>
                </select>
                <select
                  value={dtCount}
                  onChange={(e) => setDtCount(e.target.value)}
                  className="w-full px-3.5 py-3 text-sm bg-[var(--cream)] border border-[var(--sand)] rounded-[var(--radius)] text-[var(--espresso)] focus:outline-none focus:border-[var(--bronze)]"
                >
                  <option>50 – 100 DTs</option>
                  <option>100 – 500 DTs</option>
                  <option>500 – 2,500 DTs</option>
                  <option>2,500+ Circle Scale</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Utility or company name"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full px-3.5 py-3 text-sm bg-[var(--cream)] border border-[var(--sand)] rounded-[var(--radius)] text-[var(--espresso)] placeholder:text-[var(--cocoa)] focus:outline-none focus:border-[var(--bronze)]"
                />
                <input
                  type="email"
                  required
                  placeholder="Official email (e.g. ops@discom.in)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-3 text-sm bg-[var(--cream)] border border-[var(--sand)] rounded-[var(--radius)] text-[var(--espresso)] placeholder:text-[var(--cocoa)] focus:outline-none focus:border-[var(--bronze)]"
                />
              </div>

              <textarea
                rows={2}
                placeholder="Share feeder voltage (11kV/33kV) or SCADA/DTU protocol..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[var(--cream)] border border-[var(--sand)] rounded-[var(--radius)] text-[var(--espresso)] placeholder:text-[var(--cocoa)] focus:outline-none focus:border-[var(--bronze)] resize-none"
              />

              {error && <p className="text-xs text-[var(--red)]">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full gg-btn gg-btn-solid gg-cta-primary disabled:opacity-50"
              >
                {submitting ? 'Submitting encrypted request...' : 'Start substation pilot'}
              </button>
            </form>
          )}
        </div>
      </Reveal>
    </section>
  )
}
