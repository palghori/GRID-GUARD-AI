import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../database';
import { validateBody } from '../middleware/validate';
import {
  DEFAULT_RAW_RETENTION_DAYS,
  evaluateTelemetryQuality,
  telemetryEnvelopeSchema,
  TelemetryEnvelope,
} from '../schemas/telemetry';
import { getActorId, getTenantId, requireRole } from './auth';

export const devicesRouter = Router();
export const ingestRouter = Router();

const registerDeviceSchema = z.object({
  asset_id: z.string().trim().min(1).max(80),
  protocol: z.enum(['MQTT_TLS', 'MODBUS_TCP', 'CSV_BATCH']).default('MQTT_TLS'),
  firmware_version: z.string().trim().max(40).optional(),
});

const sweepOfflineSchema = z.object({
  stale_minutes: z.number().int().min(1).max(1440).default(15),
});

function hashDeviceKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function verifyDeviceKey(key: string, storedHash: string): boolean {
  const actual = Buffer.from(hashDeviceKey(key), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function toHourBucket(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

function recomputeHourlyBucket(db: ReturnType<typeof getDb>, orgId: string, assetId: string, bucketHour: string): void {
  const startMs = new Date(bucketHour).getTime();
  const endIso = new Date(startMs + 3600_000).toISOString();

  const agg = db
    .prepare(
      `SELECT
         COUNT(*) as reading_count,
         SUM(CASE WHEN quality_flag = 'BAD' THEN 1 ELSE 0 END) as bad_count,
         AVG(CASE WHEN quality_flag != 'BAD' THEN temperature END) as avg_temperature,
         MAX(CASE WHEN quality_flag != 'BAD' THEN temperature END) as max_temperature,
         AVG(CASE WHEN quality_flag != 'BAD' THEN load_percent END) as avg_load_percent,
         MAX(CASE WHEN quality_flag != 'BAD' THEN load_percent END) as max_load_percent,
         AVG(CASE WHEN quality_flag != 'BAD' THEN oil_temperature END) as avg_oil_temperature,
         AVG(CASE WHEN quality_flag != 'BAD' THEN current_unbalance END) as avg_unbalance
       FROM sensor_readings
       WHERE organisation_id = ? AND asset_id = ? AND timestamp >= ? AND timestamp < ?`
    )
    .get(orgId, assetId, bucketHour, endIso) as any;

  db.prepare(
    `INSERT INTO sensor_rollups_hourly (
       organisation_id, asset_id, bucket_hour, reading_count, bad_count,
       avg_temperature, max_temperature, avg_load_percent, max_load_percent,
       avg_oil_temperature, avg_unbalance
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(organisation_id, asset_id, bucket_hour) DO UPDATE SET
       reading_count = excluded.reading_count,
       bad_count = excluded.bad_count,
       avg_temperature = excluded.avg_temperature,
       max_temperature = excluded.max_temperature,
       avg_load_percent = excluded.avg_load_percent,
       max_load_percent = excluded.max_load_percent,
       avg_oil_temperature = excluded.avg_oil_temperature,
       avg_unbalance = excluded.avg_unbalance`
  ).run(
    orgId,
    assetId,
    bucketHour,
    agg?.reading_count || 0,
    agg?.bad_count || 0,
    agg?.avg_temperature ?? null,
    agg?.max_temperature ?? null,
    agg?.avg_load_percent ?? null,
    agg?.max_load_percent ?? null,
    agg?.avg_oil_temperature ?? null,
    agg?.avg_unbalance ?? null
  );
}

// ─── Device Registry (authenticated users) ──────────────────────────
devicesRouter.get('/', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const rows = db
    .prepare(
      `SELECT device_id, organisation_id, asset_id, protocol, status, firmware_version, last_seen_at, created_at
       FROM devices WHERE organisation_id = ? ORDER BY created_at DESC`
    )
    .all(orgId);
  return res.json({ data: rows, count: rows.length, retention_days: DEFAULT_RAW_RETENTION_DAYS });
});

devicesRouter.post('/', requireRole(['ADMIN', 'OPERATOR']), validateBody(registerDeviceSchema), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const actorId = getActorId(req);
  const { asset_id, protocol, firmware_version } = req.body;

  const asset = db
    .prepare('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?')
    .get(asset_id, orgId);
  if (!asset) {
    return res.status(404).json({ error: 'Asset not found in organisation.' });
  }

  const deviceId = `DEV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const rawKey = `ggd_${crypto.randomBytes(24).toString('base64url')}`;
  const keyHash = hashDeviceKey(rawKey);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO devices (device_id, organisation_id, asset_id, protocol, credential_hash, status, firmware_version, created_at)
     VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
  ).run(deviceId, orgId, asset_id, protocol, keyHash, firmware_version || '1.0.0', now);

  db.prepare(
    `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, 'DEVICE_REGISTERED', 'DEVICE', ?, ?)`
  ).run(orgId, now, actorId, deviceId, JSON.stringify({ asset_id, protocol }));

  return res.status(201).json({
    data: {
      device_id: deviceId,
      organisation_id: orgId,
      asset_id,
      protocol,
      status: 'ACTIVE',
      firmware_version: firmware_version || '1.0.0',
      created_at: now,
    },
    device_key: rawKey,
  });
});

devicesRouter.post('/:deviceId/revoke', requireRole(['ADMIN']), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const actorId = getActorId(req);
  const { deviceId } = req.params;

  const existing = db
    .prepare('SELECT device_id FROM devices WHERE device_id = ? AND organisation_id = ?')
    .get(deviceId, orgId);
  if (!existing) return res.status(404).json({ error: 'Device not found.' });

  db.prepare("UPDATE devices SET status = 'REVOKED' WHERE device_id = ? AND organisation_id = ?").run(
    deviceId,
    orgId
  );
  db.prepare(
    `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, 'DEVICE_REVOKED', 'DEVICE', ?, '{}')`
  ).run(orgId, new Date().toISOString(), actorId, deviceId);

  return res.json({ status: 'revoked', device_id: deviceId });
});

devicesRouter.post('/sweep-offline', requireRole(['ADMIN', 'OPERATOR']), validateBody(sweepOfflineSchema), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const cutoff = new Date(Date.now() - req.body.stale_minutes * 60_000).toISOString();
  const result = db
    .prepare(
      `UPDATE devices SET status = 'OFFLINE'
       WHERE organisation_id = ? AND status = 'ACTIVE' AND last_seen_at IS NOT NULL AND last_seen_at < ?`
    )
    .run(orgId, cutoff);
  return res.json({ marked_offline: result.changes, cutoff });
});

// ─── Per-Device Authenticated Telemetry Ingestion (v1 envelope) ──────
ingestRouter.post('/telemetry', validateBody(telemetryEnvelopeSchema), (req, res) => {
  const db = getDb();
  const envelope = req.body as TelemetryEnvelope;
  const headerDeviceId = String(req.headers['x-device-id'] || '').trim();
  const headerKey = String(req.headers['x-device-key'] || '').trim();

  if (!headerDeviceId || !headerKey) {
    return res.status(401).json({ error: 'X-Device-Id and X-Device-Key headers are required.' });
  }
  if (headerDeviceId !== envelope.device_id) {
    return res.status(403).json({ error: 'Header X-Device-Id does not match payload device_id.' });
  }

  const device = db.prepare('SELECT * FROM devices WHERE device_id = ?').get(headerDeviceId) as any;
  if (!device || !verifyDeviceKey(headerKey, device.credential_hash)) {
    return res.status(401).json({ error: 'Invalid device credentials.' });
  }
  if (device.status === 'REVOKED') {
    return res.status(403).json({ error: 'Device credential has been revoked.' });
  }
  if (device.asset_id && device.asset_id !== envelope.asset_id) {
    return res.status(403).json({ error: 'Device is not authorized to publish for this asset_id.' });
  }

  const orgId = device.organisation_id;
  const existingSeq = db
    .prepare(
      'SELECT id FROM sensor_readings WHERE organisation_id = ? AND device_id = ? AND sequence_number = ?'
    )
    .get(orgId, envelope.device_id, envelope.sequence_number);

  if (existingSeq) {
    return res.status(200).json({
      status: 'duplicate',
      accepted: false,
      device_id: envelope.device_id,
      sequence_number: envelope.sequence_number,
    });
  }

  const latestExisting = db
    .prepare(
      'SELECT timestamp FROM sensor_readings WHERE organisation_id = ? AND asset_id = ? ORDER BY timestamp DESC LIMIT 1'
    )
    .get(orgId, envelope.asset_id) as { timestamp?: string } | undefined;

  const isLate = Boolean(
    latestExisting?.timestamp && new Date(envelope.timestamp).getTime() < new Date(latestExisting.timestamp).getTime()
  );

  const { effectiveQuality, issues } = evaluateTelemetryQuality(envelope);
  const m = (key: string) => envelope.measurements[key]?.value ?? null;

  const ingestTx = db.transaction(() => {
    db.prepare(
      `INSERT INTO sensor_readings (
         organisation_id, asset_id, device_id, sequence_number, quality_flag,
         timestamp, temperature, winding_temperature, hotspot_temperature,
         oil_temperature, load_percent, current_a, voltage_kv, power_factor,
         harmonic_distortion, current_unbalance, voltage_unbalance, oil_moisture, hydrogen
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orgId,
      envelope.asset_id,
      envelope.device_id,
      envelope.sequence_number,
      effectiveQuality,
      envelope.timestamp,
      m('temperature'),
      m('winding_temperature'),
      m('hotspot_temperature'),
      m('oil_temperature'),
      m('load_percent'),
      m('current_a'),
      m('voltage_kv'),
      m('power_factor'),
      m('harmonic_distortion'),
      m('current_unbalance'),
      m('voltage_unbalance'),
      m('oil_moisture'),
      m('hydrogen')
    );

    const bucketHour = toHourBucket(envelope.timestamp);
    recomputeHourlyBucket(db, orgId, envelope.asset_id, bucketHour);

    db.prepare("UPDATE devices SET status = 'ACTIVE', last_seen_at = ? WHERE device_id = ? AND organisation_id = ?").run(
      new Date().toISOString(),
      envelope.device_id,
      orgId
    );
  });

  ingestTx();

  return res.status(201).json({
    status: 'accepted',
    accepted: true,
    device_id: envelope.device_id,
    sequence_number: envelope.sequence_number,
    quality_flag: effectiveQuality,
    late: isLate,
    quality_issues: issues,
  });
});
