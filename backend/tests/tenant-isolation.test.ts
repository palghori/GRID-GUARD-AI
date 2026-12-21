import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';

process.env.DB_PATH = ':memory:';
process.env.AUTH_SECRET = 'test-only-auth-secret-0123456789abcdef';
process.env.DEMO_USER_PASSWORD = 'test-only-seed-password';

import { initializeDatabase, getDb, closeDb } from '../src/database';
import { authRouter, ensureAuthUsersSeeded, requireAuth } from '../src/routes/auth';
import { assetsRouter } from '../src/routes/assets';
import { alertsRouter } from '../src/routes/alerts';
import { workOrdersRouter } from '../src/routes/workOrders';
import { incidentsRouter } from '../src/routes/incidents';
import { crewsRouter } from '../src/routes/crews';
import { dashboardRouter } from '../src/routes/dashboard';
import { sensorsRouter } from '../src/routes/sensors';
import { thresholdsRouter } from '../src/routes/thresholds';
import { openApiSpec } from '../src/openapi';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

let server: http.Server;
let baseUrl: string;
let alphaCookie = '';
let betaCookie = '';

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${await res.text()}`);
  const setCookie = res.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  assert.ok(cookiePair.startsWith('gg_session='), 'Expected gg_session cookie');
  return cookiePair;
}

before(async () => {
  initializeDatabase();
  ensureAuthUsersSeeded();

  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ('ORG-ALPHA', 'Alpha Power', 'alpha-power', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?),
            ('ORG-BETA', 'Beta Utility', 'beta-utility', 'STANDARD', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
     VALUES ('USR-ALPHA-1', 'ORG-ALPHA', 'Alpha Admin', 'alpha@test.in', ?, 'ADMIN', 'West', ?),
            ('USR-BETA-1', 'ORG-BETA', 'Beta Admin', 'beta@test.in', ?, 'ADMIN', 'East', ?)`
  ).run(hashPassword('AlphaPass!123'), now, hashPassword('BetaPass!123'), now);

  db.prepare(
    `INSERT INTO assets (asset_id, organisation_id, asset_name, asset_type, latitude, longitude, region, criticality, customers_served, health_status)
     VALUES ('DT-ALPHA-01', 'ORG-ALPHA', 'Alpha DT 1', 'Transformer', 23.0, 72.5, 'West', 'HIGH', 1200, 'WARNING'),
            ('DT-BETA-01', 'ORG-BETA', 'Beta DT 1', 'Transformer', 22.5, 88.3, 'East', 'CRITICAL', 3500, 'CRITICAL')`
  ).run();

  db.prepare(
    `INSERT INTO sensor_readings (organisation_id, asset_id, timestamp, temperature, load_percent)
     VALUES ('ORG-ALPHA', 'DT-ALPHA-01', ?, 41.0, 72.0),
            ('ORG-BETA', 'DT-BETA-01', ?, 55.0, 96.0)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO alerts (alert_id, organisation_id, asset_id, timestamp, alert_type, severity, title, status)
     VALUES ('AL-ALPHA-1', 'ORG-ALPHA', 'DT-ALPHA-01', ?, 'THERMAL', 'HIGH', 'Alpha Alert', 'UNREAD'),
            ('AL-BETA-1', 'ORG-BETA', 'DT-BETA-01', ?, 'THERMAL', 'CRITICAL', 'Beta Alert', 'UNREAD')`
  ).run(now, now);

  db.prepare(
    `INSERT INTO crews (crew_id, organisation_id, crew_name, availability)
     VALUES ('CR-ALPHA-1', 'ORG-ALPHA', 'Alpha Crew', 'AVAILABLE'),
            ('CR-BETA-1', 'ORG-BETA', 'Beta Crew', 'AVAILABLE')`
  ).run();

  db.prepare(
    `INSERT INTO work_orders (work_order_id, organisation_id, asset_id, type, priority, created_at, status)
     VALUES ('WO-ALPHA-1', 'ORG-ALPHA', 'DT-ALPHA-01', 'INSPECTION', 'HIGH', ?, 'NEW'),
            ('WO-BETA-1', 'ORG-BETA', 'DT-BETA-01', 'REPAIR', 'CRITICAL', ?, 'NEW')`
  ).run(now, now);

  db.prepare(
    `INSERT INTO incidents (incident_id, organisation_id, asset_id, timestamp, incident_type, severity)
     VALUES ('INC-ALPHA-1', 'ORG-ALPHA', 'DT-ALPHA-01', ?, 'OVERLOAD', 'HIGH'),
            ('INC-BETA-1', 'ORG-BETA', 'DT-BETA-01', ?, 'TRIP', 'CRITICAL')`
  ).run(now, now);

  const app = express();
  app.use(express.json());
  const mount = (base: string) => {
    app.use(`${base}/auth`, authRouter);
    app.use(`${base}/assets`, requireAuth, assetsRouter);
    app.use(`${base}/alerts`, requireAuth, alertsRouter);
    app.use(`${base}/work-orders`, requireAuth, workOrdersRouter);
    app.use(`${base}/incidents`, requireAuth, incidentsRouter);
    app.use(`${base}/crews`, requireAuth, crewsRouter);
    app.use(`${base}/dashboard`, requireAuth, dashboardRouter);
    app.use(`${base}/sensors`, requireAuth, sensorsRouter);
    app.use(`${base}/thresholds`, requireAuth, thresholdsRouter);
    app.get(`${base}/openapi.json`, (_req, res) => res.json(openApiSpec));
  };
  mount('/api/v1');

  server = app.listen(0);
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  alphaCookie = await login('alpha@test.in', 'AlphaPass!123');
  betaCookie = await login('beta@test.in', 'BetaPass!123');
});

