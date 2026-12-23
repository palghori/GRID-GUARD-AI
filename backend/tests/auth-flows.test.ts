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
import { weatherRouter } from '../src/routes/weather';
import { indiaIntelligenceRouter } from '../src/routes/indiaIntelligence';
import { generateTotpCode } from '../src/lib/totp';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

let server: http.Server;
let baseUrl: string;
let alphaCookie = '';

async function postJson(path: string, body: unknown, cookie?: string) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

before(async () => {
  initializeDatabase();
  ensureAuthUsersSeeded();

  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ('ORG-A', 'Org A', 'org-a', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?),
            ('ORG-B', 'Org B', 'org-b', 'STANDARD', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
     VALUES ('U-A', 'ORG-A', 'Alice', 'alice@orga.in', ?, 'ADMIN', 'West', ?),
            ('U-B', 'ORG-B', 'Bob', 'bob@orgb.in', ?, 'ADMIN', 'East', ?)`
  ).run(hashPassword('InitialPass!123'), now, hashPassword('BobPass!12345'), now);

  db.prepare(
    `INSERT INTO assets (asset_id, organisation_id, asset_name, asset_type, latitude, longitude, region, criticality, customers_served, health_status)
     VALUES ('DT-A-1', 'ORG-A', 'Alpha DT', 'Transformer', 23.0, 72.5, 'West', 'HIGH', 1000, 'WARNING'),
            ('DT-B-1', 'ORG-B', 'Beta DT', 'Transformer', 22.5, 88.3, 'East', 'CRITICAL', 2000, 'CRITICAL')`
  ).run();

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/health-scores', requireAuth, healthRouter);
  app.use('/api/v1/weather', requireAuth, weatherRouter);
  app.use('/api/v1/india', indiaIntelligenceRouter);

  server = app.listen(0);
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const loginRes = await postJson('/api/v1/auth/login', { email: 'alice@orga.in', password: 'InitialPass!123' });
  assert.equal(loginRes.status, 200);
  alphaCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
});

after(() => {
  server?.close();
  closeDb();
});

test('TOTP MFA setup, verify, login enforcement, and disable lifecycle', async () => {
  const setupRes = await postJson('/api/v1/auth/mfa/setup', {}, alphaCookie);
  assert.equal(setupRes.status, 200);
  const { secret, otpauth_uri } = (await setupRes.json()) as any;
  assert.ok(secret && secret.length >= 16);
  assert.ok(otpauth_uri.startsWith('otpauth://totp/'));

  const badVerify = await postJson('/api/v1/auth/mfa/verify', { code: '000000' }, alphaCookie);
  assert.equal(badVerify.status, 400);

  const validCode = generateTotpCode(secret);
  const okVerify = await postJson('/api/v1/auth/mfa/verify', { code: validCode }, alphaCookie);
  assert.equal(okVerify.status, 200);

  // Login without TOTP must now be rejected
  const noCodeLogin = await postJson('/api/v1/auth/login', { email: 'alice@orga.in', password: 'InitialPass!123' });
  assert.equal(noCodeLogin.status, 401);
  const noCodeJson = (await noCodeLogin.json()) as any;
  assert.equal(noCodeJson.mfa_required, true);

  // Login with valid TOTP succeeds
  const withCodeLogin = await postJson('/api/v1/auth/login', {
    email: 'alice@orga.in',
    password: 'InitialPass!123',
    totp_code: generateTotpCode(secret),
  });
  assert.equal(withCodeLogin.status, 200);

  // Disable MFA cleanly
  const disableRes = await postJson(
    '/api/v1/auth/mfa/disable',
    { password: 'InitialPass!123', code: generateTotpCode(secret) },
    alphaCookie
  );
  assert.equal(disableRes.status, 200);
});

test('invitation accept joins inviting org and rejects replay', async () => {
  const createRes = await postJson(
    '/api/v1/auth/invitations',
    { email: 'crew@orga.in', role: 'FIELD_ENGINEER' },
    alphaCookie
  );
  assert.equal(createRes.status, 201);
  const { invite_token } = (await createRes.json()) as any;

  const acceptRes = await postJson('/api/v1/auth/invitations/accept', {
    token: invite_token,
    name: 'Invited Crew',
    password: 'StrongPassword!2026',
  });
  assert.equal(acceptRes.status, 201);
  const accepted = (await acceptRes.json()) as any;
  assert.equal(accepted.user.organisation_id, 'ORG-A');
  assert.equal(accepted.user.role, 'FIELD_ENGINEER');

  const replayRes = await postJson('/api/v1/auth/invitations/accept', {
    token: invite_token,
    name: 'Replay User',
    password: 'StrongPassword!2026',
  });
  assert.equal(replayRes.status, 400);
});

test('password reset updates hash, revokes sessions, and rejects replay', async () => {
  const reqRes = await postJson('/api/v1/auth/password-reset/request', { email: 'nonexistent@nowhere.in' });
  assert.equal(reqRes.status, 200);

  const db = getDb();
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  db.prepare(
    `INSERT INTO password_resets (reset_id, user_id, token_hash, expires_at, created_at)
     VALUES ('RST-TEST-1', 'U-A', ?, ?, ?)`
  ).run(tokenHash, new Date(Date.now() + 3600_000).toISOString(), new Date().toISOString());

  const confirmRes = await postJson('/api/v1/auth/password-reset/confirm', {
    token: rawToken,
    new_password: 'BrandNewPassword!999',
  });
  assert.equal(confirmRes.status, 200);

  // Old session must be revoked
  const oldMe = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { Cookie: alphaCookie } });
  assert.equal(oldMe.status, 401);

  // Replay must fail
  const replay = await postJson('/api/v1/auth/password-reset/confirm', {
    token: rawToken,
    new_password: 'AnotherPassword!888',
  });
  assert.equal(replay.status, 400);

  // New password logs in cleanly
  const newLogin = await postJson('/api/v1/auth/login', {
    email: 'alice@orga.in',
    password: 'BrandNewPassword!999',
  });
  assert.equal(newLogin.status, 200);
  alphaCookie = (newLogin.headers.get('set-cookie') || '').split(';')[0];
});

test('health-scores, weather, and surgical-advisor enforce tenant boundaries', async () => {
  const crossHealth = await fetch(`${baseUrl}/api/v1/health-scores/DT-B-1`, { headers: { Cookie: alphaCookie } });
  assert.equal(crossHealth.status, 404);

  const crossWeather = await fetch(`${baseUrl}/api/v1/weather/asset/DT-B-1`, { headers: { Cookie: alphaCookie } });
  assert.equal(crossWeather.status, 404);

  const crossSurgical = await postJson(
    '/api/v1/india/surgical-advisor/DT-B-1/apply',
    { action_title: 'Test cross-tenant', hours_gained: 10 },
    alphaCookie
  );
  assert.equal(crossSurgical.status, 404);

  const ownSurgical = await postJson(
    '/api/v1/india/surgical-advisor/DT-A-1/apply',
    { action_title: 'Phase shift', hours_gained: 12 },
    alphaCookie
  );
  assert.equal(ownSurgical.status, 201);
});
