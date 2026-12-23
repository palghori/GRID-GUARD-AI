import { Router } from 'express';
import { getDb } from '../database';
import { getTelemetryStreamStatus, ingestHardwareReading } from '../services/telemetryStream';
import { getTenantId, requireRole } from './auth';

export const sensorsRouter = Router();

// GET live Modbus-TCP & MQTT stream listener status
sensorsRouter.get('/stream/status', (_req, res) => {
  return res.json(getTelemetryStreamStatus());
});

// POST inject a hardware telemetry frame (simulates DTU Modbus/MQTT push)
sensorsRouter.post('/stream/test-frame', requireRole(['ADMIN', 'OPERATOR']), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const payload = req.body || {};
  let assetId = payload.asset_id;
  if (!assetId) {
    const first = db.prepare("SELECT asset_id FROM assets WHERE organisation_id = ? AND asset_type = 'Transformer' LIMIT 1").get(orgId) as any;
    assetId = first?.asset_id;
  }
  const owned = assetId
    ? db.prepare('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?').get(assetId, orgId)
    : null;
  if (!owned) {
    return res.status(404).json({ error: 'Asset not found in organisation.' });
  }
  const ok = ingestHardwareReading({
    asset_id: assetId,
    organisation_id: orgId,
    temperature: payload.temperature ?? 44.2,
    oil_temperature: payload.oil_temperature ?? 84.5,
    hotspot_temperature: payload.hotspot_temperature ?? 94.0,
    load_percent: payload.load_percent ?? 91.5,
    current_unbalance: payload.current_unbalance ?? 11.4,
    power_factor: payload.power_factor ?? 0.87,
  });
  if (!ok) {
    return res.status(400).json({ error: 'Unable to ingest hardware frame; verify asset_id.' });
  }
  return res.status(201).json({ status: 'ingested', stream: getTelemetryStreamStatus() });
});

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
        row[h] = h === 'asset_id' || h === 'timestamp' ? val : Number(val);
      }
    });
    return row;
  });
}

// POST batch telemetry ingestion (JSON array or CSV string for DTU / Smart Meter onboarding)
sensorsRouter.post('/ingest/batch', requireRole(['ADMIN', 'OPERATOR']), (req, res) => {
  const db = getDb();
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

  const checkAsset = db.prepare('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?');
  const insertReading = db.prepare(
    `INSERT INTO sensor_readings (
      organisation_id, asset_id, device_id, sequence_number, quality_flag,
      timestamp, temperature, winding_temperature, hotspot_temperature,
      oil_temperature, load_percent, current_a, voltage_kv, power_factor,
      harmonic_distortion, current_unbalance, voltage_unbalance
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let ingested = 0;
  let skipped = 0;
  const errors: string[] = [];

  const runBatch = db.transaction((items: Record<string, any>[]) => {
    items.forEach((r, idx) => {
      const assetId = r.asset_id;
      if (!assetId || !checkAsset.get(assetId, orgId)) {
        skipped += 1;
        errors.push(`Row ${idx + 1}: unknown or missing asset_id (${assetId || 'empty'})`);
        return;
      }
      insertReading.run(
        orgId,
        assetId,
        r.device_id ?? null,
        r.sequence_number ?? null,
        r.quality_flag || 'GOOD',
        r.timestamp || new Date().toISOString(),
        r.temperature ?? null,
        r.winding_temperature ?? null,
        r.hotspot_temperature ?? null,
        r.oil_temperature ?? null,
        r.load_percent ?? null,
        r.current_a ?? null,
        r.voltage_kv ?? null,
        r.power_factor ?? null,
        r.harmonic_distortion ?? null,
        r.current_unbalance ?? null,
        r.voltage_unbalance ?? null
      );
      ingested += 1;
    });
  });

  runBatch(rows);

  return res.status(201).json({
    status: 'ok',
    ingested,
    skipped,
    errors: errors.slice(0, 10),
    mode: 'LIVE_INGEST',
  });
});

// GET sensor readings for an asset with time range
sensorsRouter.get('/:assetId', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { range, limit } = req.query;
  const assetId = req.params.assetId;

  const owned = db.prepare('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?').get(assetId, orgId);
  if (!owned) return res.status(404).json({ error: 'Asset not found' });

  // Calculate time filter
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

  const readings = db.prepare(
    `SELECT * FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND timestamp >= ? ORDER BY timestamp ASC LIMIT ?`
  ).all(assetId, orgId, since, maxRows);

  res.json({ 
    data: readings, 
    count: readings.length, 
    asset_id: assetId,
    range: range || '24h',
    data_mode: 'DEMO' 
  });
});

// GET latest reading for an asset
sensorsRouter.get('/:assetId/latest', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const reading = db.prepare(
    'SELECT * FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC LIMIT 1'
  ).get(req.params.assetId, orgId);

  if (!reading) return res.status(404).json({ error: 'No readings found' });
  res.json({ data: reading, data_mode: 'DEMO' });
});

// GET DGA (dissolved gas analysis) for an asset
sensorsRouter.get('/:assetId/dga', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { range } = req.query;
  let hoursBack = 72;
  if (range === '7d') hoursBack = 168;
  if (range === '30d') hoursBack = 720;

  const since = new Date(Date.now() - hoursBack * 3600_000).toISOString();

  const readings = db.prepare(
    `SELECT timestamp, hydrogen, methane, acetylene, ethylene, ethane, carbon_monoxide, carbon_dioxide, oil_moisture 
     FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND timestamp >= ? AND hydrogen IS NOT NULL 
     ORDER BY timestamp ASC`
  ).all(req.params.assetId, orgId, since);

  res.json({ data: readings, count: readings.length, data_mode: 'DEMO' });
});

// GET bushing analytics for an asset
sensorsRouter.get('/:assetId/bushing', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const readings = db.prepare(
    `SELECT timestamp, bushing_capacitance, bushing_tandelta 
     FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND bushing_capacitance IS NOT NULL 
     ORDER BY timestamp DESC LIMIT 72`
  ).all(req.params.assetId, orgId);

  res.json({ data: readings.reverse(), count: readings.length, data_mode: 'DEMO' });
});

// GET tap changer analytics for an asset
sensorsRouter.get('/:assetId/tapchanger', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const readings = db.prepare(
    `SELECT timestamp, tap_changer_operations 
     FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? AND tap_changer_operations IS NOT NULL 
     ORDER BY timestamp DESC LIMIT 72`
  ).all(req.params.assetId, orgId);

  // Calculate total operations and rate
  const totalOps = (readings as any[]).reduce((sum, r) => sum + (r.tap_changer_operations || 0), 0);
  const recentOps = (readings as any[]).slice(0, 24).reduce((sum, r) => sum + (r.tap_changer_operations || 0), 0);

  res.json({ 
    data: readings.reverse(), 
    total_operations: totalOps,
    recent_24h_operations: recentOps,
    data_mode: 'DEMO' 
  });
});

// GET hourly telemetry rollups for a tenant-scoped asset
sensorsRouter.get('/:assetId/hourly', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const owned = db
    .prepare('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?')
    .get(req.params.assetId, orgId);
  if (!owned) return res.status(404).json({ error: 'Asset not found' });

  const limit = Math.min(Number(req.query.limit) || 168, 720);
  const rows = db
    .prepare(
      `SELECT * FROM sensor_rollups_hourly
       WHERE organisation_id = ? AND asset_id = ?
       ORDER BY bucket_hour DESC LIMIT ?`
    )
    .all(orgId, req.params.assetId, limit);

  return res.json({ data: rows.reverse(), count: rows.length, retention_days: 90 });
});
