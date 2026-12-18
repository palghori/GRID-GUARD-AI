const envUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'

const isPagesHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'grid-guard-ai.pages.dev' ||
    window.location.hostname.endsWith('.grid-guard-ai.pages.dev'))

const rawUrl = isPagesHost ? '' : envUrl
export const API_BASE = rawUrl.replace(/\/api\/?$/, '').replace(/\/$/, '')
