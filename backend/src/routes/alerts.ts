import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../database';
import { validateBody } from '../middleware/validate';
import { getActorId, getTenantId } from './auth';

export const alertsRouter = Router();

const patchAlertSchema = z.object({
  status: z.enum(['UNREAD', 'ACKNOWLEDGED', 'RESOLVED']),
});

// GET all alerts with filters
alertsRouter.get('/', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { status, severity, asset_id, limit: lim } = req.query;

  let query = `SELECT al.*, a.asset_name, a.asset_type, a.region 
               FROM alerts al 
               LEFT JOIN assets a ON al.asset_id = a.asset_id AND a.organisation_id = al.organisation_id
               WHERE al.organisation_id = ?`;
  const params: any[] = [orgId];

  if (status) { query += ' AND al.status = ?'; params.push(status); }
  if (severity) { query += ' AND al.severity = ?'; params.push(severity); }
  if (asset_id) { query += ' AND al.asset_id = ?'; params.push(asset_id); }

  query += ' ORDER BY al.timestamp DESC';
  if (lim) { query += ' LIMIT ?'; params.push(Number(lim)); }

  const alerts = db.prepare(query).all(...params);
  const unreadCount = db.prepare("SELECT COUNT(*) as count FROM alerts WHERE organisation_id = ? AND status = 'UNREAD'").get(orgId) as any;

  res.json({ 
    data: alerts, 
    count: alerts.length, 
    unread_count: unreadCount?.count || 0,
    data_mode: 'DEMO' 
  });
});

// PATCH acknowledge/resolve alert
alertsRouter.patch('/:id', validateBody(patchAlertSchema), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const actorId = getActorId(req);
  const { status } = req.body;
  const id = req.params.id;

  const existing = db.prepare('SELECT alert_id FROM alerts WHERE alert_id = ? AND organisation_id = ?').get(id, orgId);
  if (!existing) return res.status(404).json({ error: 'Alert not found' });

  if (status === 'ACKNOWLEDGED') {
    db.prepare("UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_by = ? WHERE alert_id = ? AND organisation_id = ?").run(actorId, id, orgId);
  } else if (status === 'RESOLVED') {
    db.prepare("UPDATE alerts SET status = 'RESOLVED', resolved_at = ? WHERE alert_id = ? AND organisation_id = ?").run(new Date().toISOString(), id, orgId);
  }

  db.prepare(
    `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, 'ALERT', ?, ?)`
  ).run(orgId, new Date().toISOString(), actorId, `ALERT_${status}`, id, JSON.stringify({ status }));

  const updated = db.prepare('SELECT * FROM alerts WHERE alert_id = ? AND organisation_id = ?').get(id, orgId);
  res.json({ data: updated, data_mode: 'DEMO' });
});
