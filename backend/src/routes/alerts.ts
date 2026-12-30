import { Router } from 'express';
import { z } from 'zod';
import { execute, queryAll, queryOne, toCount } from '../db/query';
import { validateBody } from '../middleware/validate';
import { escalateOverdueAlerts } from '../services/alertEngine';
import { notifyAlertEvent } from '../services/notifications';
import { getActorId, getTenantId, requireRole } from './auth';
import { createWorkOrderWithChecklist } from './workOrders';

export const alertsRouter = Router();

const patchAlertSchema = z.object({
  status: z.enum(['UNREAD', 'ACKNOWLEDGED', 'RESOLVED']),
});

const escalateSchema = z.object({
  critical_minutes: z.number().int().min(1).max(1440).optional(),
  high_minutes: z.number().int().min(1).max(1440).optional(),
});

const createWoFromAlertSchema = z.object({
  assigned_crew: z.string().trim().optional().nullable(),
  type: z.string().trim().min(1).max(120).optional(),
  notes: z.string().max(2000).optional().nullable(),
  due_date: z.string().trim().optional().nullable(),
});

function alertSeverityToPriority(severity: string): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
  if (severity === 'CRITICAL') return 'CRITICAL';
  if (severity === 'HIGH') return 'HIGH';
  if (severity === 'MEDIUM') return 'MEDIUM';
  return 'LOW';
}

// GET all alerts with filters
alertsRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { status, severity, asset_id, limit: lim } = req.query;

    let query = `SELECT al.*, a.asset_name, a.asset_type, a.region
                 FROM alerts al
                 LEFT JOIN assets a ON al.asset_id = a.asset_id AND a.organisation_id = al.organisation_id
                 WHERE al.organisation_id = ?`;
    const params: unknown[] = [orgId];

    if (status) { query += ' AND al.status = ?'; params.push(status); }
    if (severity) { query += ' AND al.severity = ?'; params.push(severity); }
    if (asset_id) { query += ' AND al.asset_id = ?'; params.push(asset_id); }

    query += ' ORDER BY al.timestamp DESC';
    if (lim) { query += ' LIMIT ?'; params.push(Number(lim)); }

    const [alerts, unreadRow] = await Promise.all([
      queryAll(query, params, orgId),
      queryOne<{ count: number | string }>(
        "SELECT COUNT(*) as count FROM alerts WHERE organisation_id = ? AND status = 'UNREAD'",
        [orgId],
        orgId
      ),
    ]);

    res.json({
      data: alerts,
      count: alerts.length,
      unread_count: toCount(unreadRow?.count),
      data_mode: 'DEMO',
    });
  } catch (err) {
    next(err);
  }
});

// GET outbound notification delivery log (EMAIL / WHATSAPP / SMS)
alertsRouter.get('/notifications', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const rows = await queryAll(
      `SELECT * FROM notification_log
       WHERE organisation_id = ?
       ORDER BY created_at DESC LIMIT ?`,
      [orgId, limit],
      orgId
    );
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    return next(err);
  }
});

// POST trigger SLA escalation sweep for unacknowledged alerts
alertsRouter.post('/escalate', requireRole(['ADMIN', 'OPERATOR']), validateBody(escalateSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const result = await escalateOverdueAlerts({
      organisationId: orgId,
      criticalMinutes: req.body.critical_minutes,
      highMinutes: req.body.high_minutes,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// POST convert an alert into a linked work order with EN/HI/GU field checklist
alertsRouter.post('/:id/create-work-order', requireRole(['ADMIN', 'OPERATOR']), validateBody(createWoFromAlertSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const alertId = String(req.params.id);

    const alert = await queryOne<Record<string, any>>(
      'SELECT * FROM alerts WHERE alert_id = ? AND organisation_id = ?',
      [alertId, orgId],
      orgId
    );
    if (!alert) return res.status(404).json({ error: 'Alert not found' });
    if (!alert.asset_id) return res.status(400).json({ error: 'Alert has no linked asset_id' });

    if (req.body.assigned_crew) {
      const crew = await queryOne(
        'SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?',
        [req.body.assigned_crew, orgId],
        orgId
      );
      if (!crew) return res.status(404).json({ error: 'Crew not found in organisation' });
    }

    const wo = await createWorkOrderWithChecklist({
      orgId,
      actorId,
      asset_id: alert.asset_id,
      alert_id: alertId,
      type: req.body.type || `${alert.alert_type} Inspection`,
      priority: alertSeverityToPriority(alert.severity),
      assigned_crew: req.body.assigned_crew || null,
      due_date: req.body.due_date || null,
      notes: req.body.notes || alert.message || alert.title,
    });

    await execute(
      "UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_by = COALESCE(acknowledged_by, ?) WHERE alert_id = ? AND organisation_id = ? AND status = 'UNREAD'",
      [actorId, alertId, orgId],
      orgId
    );

    await notifyAlertEvent({
      organisationId: orgId,
      eventType: 'WORK_ORDER_DISPATCHED',
      entityId: wo.id,
      subject: `[DISPATCHED] ${wo.id} from ${alertId}`,
      body: `Work order ${wo.id} created for ${alert.asset_id} (${alert.severity}): ${alert.title}.`,
    });

    return res.status(201).json({ data: wo.created, alert_id: alertId });
  } catch (err) {
    return next(err);
  }
});

// PATCH acknowledge/resolve alert
alertsRouter.patch('/:id', validateBody(patchAlertSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { status } = req.body;
    const id = req.params.id;

    const existing = await queryOne(
      'SELECT alert_id FROM alerts WHERE alert_id = ? AND organisation_id = ?',
      [id, orgId],
      orgId
    );
    if (!existing) return res.status(404).json({ error: 'Alert not found' });

    if (status === 'ACKNOWLEDGED') {
      await execute(
        "UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_by = ? WHERE alert_id = ? AND organisation_id = ?",
        [actorId, id, orgId],
        orgId
      );
    } else if (status === 'RESOLVED') {
      await execute(
        "UPDATE alerts SET status = 'RESOLVED', resolved_at = ? WHERE alert_id = ? AND organisation_id = ?",
        [new Date().toISOString(), id, orgId],
        orgId
      );
    } else {
      await execute(
        "UPDATE alerts SET status = 'UNREAD' WHERE alert_id = ? AND organisation_id = ?",
        [id, orgId],
        orgId
      );
    }

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, ?, 'ALERT', ?, ?)`,
      [orgId, new Date().toISOString(), actorId, `ALERT_${status}`, id, JSON.stringify({ status })],
      orgId
    );

    const updated = await queryOne(
      'SELECT * FROM alerts WHERE alert_id = ? AND organisation_id = ?',
      [id, orgId],
      orgId
    );
    res.json({ data: updated, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});
