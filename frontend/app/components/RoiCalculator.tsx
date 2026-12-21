'use client'

import { useState, useMemo, useEffect } from 'react'
import Link from 'next/link'
import { Lock } from 'lucide-react'
import { Reveal } from './MotionPrimitives'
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
    <section id="roi-calculator" className="gg-wrap py-20">
      <Reveal className="bg-[#FCF9F4] border border-[#DFD2C3] rounded-[18px] shadow-[0_14px_40px_rgba(59,33,20,0.08)] p-8 sm:p-12 lg:p-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left: Heading & Sliders */}
        <div className="lg:col-span-7 space-y-6">
          <div className="space-y-2">
            <p className="text-[12px] uppercase tracking-[0.12em] font-semibold text-[#C2501B]">
              Financial Impact Estimator
            </p>
            <h2 className="t-h2 text-[#3B2114]">
              Annual transformer savings
            </h2>
            <p className="text-sm text-[#6D5748] max-w-xl">
              Illustrative CapEx &amp; SAIDI savings estimate across your distribution circle using transformer count, failure rate, replacement cost, and peak summer ambient temperature.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2">
            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#6D5748]">
                <span>Transformers</span>
                <strong className="t-num text-[#3B2114]">{transformers} DTs</strong>
              </div>
              <input
                type="range"
                min={25}
                max={2000}
                step={25}
                value={transformers}
                onChange={(e) => setTransformers(Number(e.target.value))}
                className="w-full accent-[#D4581F] cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#6D5748]">
                <span>Annual failure rate</span>
                <strong className="t-num text-[#3B2114]">{failureRate}%</strong>
              </div>
              <input
                type="range"
                min={3}
                max={25}
                step={1}
                value={failureRate}
                onChange={(e) => setFailureRate(Number(e.target.value))}
                className="w-full accent-[#D4581F] cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#6D5748]">
                <span>Replacement cost</span>
                <strong className="t-num text-[#3B2114]">₹{costPerFailureLakhs.toFixed(1)} L</strong>
              </div>
              <input
                type="range"
                min={4}
                max={25}
                step={0.5}
                value={costPerFailureLakhs}
                onChange={(e) => setCostPerFailureLakhs(Number(e.target.value))}
                className="w-full accent-[#D4581F] cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs text-[#6D5748]">
                <span>Peak summer ambient</span>
                <strong className="t-num text-[#3B2114]">{peakAmbientC}°C</strong>
              </div>
              <input
                type="range"
                min={34}
                max={50}
                step={1}
                value={peakAmbientC}
                onChange={(e) => setPeakAmbientC(Number(e.target.value))}
                className="w-full accent-[#D4581F] cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Right: Hero Big Savings Number */}
        <div className="lg:col-span-5 lg:border-l lg:border-[#E4D9C9] lg:pl-10 space-y-5">
          <div>
            <p className="text-xs uppercase tracking-[0.1em] text-[#7B4B2A] font-semibold">
              Estimated annual value
            </p>
            <div className="font-[family-name:var(--font-heading)] text-[48px] sm:text-[56px] leading-none text-[#3B2114] t-num mt-2">
              {formatInrCroresOrLakhs(metrics.annualSavingsLakhs)}
            </div>
            <p className="text-sm text-[#6D5748] mt-3 t-num">
              {metrics.preventedBurnouts} failures prevented a year · {metrics.outageHoursAvoided.toLocaleString()} hours of SAIDI saved ({metrics.reductionPct}% reduction — illustrative assumption)
            </p>
          </div>

          <Link
            href={isSignedIn ? '/india-intelligence' : `/login?next=${encodeURIComponent('/india-intelligence')}`}
            className="gg-cta-primary inline-flex items-center gap-2 rounded-full bg-[#4B2818] hover:bg-[#361B0F] text-[#FCF9F4] px-6 py-3 text-sm font-semibold no-underline"
          >
            {!isSignedIn && <Lock size={14} />}
            {isSignedIn ? 'Open India Grid AI →' : 'Sign In to Inspect Feeders →'}
          </Link>
        </div>
      </Reveal>
    </section>
  )
}
