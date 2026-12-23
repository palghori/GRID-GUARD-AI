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
import { devicesRouter, ingestRouter } from '../src/routes/devices';
import { sensorsRouter } from '../src/routes/sensors';
import { buildScenarioEnvelope, sendEnvelopeBatch } from '../src/simulator';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

let server: http.Server;
let baseUrl: string;
let adminCookie = '';
let otherCookie = '';
let deviceId = '';
let deviceKey = '';

before(async () => {
  initializeDatabase();
  ensureAuthUsersSeeded();

  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ('ORG-P2-A', 'Grid A', 'grid-a', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?),
            ('ORG-P2-B', 'Grid B', 'grid-b', 'STANDARD', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
     VALUES ('U-P2-A', 'ORG-P2-A', 'Admin A', 'admin@p2a.in', ?, 'ADMIN', 'West', ?),
            ('U-P2-B', 'ORG-P2-B', 'Admin B', 'admin@p2b.in', ?, 'ADMIN', 'East', ?)`
  ).run(hashPassword('PassA!12345'), now, hashPassword('PassB!12345'), now);

  db.prepare(
    `INSERT INTO assets (asset_id, organisation_id, asset_name, asset_type, latitude, longitude, region, criticality, customers_served, health_status)
     VALUES ('DT-P2-A', 'ORG-P2-A', 'DT Alpha', 'Transformer', 23.0, 72.5, 'West', 'HIGH', 1500, 'HEALTHY'),
            ('DT-P2-B', 'ORG-P2-B', 'DT Beta', 'Transformer', 22.0, 73.0, 'East', 'HIGH', 1500, 'HEALTHY')`
  ).run();

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/devices', requireAuth, devicesRouter);
  app.use('/api/v1/ingest', ingestRouter);
  app.use('/api/v1/sensors', requireAuth, sensorsRouter);

  server = app.listen(0);
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const login = async (email: string, password: string) => {
    const r = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(r.status, 200);
    return (r.headers.get('set-cookie') || '').split(';')[0];
  };

  adminCookie = await login('admin@p2a.in', 'PassA!12345');
  otherCookie = await login('admin@p2b.in', 'PassB!12345');
});

after(() => {
  server?.close();
  closeDb();
});

test('register device issues one-time credential and isolates devices across orgs', async () => {
  const crossReg = await fetch(`${baseUrl}/api/v1/devices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ asset_id: 'DT-P2-B', protocol: 'MQTT_TLS' }),
  });
  assert.equal(crossReg.status, 404);

  const regRes = await fetch(`${baseUrl}/api/v1/devices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ asset_id: 'DT-P2-A', protocol: 'MQTT_TLS', firmware_version: '2.0.1' }),
  });
  assert.equal(regRes.status, 201);
  const json = (await regRes.json()) as any;
  deviceId = json.data.device_id;
  deviceKey = json.device_key;
  assert.ok(deviceKey.startsWith('ggd_'));

  const otherList = (await (
    await fetch(`${baseUrl}/api/v1/devices`, { headers: { Cookie: otherCookie } })
  ).json()) as any;
  assert.equal(otherList.count, 0);
});

test('ingest enforces per-device auth, deduplicates sequence numbers, flags late & bad readings, and rolls up hourly', async () => {
  const baseTs = new Date(Date.UTC(2026, 11, 23, 4, 30, 0)).toISOString();
  const lateTs = new Date(Date.UTC(2026, 11, 23, 4, 15, 0)).toISOString();

  // Wrong device key -> 401
  const badKey = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': 'ggd_wrong' },
    body: JSON.stringify(buildScenarioEnvelope('normal_load', deviceId, 'DT-P2-A', 1, baseTs)),
  });
  assert.equal(badKey.status, 401);

  // Valid frame -> 201 accepted
  const env1 = buildScenarioEnvelope('normal_load', deviceId, 'DT-P2-A', 1, baseTs);
  const okRes = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': deviceKey },
    body: JSON.stringify(env1),
  });
  assert.equal(okRes.status, 201);
  const okJson = (await okRes.json()) as any;
  assert.equal(okJson.status, 'accepted');
  assert.equal(okJson.quality_flag, 'GOOD');

  // Duplicate seq -> 200 duplicate (idempotent, not double inserted)
  const dupRes = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': deviceKey },
    body: JSON.stringify(env1),
  });
  assert.equal(dupRes.status, 200);
  const dupJson = (await dupRes.json()) as any;
  assert.equal(dupJson.status, 'duplicate');

  // Late out-of-order frame -> accepted with late: true
  const lateRes = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': deviceKey },
    body: JSON.stringify(buildScenarioEnvelope('overload', deviceId, 'DT-P2-A', 2, lateTs)),
  });
  assert.equal(lateRes.status, 201);
  assert.equal(((await lateRes.json()) as any).late, true);

  // Physically impossible sensor failure -> accepted and flagged BAD
  const badReadingRes = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': deviceKey },
    body: JSON.stringify(buildScenarioEnvelope('sensor_failure', deviceId, 'DT-P2-A', 3, baseTs)),
  });
  assert.equal(badReadingRes.status, 201);
  const badReadingJson = (await badReadingRes.json()) as any;
  assert.equal(badReadingJson.quality_flag, 'BAD');

  // Simulator offline buffer replay of all 5 scenarios (seq 10..14)
  const batch = [
    buildScenarioEnvelope('normal_load', deviceId, 'DT-P2-A', 10, baseTs),
    buildScenarioEnvelope('overload', deviceId, 'DT-P2-A', 11, baseTs),
    buildScenarioEnvelope('phase_unbalance', deviceId, 'DT-P2-A', 12, baseTs),
    buildScenarioEnvelope('sensor_failure', deviceId, 'DT-P2-A', 13, baseTs),
    buildScenarioEnvelope('lost_connection', deviceId, 'DT-P2-A', 14, baseTs),
  ];
  const simSummary = await sendEnvelopeBatch(`${baseUrl}/api/v1/ingest/telemetry`, deviceKey, batch);
  assert.deepEqual(simSummary, { accepted: 5, duplicate: 0, failed: 0 });

  // Hourly rollup excludes BAD readings from averages and counts them accurately
  const rollupRes = await fetch(`${baseUrl}/api/v1/sensors/DT-P2-A/hourly`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(rollupRes.status, 200);
  const rollupJson = (await rollupRes.json()) as any;
  assert.equal(rollupJson.count, 1);
  assert.equal(rollupJson.data[0].reading_count, 8);
  assert.equal(rollupJson.data[0].bad_count, 2);
  assert.ok(rollupJson.data[0].max_temperature < 100, 'BAD 999C readings must be excluded from max/avg');

  // Revoke blocks subsequent publishes
  const revRes = await fetch(`${baseUrl}/api/v1/devices/${deviceId}/revoke`, {
    method: 'POST',
    headers: { Cookie: adminCookie },
  });
  assert.equal(revRes.status, 200);

  const afterRevoke = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': deviceKey },
    body: JSON.stringify(buildScenarioEnvelope('normal_load', deviceId, 'DT-P2-A', 99, baseTs)),
  });
  assert.equal(afterRevoke.status, 403);
});
