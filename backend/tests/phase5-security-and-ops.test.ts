import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import Database from 'better-sqlite3';

import { createRateLimiter } from '../src/middleware/security';
import {
  attachRequestId,
  getMetricsSnapshot,
  hasValidMetricsToken,
  recordHttpMetrics,
  redactSecrets,
  resetMetricsForTest,
} from '../src/services/metrics';

test('redactSecrets scrubs DB passwords, bearer tokens, device keys, and secret fields', () => {
  const input = {
    DATABASE_URL: 'postgresql://postgres:SuperSecretPass@aws-0-ap-south-1.pooler.supabase.com:5432/postgres',
    authorization: 'Bearer abc123secret',
    note: 'Error connecting to postgresql://user:pass99@db.local/app with ggd_mydevicekey123 and re_myresendkey999',
    password: 'plain-password',
    safeField: 'DT-101',
  };
  const redacted = redactSecrets(input) as Record<string, any>;
  assert.equal(redacted.DATABASE_URL, '[REDACTED]');
  assert.equal(redacted.authorization, '[REDACTED]');
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.safeField, 'DT-101');
  assert.equal(redacted.note.includes('pass99'), false);
  assert.equal(redacted.note.includes('mydevicekey123'), false);
  assert.equal(redacted.note.includes('myresendkey999'), false);
});

test('hasValidMetricsToken enforces timing-safe bearer matching', () => {
  const prev = process.env.METRICS_TOKEN;
  try {
    delete process.env.METRICS_TOKEN;
    assert.equal(hasValidMetricsToken('Bearer anything'), false);

    process.env.METRICS_TOKEN = 'metrics-secret-token-xyz';
    assert.equal(hasValidMetricsToken(undefined), false);
    assert.equal(hasValidMetricsToken('Bearer wrong'), false);
    assert.equal(hasValidMetricsToken('Bearer metrics-secret-token-xyz'), true);
  } finally {
    if (prev === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = prev;
  }
});

test('request IDs, metrics tracking, and rate limiter (429 + Retry-After) work end-to-end', async () => {
  resetMetricsForTest();
  const app = express();
  app.use(attachRequestId);
  app.use(recordHttpMetrics);
  app.get('/ping', createRateLimiter({ windowMs: 60_000, max: 2, message: 'Slow down' }), (_req, res) => {
    res.json({ ok: true });
  });

  const server: http.Server = app.listen(0);
  try {
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}`;

    const r1 = await fetch(`${base}/ping`);
    assert.equal(r1.status, 200);
    assert.ok(r1.headers.get('x-request-id')?.startsWith('req-'));

    const r2 = await fetch(`${base}/ping`, { headers: { 'X-Request-Id': 'custom-trace-42' } });
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('x-request-id'), 'custom-trace-42');

    const r3 = await fetch(`${base}/ping`);
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);

    const snap = getMetricsSnapshot();
    assert.equal(snap.requests_total, 3);
    assert.equal(snap.status_2xx, 2);
    assert.equal(snap.rate_limited_429, 1);
    assert.equal(snap.latency_ms.samples, 3);
  } finally {
    server.close();
  }
});

test('CycloneDX 1.5 SBOM file exists, parses cleanly, and contains project components', () => {
  const sbomPath = path.resolve(__dirname, '..', '..', 'docs', 'sbom.cdx.json');
  const raw = fs.readFileSync(sbomPath, 'utf8');
  const sbom = JSON.parse(raw);
  assert.equal(sbom.bomFormat, 'CycloneDX');
  assert.equal(sbom.specVersion, '1.5');
  assert.ok(Array.isArray(sbom.components) && sbom.components.length >= 20);
  assert.ok(sbom.components.some((c: any) => c.name === 'express'));
  assert.ok(sbom.components.some((c: any) => c.name === 'next'));
});

test('SQLite backup and restore round-trip preserves exact data and integrity', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-backup-test-'));
  const srcPath = path.join(tmpDir, 'source.db');
  const backupPath = path.join(tmpDir, 'backup.db');
  try {
    const src = new Database(srcPath);
    src.exec('CREATE TABLE assets (asset_id TEXT PRIMARY KEY, name TEXT NOT NULL)');
    src.prepare('INSERT INTO assets VALUES (?, ?)').run('DT-BK-1', 'Backup Verification TX');
    src.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
    src.close();

    const restored = new Database(backupPath, { readonly: true });
    const integrity = restored.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    assert.equal(integrity.integrity_check, 'ok');
    const row = restored.prepare('SELECT name FROM assets WHERE asset_id = ?').get('DT-BK-1') as { name: string };
    assert.equal(row.name, 'Backup Verification TX');
    restored.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
