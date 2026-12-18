'use client'

import { useState, useMemo, useEffect } from 'react'
import Link from 'next/link'
import { Lock } from 'lucide-react'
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
    <section id="roi-calculator" className="gg-wrap pt-20 pb-8">
      <div className="gg-roi p-8 sm:p-12 lg:p-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left: Heading & Sliders */}
        <div className="lg:col-span-7 space-y-6">
          <div className="space-y-2">
            <p className="text-[12px] uppercase tracking-[0.1em] font-semibold text-[#E3D5BF]">
              Financial Impact Estimator
            </p>
            <h2 className="t-h2 text-[var(--cream)]">
              Annual transformer savings
            </h2>
            <p className="text-sm text-[#E3D5BF] max-w-xl">
              Model CapEx &amp; SAIDI savings across your distribution circle using transformer count, failure rate, replacement cost, and peak summer ambient temperature.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2">
            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#E3D5BF]">
                <span>Transformers</span>
                <strong className="t-num text-[var(--cream)]">{transformers} DTs</strong>
              </div>
              <input
                type="range"
                min={25}
                max={2000}
                step={25}
                value={transformers}
                onChange={(e) => setTransformers(Number(e.target.value))}
                className="w-full accent-[var(--cream)] cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#E3D5BF]">
                <span>Annual failure rate</span>
                <strong className="t-num text-[var(--cream)]">{failureRate}%</strong>
              </div>
              <input
                type="range"
                min={3}
                max={25}
                step={1}
                value={failureRate}
                onChange={(e) => setFailureRate(Number(e.target.value))}
                className="w-full accent-[var(--cream)] cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#E3D5BF]">
                <span>Replacement cost</span>
                <strong className="t-num text-[var(--cream)]">₹{costPerFailureLakhs.toFixed(1)} L</strong>
              </div>
              <input
                type="range"
                min={4}
                max={25}
                step={0.5}
                value={costPerFailureLakhs}
                onChange={(e) => setCostPerFailureLakhs(Number(e.target.value))}
                className="w-full accent-[var(--cream)] cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#E3D5BF]">
                <span>Peak summer ambient</span>
                <strong className="t-num text-[var(--cream)]">{peakAmbientC}°C</strong>
              </div>
              <input
                type="range"
                min={34}
                max={50}
                step={1}
                value={peakAmbientC}
                onChange={(e) => setPeakAmbientC(Number(e.target.value))}
                className="w-full accent-[var(--cream)] cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Right: Hero Big Savings Number */}
        <div className="lg:col-span-5 lg:border-l lg:border-[#6B4630] lg:pl-10 space-y-5">
          <div>
            <p className="text-xs uppercase tracking-[0.08em] text-[#E3D5BF]">
              Estimated annual value
            </p>
            <div className="gg-big t-num mt-2">
              {formatInrCroresOrLakhs(metrics.annualSavingsLakhs)}
            </div>
            <p className="text-sm text-[#E3D5BF] mt-3 t-num">
              {metrics.preventedBurnouts} failures prevented a year · {metrics.outageHoursAvoided.toLocaleString()} hours of SAIDI saved ({metrics.reductionPct}% reduction)
            </p>
          </div>

          <Link
            href={isSignedIn ? '/india-intelligence' : `/login?next=${encodeURIComponent('/india-intelligence')}`}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-[var(--radius)] bg-[var(--cream)] text-[var(--brown)] hover:bg-[var(--sand)] text-sm font-semibold transition-colors"
          >
            {!isSignedIn && <Lock size={14} />}
            {isSignedIn ? 'Open India Grid AI →' : 'Sign In to Inspect Feeders →'}
          </Link>
        </div>
      </div>
    </section>
  )
}
