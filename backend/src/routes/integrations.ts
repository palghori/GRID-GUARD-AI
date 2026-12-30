import crypto from 'crypto';
import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { getDatabaseDriver } from '../db/adapter';
import { execute, queryAll, queryOne } from '../db/query';
import { validateBody } from '../middleware/validate';
import { deliverWebhook, isSafeWebhookUrl, toCsv } from '../services/webhooks';
import { getActorId, getTenantId, requireRole } from './auth';

export const integrationsRouter = Router();

const createWebhookSchema = z.object({
  name: z.string().trim().min(2).max(120),
  target_url: z.string().trim().url().max(500),
  events: z
    .array(z.enum(['alert.created', 'alert.escalated', 'work_order.created', 'work_order.completed', 'ping']))
    .min(1),
});

function toDbBool(value: boolean): boolean | number {
  return getDatabaseDriver() === 'postgres' ? value : value ? 1 : 0;
}

// GET webhooks (never returns signing_secret after creation)
integrationsRouter.get('/webhooks', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const rows = await queryAll(
      `SELECT webhook_id, organisation_id, name, target_url, events, enabled, created_by, created_at
       FROM webhooks WHERE organisation_id = ? ORDER BY created_at DESC`,
      [orgId],
      orgId
    );
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    return next(err);
  }
});

// GET webhook deliveries audit log
integrationsRouter.get('/webhooks/deliveries', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const rows = await queryAll(
      'SELECT * FROM webhook_deliveries WHERE organisation_id = ? ORDER BY created_at DESC LIMIT ?',
      [orgId, limit],
      orgId
    );
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    return next(err);
  }
});

// POST register an outbound HMAC-signed webhook
integrationsRouter.post('/webhooks', requireRole(['ADMIN']), validateBody(createWebhookSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { name, target_url, events } = req.body;

    const urlCheck = isSafeWebhookUrl(target_url);
    if (!urlCheck.safe) {
      return res.status(400).json({ error: urlCheck.reason });
    }

    const webhookId = `WH-${uuid().slice(0, 8).toUpperCase()}`;
    const signingSecret = `whsec_${crypto.randomBytes(24).toString('base64url')}`;
    const secretHash = crypto.createHash('sha256').update(signingSecret).digest('hex');
    const now = new Date().toISOString();

    await execute(
      `INSERT INTO webhooks (webhook_id, organisation_id, name, target_url, events, secret_hash, signing_secret, enabled, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [webhookId, orgId, name, target_url, JSON.stringify(events), secretHash, signingSecret, toDbBool(true), actorId, now],
      orgId
    );
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'WEBHOOK_CREATED', 'WEBHOOK', ?, ?)`,
      [orgId, now, actorId, webhookId, JSON.stringify({ name, events })],
      orgId
    );

    return res.status(201).json({
      data: { webhook_id: webhookId, name, target_url, events, enabled: true, created_at: now },
      signing_secret: signingSecret,
    });
  } catch (err) {
    return next(err);
  }
});

// POST send signed test ping to webhook
integrationsRouter.post('/webhooks/:id/test', requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const webhookId = String(req.params.id);
    const wh = await queryOne<Record<string, any>>(
      'SELECT * FROM webhooks WHERE webhook_id = ? AND organisation_id = ?',
      [webhookId, orgId],
      orgId
    );
    if (!wh) return res.status(404).json({ error: 'Webhook not found.' });

    const result = await deliverWebhook({
      webhookId: wh.webhook_id,
      organisationId: orgId,
      targetUrl: wh.target_url,
      signingSecret: wh.signing_secret,
      eventType: 'ping',
      payload: { webhook_id: wh.webhook_id, message: 'GridGuard AI webhook test ping' },
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// DELETE webhook
integrationsRouter.delete('/webhooks/:id', requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const webhookId = String(req.params.id);
    const existing = await queryOne(
      'SELECT webhook_id FROM webhooks WHERE webhook_id = ? AND organisation_id = ?',
      [webhookId, orgId],
      orgId
    );
    if (!existing) return res.status(404).json({ error: 'Webhook not found.' });

    await execute('DELETE FROM webhooks WHERE webhook_id = ? AND organisation_id = ?', [webhookId, orgId], orgId);
    return res.json({ status: 'deleted', webhook_id: webhookId });
  } catch (err) {
    return next(err);
  }
});

// GET exports (CSV or JSON) with formula-injection protection
integrationsRouter.get('/export/:resource', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const resource = String(req.params.resource);
    const format = String(req.query.format || 'json').toLowerCase();

    let rows: Array<Record<string, any>> = [];
    let columns: string[] = [];

    if (resource === 'assets') {
      columns = ['asset_id', 'asset_name', 'asset_type', 'region', 'voltage_level', 'criticality', 'health_status', 'customers_served'];
      rows = await queryAll(
        `SELECT ${columns.join(', ')} FROM assets WHERE organisation_id = ? ORDER BY asset_id ASC LIMIT 2000`,
        [orgId],
        orgId
      );
    } else if (resource === 'alerts') {
      columns = ['alert_id', 'asset_id', 'timestamp', 'alert_type', 'severity', 'status', 'title', 'occurrence_count'];
      rows = await queryAll(
        `SELECT ${columns.join(', ')} FROM alerts WHERE organisation_id = ? ORDER BY timestamp DESC LIMIT 2000`,
        [orgId],
        orgId
      );
    } else if (resource === 'work-orders') {
      columns = ['work_order_id', 'asset_id', 'alert_id', 'type', 'priority', 'status', 'assigned_crew', 'closure_feedback', 'created_at', 'completed_at'];
      rows = await queryAll(
        `SELECT ${columns.join(', ')} FROM work_orders WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 2000`,
        [orgId],
        orgId
      );
    } else {
      return res.status(400).json({ error: 'Unsupported export resource. Use assets, alerts, or work-orders.' });
    }

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="gridguard-${resource}.csv"`);
      return res.send(toCsv(rows, columns));
    }
    return res.json({ resource, count: rows.length, data: rows });
  } catch (err) {
    return next(err);
  }
});
