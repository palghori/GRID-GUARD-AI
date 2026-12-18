import { API_BASE } from './api'

type ServerPublicKeyInfo = {
  keyId: string
  algorithm: string
  publicJwk: JsonWebKey
}

let cachedServerKey: ServerPublicKeyInfo | null = null

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs = 55_000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

async function fetchServerKey(forceRefresh = false): Promise<ServerPublicKeyInfo> {
  if (cachedServerKey && !forceRefresh) {
    return cachedServerKey
  }
  const res = await fetchWithTimeout(`${API_BASE}/api/security/public-key`, {
    credentials: 'include',
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error('Unable to fetch server E2EE public key')
  }
  cachedServerKey = (await res.json()) as ServerPublicKeyInfo
  return cachedServerKey
}

async function encryptPayload(payload: unknown, serverKey: ServerPublicKeyInfo) {
  const clientPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )

  const serverPub = await window.crypto.subtle.importKey(
    'jwk',
    serverKey.publicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )

  const sharedBits = await window.crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverPub },
    clientPair.privateKey,
    256
  )

  const hkdfKey = await window.crypto.subtle.importKey(
    'raw',
    sharedBits,
    'HKDF',
    false,
    ['deriveKey']
  )

  const enc = new TextEncoder()
  const aesKey = await window.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode(serverKey.keyId),
      info: enc.encode('gridguard-e2ee-v1'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  )

  const iv = window.crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    enc.encode(JSON.stringify(payload))
  )

  const clientPublicJwk = await window.crypto.subtle.exportKey('jwk', clientPair.publicKey)

  return {
    keyId: serverKey.keyId,
    clientPublicJwk,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  }
}

/**
 * Sends an end-to-end AES-256-GCM encrypted JSON request to the backend
 * using ECDH P-256 + HKDF-SHA256 key agreement. Automatically includes
 * HttpOnly session cookies and retries once if the server key rotated.
 */
export async function encryptedPost(path: string, body: unknown): Promise<Response> {
  const send = async (forceRefresh: boolean) => {
    if (typeof window === 'undefined' || !window.crypto?.subtle) {
      return fetchWithTimeout(`${API_BASE}${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    }

    const serverKey = await fetchServerKey(forceRefresh)
    const envelope = await encryptPayload(body, serverKey)

    return fetchWithTimeout(`${API_BASE}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-GG-Encrypted': '1',
      },
      body: JSON.stringify(envelope),
    })
  }

  let res = await send(false)
  if (res.status === 502 || res.status === 503) {
    // Wait briefly if Render Free Tier is finishing cold boot, then retry once
    await new Promise((resolve) => setTimeout(resolve, 4000))
    cachedServerKey = null
    res = await send(true)
  } else if (res.status === 400) {
    // Retry once with refreshed server key in case backend restarted
    cachedServerKey = null
    return send(true)
  }
  return res
}
