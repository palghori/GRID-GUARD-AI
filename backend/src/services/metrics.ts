import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';

const SECRET_KEYS = /password|secret|token|authorization|cookie|device_key|api_key|database_url/i;
const MAX_LATENCY_SAMPLES = 500;

interface MetricsState {
  started_at: string;
  requests_total: number;
  status_2xx: number;
  status_4xx: number;
  status_5xx: number;
  rate_limited_429: number;
  latencies_ms: number[];
}

const state: MetricsState = {
  started_at: new Date().toISOString(),
  requests_total: 0,
  status_2xx: 0,
  status_4xx: 0,
  status_5xx: 0,
  rate_limited_429: 0,
  latencies_ms: [],
};

export function redactSecrets(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input
      .replace(/(postgres(?:ql)?:\/\/[^:]+:)[^@]+(@)/gi, '$1[REDACTED]$2')
      .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
      .replace(/(ggd_)[A-Za-z0-9_-]+/g, '$1[REDACTED]')
      .replace(/(re_)[A-Za-z0-9_-]+/g, '$1[REDACTED]');
  }
  if (Array.isArray(input)) {
    return input.map(redactSecrets);
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = SECRET_KEYS.test(k) ? '[REDACTED]' : redactSecrets(v);
    }
    return out;
  }
  return input;
}

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = String(req.headers['x-request-id'] || '').trim();
  const requestId = incoming && incoming.length <= 80 ? incoming : `req-${crypto.randomBytes(6).toString('hex')}`;
  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

export function recordHttpMetrics(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Math.max(0, Date.now() - start);
    state.requests_total += 1;
    if (res.statusCode >= 500) state.status_5xx += 1;
    else if (res.statusCode === 429) {
      state.status_4xx += 1;
      state.rate_limited_429 += 1;
    } else if (res.statusCode >= 400) state.status_4xx += 1;
    else if (res.statusCode >= 200) state.status_2xx += 1;

    state.latencies_ms.push(duration);
    if (state.latencies_ms.length > MAX_LATENCY_SAMPLES) {
      state.latencies_ms.shift();
    }
  });
  next();
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function getMetricsSnapshot() {
  const sorted = [...state.latencies_ms].sort((a, b) => a - b);
  return {
    started_at: state.started_at,
    uptime_seconds: Math.floor(process.uptime()),
    requests_total: state.requests_total,
    status_2xx: state.status_2xx,
    status_4xx: state.status_4xx,
    status_5xx: state.status_5xx,
    rate_limited_429: state.rate_limited_429,
    latency_ms: {
      samples: sorted.length,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
      p99: percentile(sorted, 99),
    },
    memory_rss_mb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
  };
}

export function hasValidMetricsToken(authHeader: string | undefined): boolean {
  const configured = process.env.METRICS_TOKEN?.trim();
  if (!configured || !authHeader) return false;
  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) return false;
  const supplied = authHeader.slice(prefix.length).trim();
  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resetMetricsForTest(): void {
  state.requests_total = 0;
  state.status_2xx = 0;
  state.status_4xx = 0;
  state.status_5xx = 0;
  state.rate_limited_429 = 0;
  state.latencies_ms = [];
}
