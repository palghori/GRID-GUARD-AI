import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../database';
import { validateBody } from '../middleware/validate';
import { getTenantId } from './auth';

export const thresholdsRouter = Router();

const updateThresholdSchema = z.object({
  watch_low: z.number().nullable().optional(),
  watch_high: z.number().nullable().optional(),
  warning_low: z.number().nullable().optional(),
  warning_high: z.number().nullable().optional(),
  critical_low: z.number().nullable().optional(),
  critical_high: z.number().nullable().optional(),
});

// GET all thresholds
thresholdsRouter.get('/', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { asset_type } = req.query;

  let query = 'SELECT * FROM thresholds WHERE organisation_id = ?';
  const params: any[] = [orgId];
  if (asset_type) { query += ' AND asset_type = ?'; params.push(asset_type); }

  const thresholds = db.prepare(query).all(...params);
  res.json({ data: thresholds, count: thresholds.length });
});

// PUT update a threshold
thresholdsRouter.put('/:id', validateBody(updateThresholdSchema), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { watch_low, watch_high, warning_low, warning_high, critical_low, critical_high } = req.body;
  const id = req.params.id;

  const existing = db.prepare('SELECT id FROM thresholds WHERE id = ? AND organisation_id = ?').get(id, orgId);
  if (!existing) return res.status(404).json({ error: 'Threshold not found' });

  db.prepare(
    `UPDATE thresholds SET watch_low = ?, watch_high = ?, warning_low = ?, warning_high = ?, critical_low = ?, critical_high = ? WHERE id = ? AND organisation_id = ?`
  ).run(watch_low ?? null, watch_high ?? null, warning_low ?? null, warning_high ?? null, critical_low ?? null, critical_high ?? null, id, orgId);

  const updated = db.prepare('SELECT * FROM thresholds WHERE id = ? AND organisation_id = ?').get(id, orgId);
  res.json({ data: updated });
});
