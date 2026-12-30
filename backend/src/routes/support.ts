import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { execute, queryAll, queryOne } from '../db/query';
import { validateBody } from '../middleware/validate';
import { getActorId, getTenantId, requireRole } from './auth';

export const supportRouter = Router();

const createTicketSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(4000),
  category: z.enum(['GENERAL', 'TELEMETRY', 'ALERTING', 'HARDWARE', 'BILLING', 'SECURITY']).default('GENERAL'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
});

const patchTicketSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']),
  resolution_note: z.string().max(2000).optional().nullable(),
});

// GET tenant-scoped support tickets
supportRouter.get('/tickets', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const status = req.query.status ? String(req.query.status) : null;
    const rows = status
      ? await queryAll(
          'SELECT * FROM support_tickets WHERE organisation_id = ? AND status = ? ORDER BY created_at DESC',
          [orgId, status],
          orgId
        )
      : await queryAll(
          'SELECT * FROM support_tickets WHERE organisation_id = ? ORDER BY created_at DESC',
          [orgId],
          orgId
        );
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    return next(err);
  }
});

// POST create a support ticket
supportRouter.post('/tickets', validateBody(createTicketSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const ticketId = `TKT-${uuid().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    const b = req.body;

    await execute(
      `INSERT INTO support_tickets (
         ticket_id, organisation_id, created_by, subject, description, category, priority, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`,
      [ticketId, orgId, actorId, b.subject, b.description, b.category, b.priority, now, now],
      orgId
    );
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'SUPPORT_TICKET_CREATED', 'SUPPORT_TICKET', ?, ?)`,
      [orgId, now, actorId, ticketId, JSON.stringify({ category: b.category, priority: b.priority })],
      orgId
    );

    const created = await queryOne(
      'SELECT * FROM support_tickets WHERE ticket_id = ? AND organisation_id = ?',
      [ticketId, orgId],
      orgId
    );
    return res.status(201).json({ data: created });
  } catch (err) {
    return next(err);
  }
});

// PATCH update ticket status (ADMIN only)
supportRouter.patch('/tickets/:id', requireRole(['ADMIN']), validateBody(patchTicketSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const ticketId = String(req.params.id);
    const now = new Date().toISOString();

    const existing = await queryOne(
      'SELECT ticket_id FROM support_tickets WHERE ticket_id = ? AND organisation_id = ?',
      [ticketId, orgId],
      orgId
    );
    if (!existing) return res.status(404).json({ error: 'Support ticket not found.' });

    await execute(
      `UPDATE support_tickets SET status = ?, resolution_note = COALESCE(?, resolution_note), updated_at = ?
       WHERE ticket_id = ? AND organisation_id = ?`,
      [req.body.status, req.body.resolution_note ?? null, now, ticketId, orgId],
      orgId
    );
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'SUPPORT_TICKET_UPDATED', 'SUPPORT_TICKET', ?, ?)`,
      [orgId, now, actorId, ticketId, JSON.stringify({ status: req.body.status })],
      orgId
    );

    const updated = await queryOne(
      'SELECT * FROM support_tickets WHERE ticket_id = ? AND organisation_id = ?',
      [ticketId, orgId],
      orgId
    );
    return res.json({ data: updated });
  } catch (err) {
    return next(err);
  }
});
