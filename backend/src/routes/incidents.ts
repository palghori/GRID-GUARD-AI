import { Router } from 'express';
import { queryAll } from '../db/query';
import { getTenantId } from './auth';

export const incidentsRouter = Router();

// GET all incidents with filters
incidentsRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { asset_id, severity, type, limit: lim } = req.query;

    let query =
      'SELECT i.*, a.asset_name, a.asset_type, a.region FROM incidents i JOIN assets a ON i.asset_id = a.asset_id AND a.organisation_id = i.organisation_id WHERE i.organisation_id = ?';
    const params: unknown[] = [orgId];

    if (asset_id) { query += ' AND i.asset_id = ?'; params.push(asset_id); }
    if (severity) { query += ' AND i.severity = ?'; params.push(severity); }
    if (type) { query += ' AND i.incident_type = ?'; params.push(type); }

    query += ' ORDER BY i.timestamp DESC';
    if (lim) { query += ' LIMIT ?'; params.push(Number(lim)); }

    const incidents = await queryAll(query, params, orgId);
    res.json({ data: incidents, count: incidents.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET incident timeline for a specific asset
incidentsRouter.get('/timeline/:assetId', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const incidents = await queryAll(
      'SELECT * FROM incidents WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC',
      [req.params.assetId, orgId],
      orgId
    );
    res.json({ data: incidents, count: incidents.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});
