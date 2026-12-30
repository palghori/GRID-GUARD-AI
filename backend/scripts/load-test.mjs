#!/usr/bin/env node
/**
 * Zero-dependency HTTP load-test harness for GridGuard AI endpoints.
 * Usage:
 *   TARGET_URL=https://grid-guard-ai-4pgm.onrender.com/api/health \
 *   LOAD_REQUESTS=100 LOAD_CONCURRENCY=10 node backend/scripts/load-test.mjs
 */
const targetUrl = process.env.TARGET_URL || 'http://127.0.0.1:4000/api/health';
const totalRequests = Math.max(1, Number(process.env.LOAD_REQUESTS || 100));
const concurrency = Math.max(1, Number(process.env.LOAD_CONCURRENCY || 10));

const latencies = [];
let ok = 0;
let failed = 0;
let rateLimited = 0;
let cursor = 0;

const startedAt = Date.now();

async function worker() {
  while (true) {
    const idx = cursor++;
    if (idx >= totalRequests) break;
    const t0 = Date.now();
    try {
      const res = await fetch(targetUrl, {
        headers: process.env.LOAD_AUTH_HEADER ? { Authorization: process.env.LOAD_AUTH_HEADER } : undefined,
      });
      latencies.push(Date.now() - t0);
      if (res.status === 429) rateLimited += 1;
      else if (res.ok) ok += 1;
      else failed += 1;
      await res.arrayBuffer();
    } catch {
      latencies.push(Date.now() - t0);
      failed += 1;
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const durationMs = Math.max(1, Date.now() - startedAt);
latencies.sort((a, b) => a - b);
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.max(0, Math.ceil((p / 100) * latencies.length) - 1))] || 0;

const report = {
  target_url: targetUrl,
  requests: totalRequests,
  concurrency,
  ok,
  rate_limited_429: rateLimited,
  failed,
  duration_ms: durationMs,
  rps: Number(((totalRequests * 1000) / durationMs).toFixed(2)),
  latency_ms: { p50: pct(50), p95: pct(95), p99: pct(99), max: latencies[latencies.length - 1] || 0 },
};
console.log(JSON.stringify(report, null, 2));
if (failed > 0) process.exit(1);
