import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { execute, queryAll, queryOne, toCount } from '../db/query';
import { validateBody } from '../middleware/validate';
import {
  DEFAULT_RAW_RETENTION_DAYS,
  evaluateTelemetryQuality,
  telemetryEnvelopeSchema,
  TelemetryEnvelope,
} from '../schemas/telemetry';
import { evaluateTelemetryForAlerts } from '../services/alertEngine';
import { getActorId, getTenantId, requireRole } from './auth';

export const devicesRouter = Router();
export const ingestRouter = Router();

export interface IngestResult {
  httpStatus: number;
  body: Record<string, any>;
}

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

export function toHourBucket(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

export async function recomputeHourlyBucket(orgId: string, assetId: string, bucketHour: string): Promise<void> {
  const startMs = new Date(bucketHour).getTime();
  const endIso = new Date(startMs + 3600_000).toISOString();

  const agg = await queryOne<Record<string, any>>(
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
     WHERE organisation_id = ? AND asset_id = ? AND timestamp >= ? AND timestamp < ?`,
    [orgId, assetId, bucketHour, endIso],
    orgId
  );

  await execute(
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
       avg_unbalance = excluded.avg_unbalance`,
    [
      orgId,
      assetId,
      bucketHour,
      toCount(agg?.reading_count),
      toCount(agg?.bad_count),
      agg?.avg_temperature ?? null,
      agg?.max_temperature ?? null,
      agg?.avg_load_percent ?? null,
      agg?.max_load_percent ?? null,
      agg?.avg_oil_temperature ?? null,
      agg?.avg_unbalance ?? null,
    ],
    orgId
  );
}

/**
 * Single shared idempotent ingestion path for BOTH HTTP (/api/v1/ingest/telemetry)
 * and MQTT broker worker (gridguard/<org>/devices/<deviceId>/telemetry).
 */
export async function ingestTelemetryEnvelope(params: {
  headerDeviceId: string;
  headerKey: string;
  expectedOrgId?: string;
  envelope: TelemetryEnvelope;
}): Promise<IngestResult> {
  const { headerDeviceId, headerKey, expectedOrgId, envelope } = params;

  if (!headerDeviceId || !headerKey) {
    return { httpStatus: 401, body: { error: 'X-Device-Id and X-Device-Key headers are required.' } };
  }
  if (headerDeviceId !== envelope.device_id) {
    return { httpStatus: 403, body: { error: 'Header X-Device-Id does not match payload device_id.' } };
  }

  const device = await queryOne<Record<string, any>>(
    'SELECT * FROM devices WHERE device_id = ?',
    [headerDeviceId]
  );
  if (!device || !verifyDeviceKey(headerKey, device.credential_hash)) {
    return { httpStatus: 401, body: { error: 'Invalid device credentials.' } };
  }
  if (expectedOrgId && device.organisation_id !== expectedOrgId) {
    return { httpStatus: 403, body: { error: 'Device does not belong to topic organisation.' } };
  }
  if (device.status === 'REVOKED') {
    return { httpStatus: 403, body: { error: 'Device credential has been revoked.' } };
  }
  if (device.asset_id && device.asset_id !== envelope.asset_id) {
    return { httpStatus: 403, body: { error: 'Device is not authorized to publish for this asset_id.' } };
  }

  const orgId = device.organisation_id;
  const existingSeq = await queryOne(
    'SELECT device_id FROM sensor_readings WHERE organisation_id = ? AND device_id = ? AND sequence_number = ? LIMIT 1',
    [orgId, envelope.device_id, envelope.sequence_number],
    orgId
  );

  if (existingSeq) {
    return {
      httpStatus: 200,
      body: {
        status: 'duplicate',
        accepted: false,
        device_id: envelope.device_id,
        sequence_number: envelope.sequence_number,
      },
    };
  }

  const latestExisting = await queryOne<{ timestamp?: string }>(
    'SELECT timestamp FROM sensor_readings WHERE organisation_id = ? AND asset_id = ? ORDER BY timestamp DESC LIMIT 1',
    [orgId, envelope.asset_id],
    orgId
  );

  const isLate = Boolean(
    latestExisting?.timestamp && new Date(envelope.timestamp).getTime() < new Date(latestExisting.timestamp).getTime()
  );

  const { effectiveQuality, issues } = evaluateTelemetryQuality(envelope);
  const m = (key: string) => envelope.measurements[key]?.value ?? null;

  await execute(
    `INSERT INTO sensor_readings (
       organisation_id, asset_id, device_id, sequence_number, quality_flag,
       timestamp, temperature, winding_temperature, hotspot_temperature,
       oil_temperature, load_percent, current_a, voltage_kv, power_factor,
       harmonic_distortion, current_unbalance, voltage_unbalance, oil_moisture, hydrogen
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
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
      m('hydrogen'),
    ],
    orgId
  );

  const bucketHour = toHourBucket(envelope.timestamp);
  await recomputeHourlyBucket(orgId, envelope.asset_id, bucketHour);

  await execute(
    "UPDATE devices SET status = 'ACTIVE', last_seen_at = ? WHERE device_id = ? AND organisation_id = ?",
    [new Date().toISOString(), envelope.device_id, orgId],
    orgId
  );

  let alertsSummary: { created: string[]; suppressed: string[]; escalated: string[] } = {
    created: [],
    suppressed: [],
    escalated: [],
  };
  try {
    alertsSummary = await evaluateTelemetryForAlerts({
      organisationId: orgId,
      envelope,
      effectiveQuality,
    });
  } catch (err) {
    console.warn('[ALERTS] Evaluation skipped:', err instanceof Error ? err.message : err);
  }

  return {
    httpStatus: 201,
    body: {
      status: 'accepted',
      accepted: true,
      device_id: envelope.device_id,
      sequence_number: envelope.sequence_number,
      quality_flag: effectiveQuality,
      late: isLate,
      quality_issues: issues,
      alerts: alertsSummary,
    },
  };
}

// ─── Pipeline Health Summary (tenant-scoped) ────────────────────────
devicesRouter.get('/health', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const since24h = new Date(Date.now() - 24 * 3600_000).toISOString();

    const [deviceCounts, readingCounts, badCounts, rollupCounts] = await Promise.all([
      queryOne<Record<string, any>>(
        `SELECT
           COUNT(*) as total_devices,
           SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) as active_devices,
           SUM(CASE WHEN status = 'OFFLINE' THEN 1 ELSE 0 END) as offline_devices,
           SUM(CASE WHEN status = 'REVOKED' THEN 1 ELSE 0 END) as revoked_devices
         FROM devices WHERE organisation_id = ?`,
        [orgId],
        orgId
      ),
      queryOne<{ c: number | string }>(
        'SELECT COUNT(*) as c FROM sensor_readings WHERE organisation_id = ? AND timestamp >= ?',
        [orgId, since24h],
        orgId
      ),
      queryOne<{ c: number | string }>(
        "SELECT COUNT(*) as c FROM sensor_readings WHERE organisation_id = ? AND timestamp >= ? AND quality_flag = 'BAD'",
        [orgId, since24h],
        orgId
      ),
      queryOne<{ c: number | string }>(
        'SELECT COUNT(*) as c FROM sensor_rollups_hourly WHERE organisation_id = ?',
        [orgId],
        orgId
      ),
    ]);

    return res.json({
      total_devices: toCount(deviceCounts?.total_devices),
      active_devices: toCount(deviceCounts?.active_devices),
      offline_devices: toCount(deviceCounts?.offline_devices),
      revoked_devices: toCount(deviceCounts?.revoked_devices),
      readings_last_24h: toCount(readingCounts?.c),
      bad_readings_last_24h: toCount(badCounts?.c),
      hourly_rollups_total: toCount(rollupCounts?.c),
      retention_days: DEFAULT_RAW_RETENTION_DAYS,
      mqtt_worker_enabled: process.env.MQTT_WORKER_ENABLED === 'true',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return next(err);
  }
});

// ─── Device Registry (authenticated users) ──────────────────────────
devicesRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const rows = await queryAll(
      `SELECT device_id, organisation_id, asset_id, protocol, status, firmware_version, last_seen_at, created_at
       FROM devices WHERE organisation_id = ? ORDER BY created_at DESC`,
      [orgId],
      orgId
    );
    return res.json({ data: rows, count: rows.length, retention_days: DEFAULT_RAW_RETENTION_DAYS });
  } catch (err) {
    return next(err);
  }
});

devicesRouter.post('/', requireRole(['ADMIN', 'OPERATOR']), validateBody(registerDeviceSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { asset_id, protocol, firmware_version } = req.body;

    const asset = await queryOne(
      'SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [asset_id, orgId],
      orgId
    );
    if (!asset) {
      return res.status(404).json({ error: 'Asset not found in organisation.' });
    }

    const deviceId = `DEV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const rawKey = `ggd_${crypto.randomBytes(24).toString('base64url')}`;
    const keyHash = hashDeviceKey(rawKey);
    const now = new Date().toISOString();

    await execute(
      `INSERT INTO devices (device_id, organisation_id, asset_id, protocol, credential_hash, status, firmware_version, created_at)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
      [deviceId, orgId, asset_id, protocol, keyHash, firmware_version || '1.0.0', now],
      orgId
    );

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'DEVICE_REGISTERED', 'DEVICE', ?, ?)`,
      [orgId, now, actorId, deviceId, JSON.stringify({ asset_id, protocol })],
      orgId
    );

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
  } catch (err) {
    return next(err);
  }
});

