import { Router } from 'express';
import { execute, queryAll, queryOne } from '../db/query';
import { DEFAULT_RAW_RETENTION_DAYS, PHYSICAL_RANGES, QUALITY_FLAGS, QualityFlag } from '../schemas/telemetry';
import { getTelemetryStreamStatus } from '../services/telemetryStream';
import { getTenantId, requireRole } from './auth';
import { recomputeHourlyBucket, toHourBucket } from './devices';

export const sensorsRouter = Router();

// GET live Modbus-TCP & MQTT stream listener status
sensorsRouter.get('/stream/status', (_req, res) => {
  return res.json(getTelemetryStreamStatus());
});

// POST inject a hardware telemetry frame (simulates DTU Modbus/MQTT push)
sensorsRouter.post('/stream/test-frame', requireRole(['ADMIN', 'OPERATOR']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const payload = req.body || {};
    let assetId = payload.asset_id;
    if (!assetId) {
      const first = await queryOne<{ asset_id: string }>(
        "SELECT asset_id FROM assets WHERE organisation_id = ? AND asset_type = 'Transformer' LIMIT 1",
        [orgId],
        orgId
      );
      assetId = first?.asset_id;
    }
    const owned = assetId
      ? await queryOne('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?', [assetId, orgId], orgId)
      : null;
    if (!owned) {
      return res.status(404).json({ error: 'Asset not found in organisation.' });
    }

    await execute(
      `INSERT INTO sensor_readings (
        organisation_id, asset_id, quality_flag, timestamp, temperature, oil_temperature,
        hotspot_temperature, load_percent, current_unbalance, power_factor
      ) VALUES (?, ?, 'GOOD', ?, ?, ?, ?, ?, ?, ?)`,
      [
        orgId,
        assetId,
        new Date().toISOString(),
        payload.temperature ?? 44.2,
        payload.oil_temperature ?? 84.5,
        payload.hotspot_temperature ?? 94.0,
        payload.load_percent ?? 91.5,
        payload.current_unbalance ?? 11.4,
        payload.power_factor ?? 0.87,
      ],
      orgId
    );
    return res.status(201).json({ status: 'ingested', asset_id: assetId, stream: getTelemetryStreamStatus() });
  } catch (err) {
    next(err);
  }
});

const CSV_STRING_COLUMNS = new Set(['asset_id', 'timestamp', 'device_id', 'quality_flag']);

const BATCH_NUMERIC_FIELDS = [
  'temperature',
  'winding_temperature',
  'hotspot_temperature',
  'oil_temperature',
  'load_percent',
  'current_a',
  'voltage_kv',
  'power_factor',
  'harmonic_distortion',
  'current_unbalance',
  'voltage_unbalance',
] as const;

function parseCsvReadings(csvText: string): Record<string, any>[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(',').map((v) => v.trim());
    const row: Record<string, any> = {};
    headers.forEach((h, idx) => {
      const val = values[idx];
      if (val !== undefined && val !== '') {
        row[h] = CSV_STRING_COLUMNS.has(h) ? val : Number(val);
      }
    });
    return row;
  });
}

function evaluateBatchRowQuality(row: Record<string, any>): {
  effectiveQuality: QualityFlag;
  sanitized: Record<string, number | null>;
} {
  const requested = String(row.quality_flag || 'GOOD').toUpperCase() as QualityFlag;
  let effectiveQuality: QualityFlag = QUALITY_FLAGS.includes(requested) ? requested : 'GOOD';
  const sanitized: Record<string, number | null> = {};

  for (const field of BATCH_NUMERIC_FIELDS) {
    const raw = row[field];
    if (raw === undefined || raw === null || raw === '') {
      sanitized[field] = null;
      continue;
    }
    const num = Number(raw);
    if (!Number.isFinite(num)) {
      sanitized[field] = null;
      if (effectiveQuality === 'GOOD') effectiveQuality = 'SUSPECT';
      continue;
    }
    sanitized[field] = num;
    const range = PHYSICAL_RANGES[field];
    if (range && (num < range[0] || num > range[1])) {
      effectiveQuality = 'BAD';
    }
  }

  return { effectiveQuality, sanitized };
}

