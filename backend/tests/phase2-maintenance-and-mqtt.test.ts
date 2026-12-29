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
import { devicesRouter } from '../src/routes/devices';
import { getMqttWorkerStatus, parseMqttTopic, processMqttTelemetryMessage } from '../src/services/mqttWorker';
import { buildScenarioEnvelope } from '../src/simulator';

let server: http.Server;
let baseUrl: string;
let adminCookie = '';
const deviceId = 'DEV-MQTT-01';
const deviceKey = 'ggd_mqtt_secret_key_123';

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
     VALUES ('ORG-MQTT', 'MQTT Utility', 'mqtt-utility', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?),
            ('ORG-OTHER', 'Other Utility', 'other-utility', 'STANDARD', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now, now);

  db.prepare(
    `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
     VALUES ('U-MQTT', 'ORG-MQTT', 'MQTT Admin', 'mqtt@test.in', ?, 'ADMIN', 'West', ?)`
  ).run(hashPassword('MqttPass!1234'), now);

  db.prepare(
    `INSERT INTO assets (asset_id, organisation_id, asset_name, asset_type, latitude, longitude, region, criticality, customers_served, health_status)
     VALUES ('DT-MQTT-01', 'ORG-MQTT', 'MQTT DT 1', 'Transformer', 23.0, 72.5, 'West', 'HIGH', 800, 'HEALTHY')`
  ).run();

  db.prepare(
    `INSERT INTO devices (device_id, organisation_id, asset_id, protocol, credential_hash, status, firmware_version, last_seen_at, created_at)
     VALUES (?, 'ORG-MQTT', 'DT-MQTT-01', 'MQTT_TLS', ?, 'ACTIVE', '2.0.0', ?, ?)`
  ).run(deviceId, keyHash, now, now);

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/devices', requireAuth, devicesRouter);

  server = app.listen(0);
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'mqtt@test.in', password: 'MqttPass!1234' }),
  });
  adminCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
});

after(() => {
  server?.close();
  closeDb();
});

test('parseMqttTopic validates standard gridguard telemetry topic shape', () => {
  assert.deepEqual(parseMqttTopic('gridguard/ORG-MQTT/devices/DEV-MQTT-01/telemetry'), {
    organisationId: 'ORG-MQTT',
    deviceId: 'DEV-MQTT-01',
  });
  assert.equal(parseMqttTopic('invalid/topic'), null);
  assert.equal(parseMqttTopic('gridguard/ORG-MQTT/devices/DEV-MQTT-01/commands'), null);
});

test('processMqttTelemetryMessage authenticates, deduplicates, blocks cross-org, and flags BAD values', async () => {
  const topic = `gridguard/ORG-MQTT/devices/${deviceId}/telemetry`;
  const env = buildScenarioEnvelope('overload', deviceId, 'DT-MQTT-01', 501);

  // Wrong org in topic -> 403
  const crossOrg = await processMqttTelemetryMessage(
    `gridguard/ORG-OTHER/devices/${deviceId}/telemetry`,
    JSON.stringify({ ...env, device_key: deviceKey })
  );
  assert.equal(crossOrg.httpStatus, 403);

  // Invalid device key -> 401
  const badKey = await processMqttTelemetryMessage(topic, JSON.stringify({ ...env, device_key: 'ggd_bad' }));
  assert.equal(badKey.httpStatus, 401);

  // Valid MQTT message -> 201 accepted
  const ok = await processMqttTelemetryMessage(topic, JSON.stringify({ ...env, device_key: deviceKey }));
  assert.equal(ok.httpStatus, 201);
  assert.equal(ok.body.status, 'accepted');

  // Replay duplicate -> 200 duplicate
  const dup = await processMqttTelemetryMessage(topic, JSON.stringify({ ...env, device_key: deviceKey }));
  assert.equal(dup.httpStatus, 200);
  assert.equal(dup.body.status, 'duplicate');

  // Bad physical reading -> 201 flagged BAD
  const badReading = buildScenarioEnvelope('sensor_failure', deviceId, 'DT-MQTT-01', 502);
  const badRes = await processMqttTelemetryMessage(topic, JSON.stringify({ ...badReading, device_key: deviceKey }));
  assert.equal(badRes.httpStatus, 201);
  assert.equal(badRes.body.quality_flag, 'BAD');
});

test('GET /api/v1/devices/health reports tenant-scoped pipeline metrics', async () => {
  const res = await fetch(`${baseUrl}/api/v1/devices/health`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(res.status, 200);
  const json = (await res.json()) as any;
  assert.equal(json.total_devices, 1);
  assert.equal(json.active_devices, 1);
  assert.equal(json.readings_last_24h, 2);
  assert.equal(json.bad_readings_last_24h, 1);
  assert.ok(json.hourly_rollups_total >= 1);
});

test('getMqttWorkerStatus exposes safe non-secret state', () => {
  const status = getMqttWorkerStatus();
  assert.equal(status.topic_filter, 'gridguard/+/devices/+/telemetry');
  assert.equal('password' in status, false);
  assert.equal('username' in status, false);
});
