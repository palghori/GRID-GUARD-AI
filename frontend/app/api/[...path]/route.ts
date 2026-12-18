import { NextRequest } from 'next/server'

export const runtime = 'edge'

const UPSTREAM = (process.env.BACKEND_ORIGIN || 'https://gridguard-api.palghori1.workers.dev').replace(/\/$/, '')

async function proxyRequest(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params
  const incomingUrl = new URL(request.url)
  const targetUrl = `${UPSTREAM}/api/${path.join('/')}${incomingUrl.search}`

  const forwardHeaders = new Headers()
  for (const key of ['content-type', 'authorization', 'cookie', 'x-gg-encrypted', 'origin', 'user-agent']) {
    const val = request.headers.get(key)
    if (val) forwardHeaders.set(key, val)
  }
  forwardHeaders.set('x-forwarded-proto', incomingUrl.protocol.replace(':', ''))
  forwardHeaders.set('x-forwarded-host', incomingUrl.host)

  const hasBody = !['GET', 'HEAD'].includes(request.method)
  const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined

  const upstreamRes = await fetch(targetUrl, {
    method: request.method,
    headers: forwardHeaders,
    body: bodyBuffer,
    redirect: 'manual',
  })

  const responseHeaders = new Headers()
  const contentType = upstreamRes.headers.get('content-type')
  if (contentType) responseHeaders.set('content-type', contentType)
  responseHeaders.set('cache-control', 'no-store')

  // Rewrite cross-site SameSite=None cookie to first-party SameSite=Lax on Pages origin
  const setCookie = upstreamRes.headers.get('set-cookie')
  if (setCookie) {
    const firstPartyCookie = setCookie.replace(/SameSite=None/gi, 'SameSite=Lax')
    responseHeaders.set('set-cookie', firstPartyCookie)
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    headers: responseHeaders,
  })
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context)
}
export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context)
}
export async function PUT(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context)
}
export async function PATCH(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context)
}
export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context)
}
export async function OPTIONS(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context)
}