devicesRouter.post('/:deviceId/revoke', requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { deviceId } = req.params;

    const existing = await queryOne(
      'SELECT device_id FROM devices WHERE device_id = ? AND organisation_id = ?',
      [deviceId, orgId],
      orgId
    );
    if (!existing) return res.status(404).json({ error: 'Device not found.' });

    await execute(
      "UPDATE devices SET status = 'REVOKED' WHERE device_id = ? AND organisation_id = ?",
      [deviceId, orgId],
      orgId
    );
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'DEVICE_REVOKED', 'DEVICE', ?, '{}')`,
      [orgId, new Date().toISOString(), actorId, deviceId],
      orgId
    );

    return res.json({ status: 'revoked', device_id: deviceId });
  } catch (err) {
    return next(err);
  }
});

devicesRouter.post('/sweep-offline', requireRole(['ADMIN', 'OPERATOR']), validateBody(sweepOfflineSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const cutoff = new Date(Date.now() - req.body.stale_minutes * 60_000).toISOString();
    const result = await execute(
      `UPDATE devices SET status = 'OFFLINE'
       WHERE organisation_id = ? AND status = 'ACTIVE' AND last_seen_at IS NOT NULL AND last_seen_at < ?`,
      [orgId, cutoff],
      orgId
    );
    return res.json({ marked_offline: result.changes, cutoff });
  } catch (err) {
    return next(err);
  }
});

// ─── Per-Device Authenticated Telemetry Ingestion (v1 envelope) ──────
ingestRouter.post('/telemetry', validateBody(telemetryEnvelopeSchema), async (req, res, next) => {
  try {
    const result = await ingestTelemetryEnvelope({
      headerDeviceId: String(req.headers['x-device-id'] || '').trim(),
      headerKey: String(req.headers['x-device-key'] || '').trim(),
      envelope: req.body as TelemetryEnvelope,
    });
    return res.status(result.httpStatus).json(result.body);
  } catch (err) {
    return next(err);
  }
});
