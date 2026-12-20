'use client'

import { useEffect, useRef, useState } from 'react'

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Progressive enhancement flag: attaches `data-gg-motion="ready"` to the
 * scoped container only when IntersectionObserver is available and reduced
 * motion is not requested. Without it, all `.gg-reveal` content stays visible.
 */
export function useProgressiveMotion(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof window === 'undefined' || !('IntersectionObserver' in window) || prefersReducedMotion()) {
      el.removeAttribute('data-gg-motion')
      return
    }
    el.setAttribute('data-gg-motion', 'ready')
    return () => {
      el.removeAttribute('data-gg-motion')
    }
  }, [ref])
}

/**
 * Passive scroll state helper used solely to toggle `.gg-nav-scrolled`
 * on the landing page pill navbar once scrolled past `threshold` px.
 */
export function useScrolled(threshold = 40): boolean {
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    let ticking = false
    const update = () => {
      setScrolled(window.scrollY > threshold)
      ticking = false
    }
    const onScroll = () => {
      if (!ticking) {
        ticking = true
        window.requestAnimationFrame(update)
      }
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [threshold])

  return scrolled
}

/**
 * Ultra-thin 2px scroll progress hairline fixed to the top edge of `/`.
 * Uses passive scroll listener + throttled requestAnimationFrame updating
 * GPU-only `transform: scaleX(...)` without affecting layout.
 */
export function ScrollProgressBar() {
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const bar = barRef.current
    if (!bar || typeof window === 'undefined' || prefersReducedMotion()) return

    let ticking = false
    const update = () => {
      const doc = document.documentElement
      const scrollable = Math.max(1, doc.scrollHeight - window.innerHeight)
      const progress = Math.min(1, Math.max(0, window.scrollY / scrollable))
      bar.style.transform = `scaleX(${progress})`
      ticking = false
    }
    const onScroll = () => {
      if (!ticking) {
        ticking = true
        window.requestAnimationFrame(update)
      }
    }

    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      className="gg-scroll-progress"
      style={{ transform: 'scaleX(0)' }}
    />
  )
}

type RevealProps = {
  children: React.ReactNode
  delay?: number
  direction?: 'up' | 'left' | 'none'
  className?: string
  hairline?: boolean
}

/**
 * Minimal once-only scroll reveal powered by native IntersectionObserver.
 * Content remains visible if JS fails or IntersectionObserver is unavailable.
 */
export function Reveal({
  children,
  delay = 0,
  direction = 'up',
  className = '',
  hairline = false,
}: RevealProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window) ||
      prefersReducedMotion()
    ) {
      setVisible(true)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true)
            observer.unobserve(entry.target)
          }
        }
      },
      {
        threshold: 0.15,
        rootMargin: '0px 0px -8% 0px',
      }
    )

    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const classes = [
    'gg-reveal',
    hairline ? 'gg-hairline-reveal' : '',
    visible ? 'is-visible' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={ref}
      className={classes}
      data-dir={direction}
      style={{ '--reveal-delay': `${delay}ms` } as React.CSSProperties}
    >
      {children}
    </div>
  )
}
