import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';

process.env.DB_PATH = process.env.DB_PATH || ':memory:';
process.env.AUTH_SECRET = 'test-only-auth-secret-0123456789abcdef';
process.env.DEMO_USER_PASSWORD = 'test-only-seed-password';

import { initializeDatabase, getDb, closeDb } from '../src/database';
import { ingestRouter } from '../src/routes/devices';
import { enforceRawRetention, markOfflineDevices } from '../src/services/maintenance';
import { runSoakTest, SoakDevice } from '../src/simulator';
import { checkDatabaseHealth, getDatabaseDriver } from '../src/db/adapter';

let server: http.Server;
let baseUrl: string;
const soakDevices: SoakDevice[] = [];

before(() => {
  initializeDatabase();
  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ('ORG-SOAK', 'Soak Utility', 'soak-utility', 'ENTERPRISE', 'ap-south-1', 'ACTIVE', ?)`
  ).run(now);

  const insertAsset = db.prepare(
    `INSERT INTO assets (asset_id, organisation_id, asset_name, asset_type, latitude, longitude, region, criticality, customers_served, health_status)
     VALUES (?, 'ORG-SOAK', ?, 'Transformer', 23.0, 72.5, 'West', 'HIGH', 100, 'HEALTHY')`
  );
  const insertDevice = db.prepare(
    `INSERT INTO devices (device_id, organisation_id, asset_id, protocol, credential_hash, status, firmware_version, last_seen_at, created_at)
     VALUES (?, 'ORG-SOAK', ?, 'MQTT_TLS', ?, 'ACTIVE', '1.0.0', ?, ?)`
  );

  // Register 500 simulated transformers + devices for the Phase 2 soak test
  const seedTx = db.transaction(() => {
    for (let i = 1; i <= 500; i++) {
      const assetId = `DT-SOAK-${String(i).padStart(3, '0')}`;
      const deviceId = `DEV-SOAK-${String(i).padStart(3, '0')}`;
      const rawKey = `ggd_soak_${i}`;
      const hash = crypto.createHash('sha256').update(rawKey).digest('hex');
      insertAsset.run(assetId, `Soak DT ${i}`);
      insertDevice.run(deviceId, assetId, hash, now, now);
      soakDevices.push({ device_id: deviceId, asset_id: assetId, device_key: rawKey });
    }
  });
  seedTx();

  const app = express();
  app.use(express.json());
  app.use('/api/v1/ingest', ingestRouter);

  server = app.listen(0);
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(() => {
  server?.close();
  closeDb();
});

test('500-device soak test replays forced disconnects with zero lost readings', async () => {
  const summary = await runSoakTest({
    ingestUrl: `${baseUrl}/api/v1/ingest/telemetry`,
    devices: soakDevices,
    ticks: 3,
    disconnectRate: 0.2,
    concurrency: 50,
    startSeq: 1000,
  });

  assert.equal(summary.devices, 500);
  assert.equal(summary.generated, 1500);
  assert.ok(summary.buffered_offline > 0, 'Expected some forced offline buffers');
  assert.equal(summary.replayed, summary.buffered_offline);
  assert.equal(summary.accepted, 1500);
  assert.equal(summary.failed, 0);
  assert.equal(summary.lost, 0);
});

test('markOfflineDevices flags stale active devices without touching fresh or revoked devices', async () => {
  const db = getDb();
  const staleTs = new Date(Date.now() - 45 * 60_000).toISOString();
  const freshTs = new Date().toISOString();

  db.prepare("UPDATE devices SET status = 'ACTIVE', last_seen_at = ? WHERE device_id = 'DEV-SOAK-001'").run(staleTs);
  db.prepare("UPDATE devices SET status = 'ACTIVE', last_seen_at = ? WHERE device_id = 'DEV-SOAK-002'").run(freshTs);
  db.prepare("UPDATE devices SET status = 'REVOKED', last_seen_at = ? WHERE device_id = 'DEV-SOAK-003'").run(staleTs);

  const res = await markOfflineDevices(15);
  assert.ok(res.marked >= 1);

  const statuses = new Map(
    (
      db
        .prepare("SELECT device_id, status FROM devices WHERE device_id IN ('DEV-SOAK-001','DEV-SOAK-002','DEV-SOAK-003')")
        .all() as Array<{ device_id: string; status: string }>
    ).map((r) => [r.device_id, r.status])
  );
  assert.equal(statuses.get('DEV-SOAK-001'), 'OFFLINE');
  assert.equal(statuses.get('DEV-SOAK-002'), 'ACTIVE');
  assert.equal(statuses.get('DEV-SOAK-003'), 'REVOKED');
});

test('enforceRawRetention purges old rows only when an hourly rollup exists', async () => {
  const db = getDb();
  const oldTs = '2020-01-01T10:15:00.000Z';
  const oldBucket = '2020-01-01T10:00:00.000Z';
  const unrolledTs = '2020-01-02T10:15:00.000Z';

  db.prepare(
    `INSERT INTO sensor_readings (organisation_id, asset_id, device_id, sequence_number, quality_flag, timestamp, temperature)
     VALUES ('ORG-SOAK', 'DT-SOAK-001', 'DEV-SOAK-001', 90001, 'GOOD', ?, 40.0),
            ('ORG-SOAK', 'DT-SOAK-001', 'DEV-SOAK-001', 90002, 'GOOD', ?, 41.0)`
  ).run(oldTs, unrolledTs);

  db.prepare(
    `INSERT OR REPLACE INTO sensor_rollups_hourly (organisation_id, asset_id, bucket_hour, reading_count, bad_count, avg_temperature)
     VALUES ('ORG-SOAK', 'DT-SOAK-001', ?, 1, 0, 40.0)`
  ).run(oldBucket);

  const res = await enforceRawRetention(90);
  assert.equal(res.deleted, 1);

  const remainingOld = db
    .prepare("SELECT sequence_number FROM sensor_readings WHERE sequence_number IN (90001, 90002) ORDER BY sequence_number")
    .all() as Array<{ sequence_number: number }>;
  assert.deepEqual(
    remainingOld.map((r) => r.sequence_number),
    [90002]
  );
});

test('database adapter switches cleanly via DATABASE_URL without crashing', async () => {
  const prev = process.env.DATABASE_URL;
  try {
    delete process.env.DATABASE_URL;
    assert.equal(getDatabaseDriver(), 'sqlite');
    const sqliteHealth = await checkDatabaseHealth();
    assert.equal(sqliteHealth.driver, 'sqlite');
    assert.equal(sqliteHealth.ok, true);

    process.env.DATABASE_URL = 'postgresql://user:pass@127.0.0.1:59999/gridguard';
    assert.equal(getDatabaseDriver(), 'postgres');
    const pgHealth = await checkDatabaseHealth();
    assert.equal(pgHealth.driver, 'postgres');
    assert.equal(pgHealth.ok, false);
    assert.ok(typeof pgHealth.error === 'string' && pgHealth.error.length > 0, 'Expected descriptive postgres error');
  } finally {
    if (prev === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prev;
  }
});