after(() => {
  server?.close();
  closeDb();
});

test('unauthenticated requests are rejected with 401', async () => {
  const res = await fetch(`${baseUrl}/api/v1/assets`);
  assert.equal(res.status, 401);
});

test('ORG-ALPHA cannot list or read ORG-BETA assets or readings', async () => {
  const listRes = await fetch(`${baseUrl}/api/v1/assets`, { headers: { Cookie: alphaCookie } });
  const listJson = (await listRes.json()) as any;
  assert.equal(listRes.status, 200);
  assert.deepEqual(
    listJson.data.map((a: any) => a.asset_id),
    ['DT-ALPHA-01']
  );

  const crossRead = await fetch(`${baseUrl}/api/v1/assets/DT-BETA-01`, { headers: { Cookie: alphaCookie } });
  assert.equal(crossRead.status, 404);

  const crossSensor = await fetch(`${baseUrl}/api/v1/sensors/DT-BETA-01`, { headers: { Cookie: alphaCookie } });
  assert.equal(crossSensor.status, 404);
});

test('ORG-ALPHA cannot acknowledge ORG-BETA alerts or modify ORG-BETA work orders/crews', async () => {
  const crossAlert = await fetch(`${baseUrl}/api/v1/alerts/AL-BETA-1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({ status: 'ACKNOWLEDGED' }),
  });
  assert.equal(crossAlert.status, 404);

  const crossWoGet = await fetch(`${baseUrl}/api/v1/work-orders/WO-BETA-1`, { headers: { Cookie: alphaCookie } });
  assert.equal(crossWoGet.status, 404);

  const crossWoPatch = await fetch(`${baseUrl}/api/v1/work-orders/WO-BETA-1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({ status: 'COMPLETED' }),
  });
  assert.equal(crossWoPatch.status, 404);

  const crossWoCreate = await fetch(`${baseUrl}/api/v1/work-orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({ asset_id: 'DT-BETA-01', type: 'INSPECTION', priority: 'HIGH' }),
  });
  assert.equal(crossWoCreate.status, 404);

  const crossCrew = await fetch(`${baseUrl}/api/v1/crews/CR-BETA-1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({ availability: 'OFF_DUTY' }),
  });
  assert.equal(crossCrew.status, 404);
});

test('KPIs, incidents, crews, sessions, and invitations remain tenant-scoped', async () => {
  const kpiRes = await fetch(`${baseUrl}/api/v1/dashboard/kpis`, { headers: { Cookie: alphaCookie } });
  const kpiJson = (await kpiRes.json()) as any;
  assert.equal(kpiJson.kpis.total_assets, 1);
  assert.equal(kpiJson.kpis.outage_exposure, 1200);

  const incRes = await fetch(`${baseUrl}/api/v1/incidents`, { headers: { Cookie: alphaCookie } });
  const incJson = (await incRes.json()) as any;
  assert.deepEqual(
    incJson.data.map((i: any) => i.incident_id),
    ['INC-ALPHA-1']
  );

  const inviteRes = await fetch(`${baseUrl}/api/v1/auth/invitations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({ email: 'new@alpha.in', role: 'FIELD_ENGINEER' }),
  });
  assert.equal(inviteRes.status, 201);

  const betaInvitesRes = await fetch(`${baseUrl}/api/v1/auth/invitations`, { headers: { Cookie: betaCookie } });
  const betaInvitesJson = (await betaInvitesRes.json()) as any;
  assert.equal(betaInvitesJson.count, 0);

  const alphaSessions = (await (
    await fetch(`${baseUrl}/api/v1/auth/sessions`, { headers: { Cookie: alphaCookie } })
  ).json()) as any;
  assert.ok(alphaSessions.sessions.every((s: any) => s.user_id === 'USR-ALPHA-1'));
});

test('creating a work order logs real actor user_id and Zod rejects bad input', async () => {
  const badRes = await fetch(`${baseUrl}/api/v1/work-orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({ asset_id: 'DT-ALPHA-01', type: 'INSPECTION', priority: 'INVALID' }),
  });
  assert.equal(badRes.status, 400);

  const goodRes = await fetch(`${baseUrl}/api/v1/work-orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({ asset_id: 'DT-ALPHA-01', type: 'INSPECTION', priority: 'HIGH' }),
  });
  assert.equal(goodRes.status, 201);
  const created = (await goodRes.json()) as any;
  assert.equal(created.data.organisation_id, 'ORG-ALPHA');
  assert.equal(created.data.recommended_by, 'USR-ALPHA-1');
  assert.notEqual(created.data.recommended_by, 'demo-user');
});

test('batch sensor ingest rejects cross-tenant asset_ids and openapi.json serves 3.1 spec', async () => {
  const ingestRes = await fetch(`${baseUrl}/api/v1/sensors/ingest/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: alphaCookie },
    body: JSON.stringify({
      readings: [
        { asset_id: 'DT-ALPHA-01', temperature: 44.5, load_percent: 80 },
        { asset_id: 'DT-BETA-01', temperature: 99.0, load_percent: 120 },
      ],
    }),
  });
  assert.equal(ingestRes.status, 201);
  const ingestJson = (await ingestRes.json()) as any;
  assert.equal(ingestJson.ingested, 1);
  assert.equal(ingestJson.skipped, 1);

  const specRes = await fetch(`${baseUrl}/api/v1/openapi.json`);
  const specJson = (await specRes.json()) as any;
  assert.equal(specRes.status, 200);
  assert.equal(specJson.openapi, '3.1.0');
});
