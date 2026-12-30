import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';

process.env.DB_PATH = process.env.DB_PATH || ':memory:';
process.env.AUTH_SECRET = 'test-only-auth-secret-0123456789abcdef';
process.env.DEMO_USER_PASSWORD = 'test-only-seed-password';

import { initializeDatabase, getDb, closeDb } from '../src/database';
import { authRouter, ensureAuthUsersSeeded, requireAuth } from '../src/routes/auth';
import { healthRouter } from '../src/routes/health';
import { indiaIntelligenceRouter } from '../src/routes/indiaIntelligence';
import { intelligenceRouter } from '../src/routes/intelligence';
import {
  computeAssetBaselineAnomalies,
  computeAssetTrends,
  computeDataFreshness,
  evaluateSplitHoldout,
} from '../src/services/intelligence';

let server: http.Server;
let baseUrl: string;
let adminCookie = '';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
}

before(async () => {
  initializeDatabase();
  ensureAuthUsersSeeded();

  const db = getDb();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  db.prepare(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ('ORG-P4', 'Phase4 Utility', 'p4-util', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now);

  db.prepare(
    `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
     VALUES ('U-P4', 'ORG-P4', 'P4 Admin', 'admin@p4.in', ?, 'ADMIN', 'West', ?)`
  ).run(hashPassword('P4Pass!1234'), now);

  db.prepare(
    `INSERT INTO assets (asset_id, organisation_id, asset_name, asset_type, latitude, longitude, region, criticality, customers_served, rated_power_mva, health_status)
     VALUES ('DT-P4-01', 'ORG-P4', 'P4 Transformer 1', 'Transformer', 23.02, 72.57, 'West', 'HIGH', 1200, 1.0, 'HEALTHY'),
            ('DT-P4-02', 'ORG-P4', 'P4 Transformer 2', 'Transformer', 23.05, 72.60, 'West', 'MEDIUM', 600, 0.5, 'HEALTHY')`
  ).run();

  // Seed 10 normal baseline readings + 1 sharp spike on DT-P4-01 + 1 BAD row that must be ignored
  const insReading = db.prepare(
    `INSERT INTO sensor_readings (organisation_id, asset_id, quality_flag, timestamp, temperature, oil_temperature, hotspot_temperature, load_percent, current_unbalance, power_factor)
     VALUES ('ORG-P4', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (let i = 10; i >= 1; i--) {
    const ts = new Date(nowMs - i * 30 * 60_000).toISOString();
    insReading.run('DT-P4-01', 'GOOD', ts, 35 + (i % 2), 62 + (i % 2), 72 + (i % 2), 65 + (i % 2), 3 + (i % 2) * 0.5, 0.93);
    insReading.run('DT-P4-02', 'GOOD', ts, 34, 60, 70, 58, 12, 0.78);
  }
  // BAD quality reading (should be excluded from baseline/freshness logic)
  insReading.run('DT-P4-01', 'BAD', new Date(nowMs - 2 * 60_000).toISOString(), 999, 999, 999, 199, 99, 0.1);
  // Latest real spike on DT-P4-01 (triggers baseline anomaly + rising trend)
  insReading.run('DT-P4-01', 'GOOD', new Date(nowMs - 60_000).toISOString(), 48, 86, 102, 104, 14, 0.85);

  // Seed crew closure feedback records (2 TRUE_FAULT, 1 FALSE_ALARM, 1 UNKNOWN)
  const insWo = db.prepare(
    `INSERT INTO work_orders (work_order_id, organisation_id, asset_id, type, priority, created_at, status, closure_feedback, completed_at)
     VALUES (?, 'ORG-P4', 'DT-P4-01', ?, 'HIGH', ?, 'COMPLETED', ?, ?)`
  );
  insWo.run('WO-P4-1', 'OVERLOAD Inspection', now, 'TRUE_FAULT', now);
  insWo.run('WO-P4-2', 'OVERLOAD Inspection', now, 'TRUE_FAULT', now);
  insWo.run('WO-P4-3', 'OVERLOAD Inspection', now, 'FALSE_ALARM', now);
  insWo.run('WO-P4-4', 'PHASE_UNBALANCE Inspection', now, 'UNKNOWN', now);

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/health-scores', requireAuth, healthRouter);
  app.use('/api/v1/intelligence', requireAuth, intelligenceRouter);
  app.use('/api/v1/india', indiaIntelligenceRouter);

  server = app.listen(0);
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@p4.in', password: 'P4Pass!1234' }),
  });
  adminCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
});

after(() => {
  server?.close();
  closeDb();
});

test('per-transformer baseline anomaly detector handles insufficient history and detects spikes excluding BAD rows', () => {
  const short = computeAssetBaselineAnomalies([
    { quality_flag: 'GOOD', oil_temperature: 60 },
    { quality_flag: 'GOOD', oil_temperature: 62 },
  ]);
  assert.equal(short.status, 'INSUFFICIENT_HISTORY');
  assert.equal(short.anomaly_score, 100);

  const history = Array.from({ length: 10 }, (_, i) => ({
    quality_flag: 'GOOD',
    oil_temperature: 60 + (i % 2),
    load_percent: 65 + (i % 2),
  }));
  history.push({ quality_flag: 'BAD', oil_temperature: 999, load_percent: 999 });
  history.push({ quality_flag: 'GOOD', oil_temperature: 88, load_percent: 105 });

  const report = computeAssetBaselineAnomalies(history);
  assert.equal(report.status, 'OK');
  assert.ok(report.anomaly_score < 100);
  assert.ok(report.anomalies.some((a) => a.field === 'oil_temperature' && a.status === 'ANOMALY'));
  assert.ok(report.reasons.length > 0);
});

test('trend detector and data freshness flag rising slope and stale timestamps honestly', () => {
  const rising = Array.from({ length: 10 }, (_, i) => ({
    quality_flag: 'GOOD',
    oil_temperature: i < 7 ? 60 : 72,
    load_percent: i < 7 ? 65 : 84,
  }));
  const trendRes = computeAssetTrends(rising);
  assert.ok(trendRes.trends.some((t) => t.field === 'oil_temperature' && t.direction === 'RISING'));
  assert.ok(trendRes.reasons.some((r) => r.includes('oil_temperature')));

  const fresh = computeDataFreshness(new Date(Date.now() - 5 * 60_000).toISOString());
  assert.equal(fresh.status, 'FRESH');
  assert.equal(fresh.is_stale, false);

  const stale = computeDataFreshness(new Date(Date.now() - 180 * 60_000).toISOString());
  assert.equal(stale.status, 'STALE');
  assert.equal(stale.is_stale, true);

  const missing = computeDataFreshness(null);
  assert.equal(missing.status, 'NO_DATA');
});

test('time-and-asset holdout split evaluates unseen data and stays labelled SIMULATED', () => {
  const base = Date.now() - 20 * 3600_000;
  const samples = [
    ...Array.from({ length: 6 }, (_, i) => ({
      asset_id: 'TX-A',
      timestamp: new Date(base + i * 3600_000).toISOString(),
      load_percent: i % 2 === 0 ? 70 : 102,
      actual_fault: i % 2 !== 0,
    })),
    ...Array.from({ length: 6 }, (_, i) => ({
      asset_id: 'TX-B',
      timestamp: new Date(base + (i + 10) * 3600_000).toISOString(),
      load_percent: i % 2 === 0 ? 68 : 108,
      actual_fault: i % 2 !== 0,
    })),
  ];

  const evalRes = evaluateSplitHoldout(samples, { isSimulated: true });
  assert.equal(evalRes.evaluation_mode, 'SIMULATED');
  assert.equal(evalRes.split_strategy, 'time_and_asset_holdout');
  assert.ok(evalRes.unseen_assets.includes('TX-B'));
  assert.ok(evalRes.test_count > 0);
  assert.equal(evalRes.precision, 1);
  assert.equal(evalRes.recall, 1);
});

test('health score, ATC needs-inspection disclaimer, feedback summary, readiness gate, and definitions endpoints work', async () => {
  // Health score includes reasons, freshness, model_version, real anomaly_score
  const healthJson = (await (
    await fetch(`${baseUrl}/api/v1/health-scores/DT-P4-01`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.equal(healthJson.data_mode, 'SIMULATED');
  assert.ok(healthJson.data.model_version);
  assert.ok(healthJson.data.data_freshness);
  assert.ok(healthJson.data.anomaly_score < 100);
  assert.ok(Array.isArray(healthJson.data.reasons) && healthJson.data.reasons.length > 0);

  // AT&C theft endpoint explicitly frames flags as NEEDS_INSPECTION with non-proof disclaimer
  const atcJson = (await (
    await fetch(`${baseUrl}/api/v1/india/atc-theft`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.equal(atcJson.is_simulated, true);
  assert.ok(atcJson.model_version);
  assert.ok(atcJson.disclaimer.toLowerCase().includes('never proof'));
  const flagged = atcJson.items.find((i: any) => i.classification === 'SUSPECTED_HOOKING_THEFT');
  assert.ok(flagged, 'Expected DT-P4-02 to trigger needs-inspection indicator');
  assert.equal(flagged.status_label, 'NEEDS_INSPECTION');
  assert.ok(Array.isArray(flagged.reasons) && flagged.reasons.length > 0);

  // Crew feedback summary computes exact observed precision (2 TRUE_FAULT / (2 + 1))
  const fbJson = (await (
    await fetch(`${baseUrl}/api/v1/intelligence/feedback-summary`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.equal(fbJson.totals.true_fault, 2);
  assert.equal(fbJson.totals.false_alarm, 1);
  assert.equal(fbJson.totals.unknown, 1);
  assert.equal(fbJson.totals.precision_observed, 0.667);

  // Failure prediction ML readiness gate refuses to claim ML readiness with < 30 confirmed faults
  const readyJson = (await (
    await fetch(`${baseUrl}/api/v1/intelligence/prediction-readiness`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.equal(readyJson.ready_for_ml, false);
  assert.equal(readyJson.status, 'INSUFFICIENT_REAL_FAILURES');
  assert.equal(readyJson.confirmed_true_faults, 2);

  // Written alert definitions catalog
  const defsJson = (await (
    await fetch(`${baseUrl}/api/v1/intelligence/definitions`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.ok(defsJson.count >= 8);
  assert.ok(defsJson.data.some((d: any) => d.alert_type === 'ATC_NEEDS_INSPECTION' && d.is_proof_of_fault === false));

  // Evaluation endpoint returns holdout metrics cleanly
  const evalJson = (await (
    await fetch(`${baseUrl}/api/v1/intelligence/evaluation`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.equal(evalJson.split_strategy, 'time_and_asset_holdout');
  assert.ok(evalJson.model_version);
});
