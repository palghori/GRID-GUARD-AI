'use client'

import { useState, useMemo, useEffect } from 'react'
import Link from 'next/link'
import { IndianRupee, ShieldCheck, Flame, ArrowRight, Clock, Lock } from 'lucide-react'
import { fetchCurrentSession, subscribeToSessionSync } from '../../lib/authClient'

function formatInrCroresOrLakhs(lakhs: number): string {
  if (lakhs >= 100) {
    return `₹${(lakhs / 100).toFixed(2)} Cr`
  }
  return `₹${lakhs.toFixed(1)} L`
}

export default function RoiCalculator() {
  const [transformers, setTransformers] = useState(250)
  const [failureRate, setFailureRate] = useState(12)
  const [costPerFailureLakhs, setCostPerFailureLakhs] = useState(9.5)
  const [peakAmbientC, setPeakAmbientC] = useState(45)
  const [isSignedIn, setIsSignedIn] = useState(false)

  useEffect(() => {
    fetchCurrentSession().then((s) => setIsSignedIn(Boolean(s?.user)))
    return subscribeToSessionSync((ev) => setIsSignedIn(ev.type === 'SIGNED_IN' && Boolean(ev.user)))
  }, [])

  const metrics = useMemo(() => {
    const annualFailures = (transformers * failureRate) / 100
    const heatFactor = peakAmbientC >= 44 ? 0.56 : peakAmbientC >= 40 ? 0.5 : 0.45
    const preventedBurnouts = Math.max(1, Math.round(annualFailures * heatFactor))
    const annualSavingsLakhs = preventedBurnouts * costPerFailureLakhs
    const outageHoursAvoided = preventedBurnouts * 14

    return {
      annualFailures: annualFailures.toFixed(1),
      preventedBurnouts,
      annualSavingsLakhs,
      outageHoursAvoided,
      reductionPct: Math.round(heatFactor * 100),
    }
  }, [transformers, failureRate, costPerFailureLakhs, peakAmbientC])

  return (
    <section id="roi-calculator" className="py-20 px-6 max-w-6xl mx-auto font-sans">
      <div className="flex flex-col items-center text-center gap-3 mb-12">
        <span className="px-3.5 py-1 rounded-lg text-xs font-medium tracking-wide bg-[var(--card)] text-[var(--primary)] border border-[var(--border)]">
          Financial Impact Estimator
        </span>
        <h2 className="font-sans text-3xl md:text-5xl font-semibold tracking-tight text-[var(--foreground)] max-w-3xl leading-[1.12]">
          Calculate Your Annual Transformer Savings
        </h2>
        <p className="text-[var(--muted-foreground)] text-base md:text-lg max-w-2xl leading-relaxed">
          Model how early thermal and phase-unbalance intervention reduces Distribution Transformer burnouts across your circle or industrial park.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Controls Card */}
        <div className="lg:col-span-7 bg-[var(--card)]/75 border border-[var(--border)] rounded-xl p-6 md:p-9 flex flex-col justify-between gap-7">
          <div className="space-y-6">
            <div>
              <div className="flex justify-between items-center mb-2">
                <label htmlFor="dt-count" className="text-sm font-medium text-[var(--foreground)]">
                  Monitored Distribution Transformers (11kV / 33kV)
                </label>
                <span className="text-xs font-mono font-semibold text-[var(--primary-foreground)] bg-[var(--primary)] px-3 py-1 rounded-lg">
                  {transformers.toLocaleString('en-IN')} DTs
                </span>
              </div>
              <input
                id="dt-count"
                type="range"
                min={25}
                max={2500}
                step={25}
                value={transformers}
                onChange={(e) => setTransformers(Number(e.target.value))}
                className="w-full accent-[var(--primary)] cursor-pointer"
              />
              <div className="flex justify-between text-xs text-[var(--muted-foreground)] mt-1 font-mono">
                <span>25 (Industrial Park)</span>
                <span>2,500 (DISCOM Circle)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label htmlFor="failure-rate" className="text-sm font-medium text-[var(--foreground)]">
                  Current Annual DT Failure Rate
                </label>
                <span className="text-xs font-mono font-semibold text-[var(--primary-foreground)] bg-[var(--primary)] px-3 py-1 rounded-lg">
                  {failureRate}% / yr
                </span>
              </div>
              <input
                id="failure-rate"
                type="range"
                min={2}
                max={20}
                step={1}
                value={failureRate}
                onChange={(e) => setFailureRate(Number(e.target.value))}
                className="w-full accent-[var(--primary)] cursor-pointer"
              />
              <div className="flex justify-between text-xs text-[var(--muted-foreground)] mt-1 font-mono">
                <span>2% (Urban / Modern)</span>
                <span>20% (High-Stress Rural)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label htmlFor="failure-cost" className="text-sm font-medium text-[var(--foreground)]">
                  Avg. Replacement + Downtime Cost per Failure
                </label>
                <span className="text-xs font-mono font-semibold text-[var(--primary-foreground)] bg-[var(--primary)] px-3 py-1 rounded-lg">
                  ₹{costPerFailureLakhs.toFixed(1)} Lakhs
                </span>
              </div>
              <input
                id="failure-cost"
                type="range"
                min={4}
                max={25}
                step={0.5}
                value={costPerFailureLakhs}
                onChange={(e) => setCostPerFailureLakhs(Number(e.target.value))}
                className="w-full accent-[var(--primary)] cursor-pointer"
              />
              <div className="flex justify-between text-xs text-[var(--muted-foreground)] mt-1 font-mono">
                <span>₹4.0 L (100 kVA)</span>
                <span>₹25.0 L (1 MVA+ / Industrial)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-2">
                <label htmlFor="ambient-temp" className="text-sm font-medium text-[var(--foreground)]">
                  Peak Summer Ambient Temperature
                </label>
                <span className="text-xs font-mono font-semibold text-[var(--primary-foreground)] bg-[var(--primary)] px-3 py-1 rounded-lg">
                  {peakAmbientC}°C
                </span>
              </div>
              <input
                id="ambient-temp"
                type="range"
                min={34}
                max={49}
                step={1}
                value={peakAmbientC}
                onChange={(e) => setPeakAmbientC(Number(e.target.value))}
                className="w-full accent-[var(--primary)] cursor-pointer"
              />
              <div className="flex justify-between text-xs text-[var(--muted-foreground)] mt-1 font-mono">
                <span>34°C (Moderate)</span>
                <span>49°C (Severe Heatwave)</span>
              </div>
            </div>
          </div>

          <p className="text-xs text-[var(--muted-foreground)] border-t border-[var(--border)] pt-4">
            * Planning estimate assuming {metrics.reductionPct}% preventable thermal/unbalance failures when 48–72h early warnings trigger surgical phase balancing.
          </p>
        </div>

        {/* Output Card — Deep Burgundy Editorial Contrast */}
        <div className="lg:col-span-5 rounded-xl p-7 md:p-9 bg-[var(--primary)] text-[var(--primary-foreground)] flex flex-col justify-between gap-6 shadow-xl">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-widest text-[#e7cfc8]">
              <IndianRupee size={13} /> Estimated Annual Value
            </div>
            <div className="font-sans text-4xl md:text-5xl font-bold tracking-tight text-white mt-2 mb-1">
              {formatInrCroresOrLakhs(metrics.annualSavingsLakhs)}
            </div>
            <div className="text-sm text-[#dfd2ce]">
              Projected annual CapEx &amp; outage cost avoided
            </div>

            <div className="grid grid-cols-2 gap-3.5 mt-7">
              <div className="p-4 rounded-lg bg-[var(--primary-hover)] border border-[var(--primary-deep)]">
                <div className="flex items-center gap-1.5 text-[#f2c6a0] text-[11px] font-mono mb-1">
                  <ShieldCheck size={13} /> PREVENTED
                </div>
                <div className="font-sans text-2xl font-bold text-white">
                  {metrics.preventedBurnouts} <span className="text-xs font-normal text-[#cbb8b3]">/ yr</span>
                </div>
                <div className="text-[11px] text-[#baa6a0] mt-0.5">
                  Out of ~{metrics.annualFailures} baseline
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[var(--primary-hover)] border border-[var(--primary-deep)]">
                <div className="flex items-center gap-1.5 text-[#bfe0ea] text-[11px] font-mono mb-1">
                  <Clock size={13} /> HOURS SAVED
                </div>
                <div className="font-sans text-2xl font-bold text-white">
                  {metrics.outageHoursAvoided.toLocaleString('en-IN')} <span className="text-xs font-normal text-[#cbb8b3]">hrs</span>
                </div>
                <div className="text-[11px] text-[#baa6a0] mt-0.5">
                  Direct SAIDI improvement
                </div>
              </div>
            </div>

            <div className="mt-4 p-4 rounded-lg bg-[var(--primary-hover)]/80 border border-[var(--primary-deep)] flex items-start gap-3">
              <Flame size={17} className="text-[#ffaa70] shrink-0 mt-0.5" />
              <p className="text-xs text-[#e7dad6] leading-relaxed">
                At <strong className="text-white">{peakAmbientC}°C</strong> ambient peak, winding insulation ages exponentially. Early phase balancing keeps feeders online without blackouts.
              </p>
            </div>
          </div>

          <Link
            href={isSignedIn ? '/india-intelligence' : '/login?next=%2Findia-intelligence'}
            className="w-full inline-flex items-center justify-center gap-2 bg-[var(--background)] hover:bg-white text-[var(--foreground)] font-semibold py-3.5 px-6 rounded-lg transition-all text-sm"
          >
            {!isSignedIn && <Lock size={14} className="text-[var(--primary)]" />}
            {isSignedIn ? 'Inspect Live India Grid AI' : 'Sign In to Inspect India Grid AI'} <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </section>
  )
}
