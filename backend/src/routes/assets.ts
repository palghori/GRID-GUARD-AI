import { Router } from 'express';
import { queryAll, queryOne, toCount } from '../db/query';
import { getTenantId } from './auth';

export const assetsRouter = Router();

// GET all assets with optional filters
assetsRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { type, region, health_status, criticality, search, sort_by, order } = req.query;

    let query = 'SELECT * FROM assets WHERE organisation_id = ?';
    const params: unknown[] = [orgId];

    if (type) { query += ' AND asset_type = ?'; params.push(type); }
    if (region) { query += ' AND region = ?'; params.push(region); }
    if (health_status) { query += ' AND health_status = ?'; params.push(health_status); }
    if (criticality) { query += ' AND criticality = ?'; params.push(criticality); }
    if (search) {
      query += ' AND (asset_id LIKE ? OR asset_name LIKE ? OR region LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s);
    }

    const validSortFields = ['asset_id', 'asset_name', 'asset_type', 'region', 'criticality', 'health_status', 'customers_served'];
    const sortField = validSortFields.includes(sort_by as string) ? sort_by : 'asset_id';
    const sortOrder = order === 'desc' ? 'DESC' : 'ASC';
    query += ` ORDER BY ${sortField} ${sortOrder}`;

    const assets = await queryAll(query, params, orgId);
    res.json({ data: assets, count: assets.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET single asset by ID
assetsRouter.get('/:id', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const asset = await queryOne<Record<string, any>>(
      'SELECT * FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [req.params.id, orgId],
      orgId
    );
    if (!asset) return res.status(404).json({ error: 'Asset not found' });

    const [latestSensor, incidentCount, openWOs, healthScore, prediction] = await Promise.all([
      queryOne('SELECT * FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC LIMIT 1', [req.params.id, orgId], orgId),
      queryOne<{ count: number | string }>('SELECT COUNT(*) as count FROM incidents WHERE asset_id = ? AND organisation_id = ?', [req.params.id, orgId], orgId),
      queryOne<{ count: number | string }>("SELECT COUNT(*) as count FROM work_orders WHERE asset_id = ? AND organisation_id = ? AND status NOT IN ('COMPLETED','CANCELLED')", [req.params.id, orgId], orgId),
      queryOne('SELECT * FROM health_scores WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC LIMIT 1', [req.params.id, orgId], orgId),
      queryOne('SELECT * FROM predictions WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC LIMIT 1', [req.params.id, orgId], orgId),
    ]);

    res.json({
      ...asset,
      latest_sensor: latestSensor,
      incident_count: toCount(incidentCount?.count),
      open_work_orders: toCount(openWOs?.count),
      health_score: healthScore,
      prediction,
      data_mode: 'DEMO',
    });
  } catch (err) {
    next(err);
  }
});

// GET asset regions (for filters)
assetsRouter.get('/meta/regions', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const regions = await queryAll<{ region: string }>(
      'SELECT DISTINCT region FROM assets WHERE organisation_id = ? ORDER BY region',
      [orgId],
      orgId
    );
    res.json({ data: regions.map((r) => r.region) });
  } catch (err) {
    next(err);
  }
});

// GET asset types (for filters)
assetsRouter.get('/meta/types', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const types = await queryAll<{ asset_type: string }>(
      'SELECT DISTINCT asset_type FROM assets WHERE organisation_id = ? ORDER BY asset_type',
      [orgId],
      orgId
    );
    res.json({ data: types.map((t) => t.asset_type) });
  } catch (err) {
    next(err);
  }
});
