import { Router } from 'express';
import { queryAll } from '../db/query';
import { getTenantId } from './auth';

export const auditRouter = Router();

// GET tenant-scoped audit trail ("who did what")
auditRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { entity_type, entity_id, action, limit } = req.query;

    let sql = 'SELECT * FROM audit_log WHERE organisation_id = ?';
    const params: unknown[] = [orgId];

    if (entity_type) { sql += ' AND entity_type = ?'; params.push(String(entity_type)); }
    if (entity_id) { sql += ' AND entity_id = ?'; params.push(String(entity_id)); }
    if (action) { sql += ' AND action = ?'; params.push(String(action)); }

    const maxRows = Math.min(Number(limit) || 100, 500);
    sql += ' ORDER BY timestamp DESC LIMIT ?';
    params.push(maxRows);

    const rows = await queryAll(sql, params, orgId);
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    return next(err);
  }
});