// POST batch telemetry ingestion (JSON array or CSV string for DTU / Smart Meter onboarding)
sensorsRouter.post('/ingest/batch', requireRole(['ADMIN', 'OPERATOR']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { readings, csv } = req.body || {};

    let rows: Record<string, any>[] = [];
    if (Array.isArray(readings)) {
      rows = readings;
    } else if (typeof csv === 'string' && csv.trim().length > 0) {
      rows = parseCsvReadings(csv);
    } else {
      return res.status(400).json({ error: 'Provide either a "readings" JSON array or a "csv" string.' });
    }

    if (rows.length === 0) {
      return res.status(400).json({ error: 'No valid telemetry rows found in payload.' });
    }

    let ingested = 0;
    let duplicates = 0;
    let skipped = 0;
    let flaggedBad = 0;
    const errors: string[] = [];
    const affectedBuckets = new Map<string, { assetId: string; bucketHour: string }>();

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const assetId = String(r.asset_id || '').trim();
      const owned = assetId
        ? await queryOne('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?', [assetId, orgId], orgId)
        : null;
      if (!assetId || !owned) {
        skipped += 1;
        errors.push(`Row ${idx + 1}: unknown or missing asset_id (${assetId || 'empty'})`);
        continue;
      }

      const rawTs = r.timestamp ? String(r.timestamp).trim() : new Date().toISOString();
      const parsedDate = new Date(rawTs);
      if (Number.isNaN(parsedDate.getTime())) {
        skipped += 1;
        errors.push(`Row ${idx + 1}: invalid timestamp (${rawTs})`);
        continue;
      }
      const isoTs = parsedDate.toISOString();

      const deviceId = r.device_id ? String(r.device_id).trim() : null;
      const rawSeq = r.sequence_number;
      const seqNum =
        rawSeq !== undefined && rawSeq !== null && rawSeq !== '' && Number.isInteger(Number(rawSeq)) && Number(rawSeq) >= 0
          ? Number(rawSeq)
          : null;

      if (deviceId && seqNum !== null) {
        const dup = await queryOne(
          'SELECT device_id FROM sensor_readings WHERE organisation_id = ? AND device_id = ? AND sequence_number = ? LIMIT 1',
          [orgId, deviceId, seqNum],
          orgId
        );
        if (dup) {
          duplicates += 1;
          continue;
        }
      }

      const { effectiveQuality, sanitized } = evaluateBatchRowQuality(r);
      if (effectiveQuality === 'BAD') flaggedBad += 1;

      await execute(
        `INSERT INTO sensor_readings (
          organisation_id, asset_id, device_id, sequence_number, quality_flag,
          timestamp, temperature, winding_temperature, hotspot_temperature,
          oil_temperature, load_percent, current_a, voltage_kv, power_factor,
          harmonic_distortion, current_unbalance, voltage_unbalance
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orgId,
          assetId,
          deviceId,
          seqNum,
          effectiveQuality,
          isoTs,
          sanitized.temperature,
          sanitized.winding_temperature,
          sanitized.hotspot_temperature,
          sanitized.oil_temperature,
          sanitized.load_percent,
          sanitized.current_a,
          sanitized.voltage_kv,
          sanitized.power_factor,
          sanitized.harmonic_distortion,
          sanitized.current_unbalance,
          sanitized.voltage_unbalance,
        ],
        orgId
      );

      const bucketHour = toHourBucket(isoTs);
      affectedBuckets.set(`${assetId}|${bucketHour}`, { assetId, bucketHour });
      ingested += 1;
    }

    for (const { assetId, bucketHour } of affectedBuckets.values()) {
      await recomputeHourlyBucket(orgId, assetId, bucketHour);
    }

    return res.status(201).json({
      status: 'ok',
      ingested,
      duplicates,
      skipped,
      flagged_bad: flaggedBad,
      errors: errors.slice(0, 10),
      mode: 'LIVE_INGEST',
    });
  } catch (err) {
    next(err);
  }
});

// GET sensor readings for an asset with time range
sensorsRouter.get('/:assetId', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { range, limit } = req.query;
    const assetId = req.params.assetId;

    const owned = await queryOne(
      'SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [assetId, orgId],
      orgId
    );
    if (!owned) return res.status(404).json({ error: 'Asset not found' });

    let hoursBack = 24;
    switch (range) {
      case '1h': hoursBack = 1; break;
      case '6h': hoursBack = 6; break;
      case '24h': hoursBack = 24; break;
      case '7d': hoursBack = 168; break;
      case '30d': hoursBack = 720; break;
      case '90d': hoursBack = 2160; break;
    }

    const since = new Date(Date.now() - hoursBack * 3600_000).toISOString();
    const maxRows = Math.min(Number(limit) || 500, 2000);

    const readings = await queryAll(
      'SELECT * FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND timestamp >= ? ORDER BY timestamp ASC LIMIT ?',
      [assetId, orgId, since, maxRows],
      orgId
    );

    res.json({
      data: readings,
      count: readings.length,
      asset_id: assetId,
      range: range || '24h',
      data_mode: 'DEMO',
    });
  } catch (err) {
    next(err);
  }
});

// GET latest reading for an asset
sensorsRouter.get('/:assetId/latest', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const reading = await queryOne(
      'SELECT * FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC LIMIT 1',
      [req.params.assetId, orgId],
      orgId
    );

    if (!reading) return res.status(404).json({ error: 'No readings found' });
    res.json({ data: reading, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET DGA (dissolved gas analysis) for an asset
sensorsRouter.get('/:assetId/dga', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { range } = req.query;
    let hoursBack = 72;
    if (range === '7d') hoursBack = 168;
    if (range === '30d') hoursBack = 720;

    const since = new Date(Date.now() - hoursBack * 3600_000).toISOString();

    const readings = await queryAll(
      `SELECT timestamp, hydrogen, methane, acetylene, ethylene, ethane, carbon_monoxide, carbon_dioxide, oil_moisture 
       FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND timestamp >= ? AND hydrogen IS NOT NULL 
       ORDER BY timestamp ASC`,
      [req.params.assetId, orgId, since],
      orgId
    );

    res.json({ data: readings, count: readings.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET bushing analytics for an asset
sensorsRouter.get('/:assetId/bushing', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const readings = await queryAll(
      `SELECT timestamp, bushing_capacitance, bushing_tandelta 
       FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND bushing_capacitance IS NOT NULL 
       ORDER BY timestamp DESC LIMIT 72`,
      [req.params.assetId, orgId],
      orgId
    );

    res.json({ data: readings.reverse(), count: readings.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET tap changer analytics for an asset
sensorsRouter.get('/:assetId/tapchanger', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const readings = await queryAll<Record<string, any>>(
      `SELECT timestamp, tap_changer_operations 
       FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND tap_changer_operations IS NOT NULL 
       ORDER BY timestamp DESC LIMIT 72`,
      [req.params.assetId, orgId],
      orgId
    );

    const totalOps = readings.reduce((sum, r) => sum + (Number(r.tap_changer_operations) || 0), 0);
    const recentOps = readings.slice(0, 24).reduce((sum, r) => sum + (Number(r.tap_changer_operations) || 0), 0);

    res.json({
      data: readings.reverse(),
      total_operations: totalOps,
      recent_24h_operations: recentOps,
      data_mode: 'DEMO',
    });
  } catch (err) {
    next(err);
  }
});

// GET hourly telemetry rollups for a tenant-scoped asset
sensorsRouter.get('/:assetId/hourly', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const owned = await queryOne(
      'SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [req.params.assetId, orgId],
      orgId
    );
    if (!owned) return res.status(404).json({ error: 'Asset not found' });

    const limit = Math.min(Number(req.query.limit) || 168, 720);
    const rows = await queryAll(
      `SELECT * FROM sensor_rollups_hourly
       WHERE organisation_id = ? AND asset_id = ?
       ORDER BY bucket_hour DESC LIMIT ?`,
      [orgId, req.params.assetId, limit],
      orgId
    );

    return res.json({ data: rows.reverse(), count: rows.length, retention_days: DEFAULT_RAW_RETENTION_DAYS });
  } catch (err) {
    next(err);
  }
});
