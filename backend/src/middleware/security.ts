import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

// ─── Application-Layer E2EE (ECDH P-256 + HKDF-SHA256 + AES-256-GCM) ─────────
const keyId = `gg-ecdh-${crypto.randomBytes(6).toString('hex')}`;
const serverKeyPair = crypto.generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
});
const serverPublicJwk = serverKeyPair.publicKey.export({ format: 'jwk' });

export function getE2eePublicKeyInfo() {
  return {
    keyId,
    algorithm: 'ECDH-P256-HKDF-SHA256-AES-256-GCM',
    publicJwk: serverPublicJwk,
  };
}

export function decryptEncryptedBody(req: Request, res: Response, next: NextFunction) {
  if (req.headers['x-gg-encrypted'] !== '1') {
    return next();
  }

  try {
    const { keyId: reqKeyId, clientPublicJwk, iv, ciphertext } = req.body || {};
    if (!reqKeyId || reqKeyId !== keyId || !clientPublicJwk || !iv || !ciphertext) {
      return res.status(400).json({ error: 'Invalid or stale encrypted envelope. Refresh public key.' });
    }

    const clientPubKey = crypto.createPublicKey({ key: clientPublicJwk, format: 'jwk' });
    const sharedSecret = crypto.diffieHellman({
      privateKey: serverKeyPair.privateKey,
      publicKey: clientPubKey,
    });

    const aesKey = crypto.hkdfSync(
      'sha256',
      sharedSecret,
      Buffer.from(keyId, 'utf8'),
      Buffer.from('gridguard-e2ee-v1', 'utf8'),
      32
    );

    const ivBuf = Buffer.from(iv, 'base64');
    const rawCipher = Buffer.from(ciphertext, 'base64');
    if (ivBuf.length !== 12 || rawCipher.length < 17) {
      return res.status(400).json({ error: 'Malformed AES-GCM payload.' });
    }

    // WebCrypto AES-GCM appends the 16-byte auth tag to the end of ciphertext
    const encData = rawCipher.subarray(0, rawCipher.length - 16);
    const authTag = rawCipher.subarray(rawCipher.length - 16);

    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(aesKey), ivBuf);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(encData), decipher.final()]).toString('utf8');

    req.body = JSON.parse(plaintext);
    (req as any).isE2eeVerified = true;
    return next();
  } catch {
    return res.status(400).json({ error: 'Encrypted payload integrity verification failed.' });
  }
}

// ─── Cookie & CSRF Helpers ───────────────────────────────────────────────────
export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function isAllowedOrigin(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (!origin) return true;
  const normalized = origin.replace(/\/$/, '');
  if (allowedOrigins.includes(normalized)) return true;
  if (/^https:\/\/([a-z0-9-]+\.)?grid-guard-ai\.pages\.dev$/i.test(normalized)) return true;
  return false;
}

export function enforceCsrfOrigin(allowedOrigins: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return next();
    }
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin, allowedOrigins)) {
      return res.status(403).json({ error: 'Cross-origin mutation rejected by CSRF policy.' });
    }
    return next();
  };
}

// ─── Sliding-Window Rate Limiter ─────────────────────────────────────────────
export function createRateLimiter(opts: { windowMs: number; max: number; message: string }) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const windowStart = now - opts.windowMs;
    const recent = (hits.get(key) || []).filter((t) => t > windowStart);

    if (recent.length >= opts.max) {
      res.setHeader('Retry-After', String(Math.ceil(opts.windowMs / 1000)));
      return res.status(429).json({ error: opts.message });
    }

    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) {
      hits.clear();
    }
    return next();
  };
}
