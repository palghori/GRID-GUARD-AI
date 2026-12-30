import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';

process.env.DB_PATH = process.env.DB_PATH || ':memory:';
process.env.AUTH_SECRET = 'test-only-auth-secret-0123456789abcdef';
process.env.DEMO_USER_PASSWORD = 'test-only-seed-password';

import { initializeDatabase, getDb, closeDb } from '../src/database';
import { alertsRouter } from '../src/routes/alerts';
import { auditRouter } from '../src/routes/audit';
import { authRouter, ensureAuthUsersSeeded, requireAuth } from '../src/routes/auth';
import { devicesRouter, ingestRouter } from '../src/routes/devices';
import { incidentsRouter } from '../src/routes/incidents';
import { workOrdersRouter } from '../src/routes/workOrders';
import { buildScenarioEnvelope } from '../src/simulator';
import { dispatchNotification } from '../src/services/notifications';

let server: http.Server;
let baseUrl: string;
let operatorCookie = '';
let fieldCookie = '';
let otherOrgCookie = '';
const deviceId = 'DEV-P3-01';
const deviceKey = 'ggd_p3_device_secret';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
}

before(async () => {
  initializeDatabase();
  ensureAuthUsersSeeded();

  const db = getDb();
  const now = new Date().toISOString();
  const keyHash = crypto.createHash('sha256').update(deviceKey).digest('hex');

  db.prepare(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ('ORG-P3-A', 'Phase3 Utility A', 'p3-util-a', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?),
            ('ORG-P3-B', 'Phase3 Utility B', 'p3-util-b', 'STANDARD', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
     VALUES ('U-P3-OP', 'ORG-P3-A', 'Operator A', 'op@p3a.in', ?, 'OPERATOR', 'West', ?),
            ('U-P3-FE', 'ORG-P3-A', 'Field Eng A', 'field@p3a.in', ?, 'FIELD_ENGINEER', 'West', ?),
            ('U-P3-OB', 'ORG-P3-B', 'Admin B', 'admin@p3b.in', ?, 'ADMIN', 'East', ?)`
  ).run(
    hashPassword('OpPass!1234'),
    now,
    hashPassword('FePass!1234'),
    now,
    hashPassword('ObPass!1234'),
    now
  );

  db.prepare(
    `INSERT INTO assets (asset_id, organisation_id, asset_name, asset_type, latitude, longitude, region, criticality, customers_served, health_status)
     VALUES ('DT-P3-01', 'ORG-P3-A', 'Substation DT-01', 'Transformer', 23.02, 72.57, 'West', 'CRITICAL', 2500, 'HEALTHY')`
  ).run();

  db.prepare(
    `INSERT INTO crews (crew_id, organisation_id, crew_name, skills, availability, status, capacity)
     VALUES ('CREW-P3-01', 'ORG-P3-A', 'Ahmedabad Rapid Crew', 'Transformer,Thermal', 'AVAILABLE', 'ACTIVE', 4)`
  ).run();

  db.prepare(
    `INSERT INTO incidents (incident_id, organisation_id, asset_id, timestamp, incident_type, severity, duration_hours, root_cause, resolution, customers_affected)
     VALUES ('INC-P3-01', 'ORG-P3-A', 'DT-P3-01', ?, 'OVERLOAD', 'CRITICAL', 1.5, 'Sustained peak load', 'Pending crew inspection', 2500)`
  ).run(now);

  db.prepare(
    `INSERT INTO devices (device_id, organisation_id, asset_id, protocol, credential_hash, status, firmware_version, last_seen_at, created_at)
     VALUES (?, 'ORG-P3-A', 'DT-P3-01', 'MQTT_TLS', ?, 'ACTIVE', '2.1.0', ?, ?)`
  ).run(deviceId, keyHash, now, now);

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/devices', requireAuth, devicesRouter);
  app.use('/api/v1/ingest', ingestRouter);
  app.use('/api/v1/alerts', requireAuth, alertsRouter);
  app.use('/api/v1/work-orders', requireAuth, workOrdersRouter);
  app.use('/api/v1/incidents', requireAuth, incidentsRouter);
  app.use('/api/v1/audit', requireAuth, auditRouter);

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

  operatorCookie = await login('op@p3a.in', 'OpPass!1234');
  fieldCookie = await login('field@p3a.in', 'FePass!1234');
  otherOrgCookie = await login('admin@p3b.in', 'ObPass!1234');
});

after(() => {
  server?.close();
  closeDb();
});

test('Phase 3 exit check: simulated fault flows from reading to closed work order, PDF report, and audit log', async () => {
  const ts1 = new Date(Date.now() - 2 * 60_000).toISOString();
  const ts2 = new Date(Date.now() - 60_000).toISOString();

  // 1. Ingest overload reading -> auto-creates alert(s) + logs multi-channel notification attempts
  const env1 = buildScenarioEnvelope('overload', deviceId, 'DT-P3-01', 1001, ts1);
  const ing1 = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': deviceKey },
    body: JSON.stringify(env1),
  });
  assert.equal(ing1.status, 201);
  const ing1Json = (await ing1.json()) as any;
  assert.ok(ing1Json.alerts.created.length >= 1, 'Expected automatic alert creation on overload reading');

  // 2. Second overload reading -> duplicate suppression (occurrence_count bumps, no spam alert)
  const env2 = buildScenarioEnvelope('overload', deviceId, 'DT-P3-01', 1002, ts2);
  const ing2 = await fetch(`${baseUrl}/api/v1/ingest/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId, 'X-Device-Key': deviceKey },
    body: JSON.stringify(env2),
  });
  assert.equal(ing2.status, 201);
  const ing2Json = (await ing2.json()) as any;
  assert.ok(ing2Json.alerts.suppressed.length >= 1, 'Expected duplicate alert suppression');

  // Verify alerts list & occurrence_count
  const alertsJson = (await (
    await fetch(`${baseUrl}/api/v1/alerts`, { headers: { Cookie: operatorCookie } })
  ).json()) as any;
  const overloadAlert = alertsJson.data.find((a: any) => a.alert_type === 'OVERLOAD');
  assert.ok(overloadAlert, 'Expected OVERLOAD alert');
  assert.equal(overloadAlert.severity, 'CRITICAL');
  assert.equal(overloadAlert.occurrence_count, 2);

  // Backdate alert timestamp to test SLA escalation endpoint
  getDb()
    .prepare('UPDATE alerts SET timestamp = ? WHERE alert_id = ?')
    .run(new Date(Date.now() - 40 * 60_000).toISOString(), overloadAlert.alert_id);

  const escRes = await fetch(`${baseUrl}/api/v1/alerts/escalate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
    body: JSON.stringify({ critical_minutes: 15, high_minutes: 30 }),
  });
  assert.equal(escRes.status, 200);
  const escJson = (await escRes.json()) as any;
  assert.ok(escJson.alert_ids.includes(overloadAlert.alert_id));

  // Verify notifications were recorded for EMAIL / WHATSAPP / SMS
  const notifJson = (await (
    await fetch(`${baseUrl}/api/v1/alerts/notifications`, { headers: { Cookie: operatorCookie } })
  ).json()) as any;
  const channels = new Set(notifJson.data.map((n: any) => n.channel));
  assert.ok(channels.has('EMAIL') && channels.has('WHATSAPP') && channels.has('SMS'));

  // Cross-org tenant cannot see alerts or notifications
  const otherAlerts = (await (
    await fetch(`${baseUrl}/api/v1/alerts`, { headers: { Cookie: otherOrgCookie } })
  ).json()) as any;
  assert.equal(otherAlerts.count, 0);

  // 3. Operator converts alert into linked work order & assigns crew
  const woCreateRes = await fetch(`${baseUrl}/api/v1/alerts/${overloadAlert.alert_id}/create-work-order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
    body: JSON.stringify({ assigned_crew: 'CREW-P3-01' }),
  });
  assert.equal(woCreateRes.status, 201);
  const wo = ((await woCreateRes.json()) as any).data;
  assert.equal(wo.alert_id, overloadAlert.alert_id);
  assert.equal(wo.assigned_crew, 'CREW-P3-01');
  assert.equal(wo.status, 'ASSIGNED');

  // 4. Field engineer fetches multilingual (EN/HI/GU) checklist & submits offline batch sync
  const chkRes = await fetch(`${baseUrl}/api/v1/work-orders/${wo.work_order_id}/checklist`, {
    headers: { Cookie: fieldCookie },
  });
  assert.equal(chkRes.status, 200);
  const chkItems = ((await chkRes.json()) as any).data;
  assert.equal(chkItems.length, 4);
  assert.ok(chkItems[0].label_en && chkItems[0].label_hi && chkItems[0].label_gu);

  // Offline sync marks checklist complete, attaches photo-proof metadata, and closes WO with TRUE_FAULT feedback
  const syncRes = await fetch(`${baseUrl}/api/v1/work-orders/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: fieldCookie },
    body: JSON.stringify({
      updates: [
        {
          work_order_id: wo.work_order_id,
          status: 'COMPLETED',
          resolution: 'Rebalanced Y/B phases and cleared radiator fouling.',
          closure_feedback: 'TRUE_FAULT',
          checklist: chkItems.map((i: any) => ({ item_id: i.item_id, completed: true, note: 'Verified on site' })),
          attachments: [
            {
              file_name: 'dt01-thermal-after.jpg',
              storage_key: 'org-p3-a/wo/dt01-thermal-after.jpg',
              mime_type: 'image/jpeg',
              size_bytes: 245760,
              sha256: 'abc123def456',
              caption: 'Post-rebalance thermal check',
              latitude: 23.0201,
              longitude: 72.5702,
            },
          ],
        },
      ],
    }),
  });
  assert.equal(syncRes.status, 200);
  assert.equal(((await syncRes.json()) as any).synced, 1);

  // Linked alert should now be automatically RESOLVED
  const afterAlerts = ((await (
    await fetch(`${baseUrl}/api/v1/alerts`, { headers: { Cookie: operatorCookie } })
  ).json()) as any).data;
  const resolvedAlert = afterAlerts.find((a: any) => a.alert_id === overloadAlert.alert_id);
  assert.equal(resolvedAlert.status, 'RESOLVED');
  assert.ok(resolvedAlert.resolved_at);

  // Attachments persisted
  const attJson = (await (
    await fetch(`${baseUrl}/api/v1/work-orders/${wo.work_order_id}/attachments`, { headers: { Cookie: operatorCookie } })
  ).json()) as any;
  assert.equal(attJson.count, 1);
  assert.equal(attJson.data[0].file_name, 'dt01-thermal-after.jpg');

  // 5. Download valid PDF reports for both work order and incident
  const woPdfRes = await fetch(`${baseUrl}/api/v1/work-orders/${wo.work_order_id}/report.pdf`, {
    headers: { Cookie: operatorCookie },
  });
  assert.equal(woPdfRes.status, 200);
  assert.equal(woPdfRes.headers.get('content-type'), 'application/pdf');
  const woPdfText = await woPdfRes.text();
  assert.ok(woPdfText.startsWith('%PDF-1.4'));
  assert.ok(woPdfText.includes(wo.work_order_id));
  assert.ok(woPdfText.includes('%%EOF'));

  const incPdfRes = await fetch(`${baseUrl}/api/v1/incidents/INC-P3-01/report.pdf`, {
    headers: { Cookie: operatorCookie },
  });
  assert.equal(incPdfRes.status, 200);
  assert.ok((await incPdfRes.text()).startsWith('%PDF-1.4'));

  // 6. Audit trail records full who-did-what chain
  const auditJson = (await (
    await fetch(`${baseUrl}/api/v1/audit?limit=50`, { headers: { Cookie: operatorCookie } })
  ).json()) as any;
  const actions = new Set(auditJson.data.map((a: any) => a.action));
  assert.ok(actions.has('ALERT_CREATED'));
  assert.ok(actions.has('ALERT_SLA_ESCALATED'));
  assert.ok(actions.has('CREATE'));
  assert.ok(actions.has('OFFLINE_SYNC'));
  assert.ok(actions.has('ALERT_RESOLVED_BY_WO'));

  // Cross-org tenant cannot access work order report or audit log
  const crossPdf = await fetch(`${baseUrl}/api/v1/work-orders/${wo.work_order_id}/report.pdf`, {
    headers: { Cookie: otherOrgCookie },
  });
  assert.equal(crossPdf.status, 404);
});

test('free Telegram notification channel skips safely when unconfigured and dispatches when set', async () => {
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;
  const prevChat = process.env.TELEGRAM_CHAT_ID;
  const prevFetch = globalThis.fetch;
  try {
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    const skipped = await dispatchNotification({
      organisationId: 'ORG-P3-A',
      channel: 'TELEGRAM',
      recipient: '',
      eventType: 'ALERT_CREATED',
      body: 'Test telegram alert',
    });
    assert.equal(skipped.status, 'SKIPPED');
    assert.equal(skipped.provider, 'noop');

    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.TELEGRAM_CHAT_ID = '123456789';
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 77 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const sent = await dispatchNotification({
      organisationId: 'ORG-P3-A',
      channel: 'TELEGRAM',
      recipient: '123456789',
      eventType: 'ALERT_CREATED',
      subject: '[CRITICAL] TX-1001',
      body: 'Overload 114.5%',
    });
    assert.equal(sent.status, 'SENT');
    assert.equal(sent.provider, 'telegram-bot');
    assert.equal(sent.provider_message_id, '77');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
    if (prevChat === undefined) delete process.env.TELEGRAM_CHAT_ID;
    else process.env.TELEGRAM_CHAT_ID = prevChat;
  }
});
