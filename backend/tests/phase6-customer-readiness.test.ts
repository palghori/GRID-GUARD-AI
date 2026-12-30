import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';

process.env.DB_PATH = process.env.DB_PATH || ':memory:';
process.env.AUTH_SECRET = 'test-only-auth-secret-0123456789abcdef';
process.env.DEMO_USER_PASSWORD = 'test-only-seed-password';

import { initializeDatabase, getDb, closeDb } from '../src/database';
import { adminRouter } from '../src/routes/admin';
import { authRouter, ensureAuthUsersSeeded, requireAuth } from '../src/routes/auth';
import { devicesRouter } from '../src/routes/devices';
import { integrationsRouter } from '../src/routes/integrations';
import { supportRouter } from '../src/routes/support';
import { dispatchOrgWebhooks, isSafeWebhookUrl, sanitizeCsvCell, signWebhookPayload } from '../src/services/webhooks';

let server: http.Server;
let baseUrl: string;
let adminCookie = '';
let otherCookie = '';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
}

before(async () => {
  initializeDatabase();
  ensureAuthUsersSeeded();

  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ('ORG-P6-A', 'Phase6 Utility A', 'p6-a', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?),
            ('ORG-P6-B', 'Phase6 Utility B', 'p6-b', 'STANDARD', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
     VALUES ('U-P6-A', 'ORG-P6-A', 'P6 Admin A', 'admin@p6a.in', ?, 'ADMIN', 'West', ?),
            ('U-P6-B', 'ORG-P6-B', 'P6 Admin B', 'admin@p6b.in', ?, 'ADMIN', 'East', ?)`
  ).run(hashPassword('P6PassA!1234'), now, hashPassword('P6PassB!1234'), now);

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/admin', requireAuth, adminRouter);
  app.use('/api/v1/devices', requireAuth, devicesRouter);
  app.use('/api/v1/support', requireAuth, supportRouter);
  app.use('/api/v1/integrations', requireAuth, integrationsRouter);

  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const login = async (email: string, password: string) => {
    const r = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(r.status, 200);
    return (r.headers.get('set-cookie') || '').split(';')[0];
  };
  adminCookie = await login('admin@p6a.in', 'P6PassA!1234');
  otherCookie = await login('admin@p6b.in', 'P6PassB!1234');
});

after(() => {
  server?.close();
  closeDb();
});

test('Phase 6 exit check: onboard company, bulk import assets, register device, and reach ready_for_live', async () => {
  // 1. Onboard a brand-new company in one call
  const obRes = await fetch(`${baseUrl}/api/v1/admin/onboarding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({
      organisation_id: 'ORG-NEWCO-TEST',
      name: 'NewCo DISCOM',
      slug: 'newco-discom',
      plan: 'PILOT',
      data_region: 'ap-south-1',
      site_name: 'Surat Circle',
      region: 'West',
      substation_name: '33kV Ring Road',
    }),
  });
  assert.equal(obRes.status, 201);
  const obJson = (await obRes.json()) as any;
  assert.equal(obJson.organisation_id, 'ORG-NEWCO-TEST');
  assert.ok(obJson.site_id && obJson.substation_id);
  assert.equal(obJson.thresholds_seeded, 6);

  // 2. Bulk import assets via CSV for ORG-P6-A (includes 1 invalid row + formula-injection test name)
  const csv = [
    'asset_id,asset_name,asset_type,latitude,longitude,region,criticality,customers_served',
    'DT-P6-1,=SUM(1+1),Transformer,23.02,72.57,West,HIGH,1200',
    'DT-P6-2,Feeder TX 2,Transformer,23.03,72.58,West,MEDIUM,650',
    'DT-BAD,Missing Coords,Transformer,abc,72.58,West,LOW,10',
  ].join('\n');

  const impRes = await fetch(`${baseUrl}/api/v1/admin/assets/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ csv }),
  });
  assert.equal(impRes.status, 201);
  const impJson = (await impRes.json()) as any;
  assert.equal(impJson.imported, 2);
  assert.equal(impJson.skipped, 1);

  // 3. Register a device on DT-P6-1
  const devRes = await fetch(`${baseUrl}/api/v1/devices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ asset_id: 'DT-P6-1', protocol: 'MQTT_TLS' }),
  });
  assert.equal(devRes.status, 201);

  // 4. Onboarding readiness status reports ready_for_live: true
  const statusJson = (await (
    await fetch(`${baseUrl}/api/v1/admin/onboarding/status`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.equal(statusJson.ready_for_live, true);
  assert.equal(statusJson.counts.assets, 2);
  assert.equal(statusJson.counts.devices, 1);
});

test('support tickets, webhooks (HMAC + SSRF protection), and CSV formula-safe exports work with tenant isolation', async () => {
  // Support ticket lifecycle
  const tktRes = await fetch(`${baseUrl}/api/v1/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({
      subject: 'RS-485 gateway polling timeout',
      description: 'Gateway at Surat Ring Road reports timeout on FC 03.',
      category: 'HARDWARE',
      priority: 'HIGH',
    }),
  });
  assert.equal(tktRes.status, 201);
  const ticketId = ((await tktRes.json()) as any).data.ticket_id;

  const patchRes = await fetch(`${baseUrl}/api/v1/support/tickets/${ticketId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({ status: 'RESOLVED', resolution_note: 'Baud rate adjusted to 9600.' }),
  });
  assert.equal(patchRes.status, 200);

  // Cross-org cannot see support ticket
  const otherTickets = (await (
    await fetch(`${baseUrl}/api/v1/support/tickets`, { headers: { Cookie: otherCookie } })
  ).json()) as any;
  assert.equal(otherTickets.count, 0);

  // SSRF protection blocks localhost & http webhooks
  assert.equal(isSafeWebhookUrl('http://example.com/hook').safe, false);
  assert.equal(isSafeWebhookUrl('https://127.0.0.1/hook').safe, false);
  assert.equal(isSafeWebhookUrl('https://169.254.169.254/latest/meta-data').safe, false);
  assert.equal(isSafeWebhookUrl('https://hooks.utility.in/gridguard').safe, true);

  const ssrfRes = await fetch(`${baseUrl}/api/v1/integrations/webhooks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({
      name: 'Blocked Local',
      target_url: 'https://127.0.0.1/hook',
      events: ['alert.created'],
    }),
  });
  assert.equal(ssrfRes.status, 400);

  // Valid HTTPS webhook creation + HMAC signature verification
  const whRes = await fetch(`${baseUrl}/api/v1/integrations/webhooks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({
      name: 'DISCOM SCADA Hook',
      target_url: 'https://hooks.example.org/gridguard',
      events: ['alert.created', 'work_order.completed'],
    }),
  });
  assert.equal(whRes.status, 201);
  const whJson = (await whRes.json()) as any;
  assert.ok(whJson.signing_secret.startsWith('whsec_'));
  const sig = signWebhookPayload(whJson.signing_secret, '2026-12-30T00:00:00.000Z', '{"ok":true}');
  assert.ok(sig.startsWith('sha256=') && sig.length === 71);

  // GET /webhooks must never expose signing_secret
  const whList = (await (
    await fetch(`${baseUrl}/api/v1/integrations/webhooks`, { headers: { Cookie: adminCookie } })
  ).json()) as any;
  assert.equal(whList.count, 1);
  assert.equal('signing_secret' in whList.data[0], false);

  // CSV export neutralizes spreadsheet formula injection
  assert.equal(sanitizeCsvCell('=SUM(1+1)'), "'=SUM(1+1)");
  const expRes = await fetch(`${baseUrl}/api/v1/integrations/export/assets?format=csv`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(expRes.status, 200);
  const csvOut = await expRes.text();
  assert.ok(csvOut.includes("'=SUM(1+1)"), 'Expected neutralized formula cell in CSV export');

  // Automatic webhook dispatch filters by subscribed event and logs delivery cleanly
  const prevAllow = process.env.ALLOW_PRIVATE_WEBHOOKS;
  let receivedEvent = '';
  let receivedSig = '';
  const hookServer = http.createServer((req, res) => {
    receivedEvent = String(req.headers['x-gridguard-event'] || '');
    receivedSig = String(req.headers['x-gridguard-signature'] || '');
    res.writeHead(200);
    res.end('ok');
  });
  await new Promise<void>((resolve) => hookServer.listen(0, '127.0.0.1', resolve));
  try {
    process.env.ALLOW_PRIVATE_WEBHOOKS = 'true';
    const hookPort = (hookServer.address() as { port: number }).port;
    const localWh = await fetch(`${baseUrl}/api/v1/integrations/webhooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Local Receiver',
        target_url: `http://127.0.0.1:${hookPort}/hook`,
        events: ['alert.created'],
      }),
    });
    assert.equal(localWh.status, 201);

    const skippedCount = await dispatchOrgWebhooks('ORG-P6-A', 'work_order.completed', { work_order_id: 'WO-1' });
    assert.equal(skippedCount, 0);

    const sentCount = await dispatchOrgWebhooks('ORG-P6-A', 'alert.created', { alert_id: 'ALT-1' });
    assert.equal(sentCount, 1);
    assert.equal(receivedEvent, 'alert.created');
    assert.ok(receivedSig.startsWith('sha256='));

    const delivJson = (await (
      await fetch(`${baseUrl}/api/v1/integrations/webhooks/deliveries`, { headers: { Cookie: adminCookie } })
    ).json()) as any;
    assert.ok(delivJson.data.some((d: any) => d.event_type === 'alert.created' && d.status === 'DELIVERED'));
  } finally {
    hookServer.close();
    if (prevAllow === undefined) delete process.env.ALLOW_PRIVATE_WEBHOOKS;
    else process.env.ALLOW_PRIVATE_WEBHOOKS = prevAllow;
  }
});
