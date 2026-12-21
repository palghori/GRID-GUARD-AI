import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { getDb } from '../database';
import { validateBody } from '../middleware/validate';
import { getActorId, getTenantId } from './auth';

export const workOrdersRouter = Router();

const createWorkOrderSchema = z.object({
  asset_id: z.string().trim().min(1),
  type: z.string().trim().min(1),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  notes: z.string().max(2000).optional().nullable(),
  assigned_crew: z.string().trim().optional().nullable(),
  due_date: z.string().trim().optional().nullable(),
});

const patchWorkOrderSchema = z.object({
  status: z.enum(['NEW', 'ASSIGNED', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED']).optional(),
  assigned_crew: z.string().trim().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  resolution: z.string().max(2000).optional().nullable(),
});

// GET all work orders with filters
workOrdersRouter.get('/', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { status, priority, asset_id } = req.query;

  let query = `SELECT wo.*, a.asset_name, a.asset_type, a.region, c.crew_name 
               FROM work_orders wo 
               JOIN assets a ON wo.asset_id = a.asset_id AND a.organisation_id = wo.organisation_id
               LEFT JOIN crews c ON wo.assigned_crew = c.crew_id AND c.organisation_id = wo.organisation_id
               WHERE wo.organisation_id = ?`;
  const params: any[] = [orgId];

  if (status) { query += ' AND wo.status = ?'; params.push(status); }
  if (priority) { query += ' AND wo.priority = ?'; params.push(priority); }
  if (asset_id) { query += ' AND wo.asset_id = ?'; params.push(asset_id); }

  query += ' ORDER BY wo.created_at DESC';

  const orders = db.prepare(query).all(...params);
  res.json({ data: orders, count: orders.length, data_mode: 'DEMO' });
});

// GET single work order
workOrdersRouter.get('/:id', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const wo = db.prepare(
    `SELECT wo.*, a.asset_name, a.asset_type, a.region, c.crew_name 
     FROM work_orders wo 
     JOIN assets a ON wo.asset_id = a.asset_id AND a.organisation_id = wo.organisation_id
     LEFT JOIN crews c ON wo.assigned_crew = c.crew_id AND c.organisation_id = wo.organisation_id
     WHERE wo.work_order_id = ? AND wo.organisation_id = ?`
  ).get(req.params.id, orgId);

  if (!wo) return res.status(404).json({ error: 'Work order not found' });
  res.json({ data: wo, data_mode: 'DEMO' });
});

// POST create work order
workOrdersRouter.post('/', validateBody(createWorkOrderSchema), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const actorId = getActorId(req);
  const { asset_id, type, priority, notes, assigned_crew, due_date } = req.body;

  const asset = db.prepare('SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?').get(asset_id, orgId);
  if (!asset) {
    return res.status(404).json({ error: 'Asset not found in organisation' });
  }
  if (assigned_crew) {
    const crew = db.prepare('SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?').get(assigned_crew, orgId);
    if (!crew) {
      return res.status(404).json({ error: 'Crew not found in organisation' });
    }
  }

  const id = `WO-${uuid().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO work_orders (work_order_id, organisation_id, asset_id, type, priority, created_at, recommended_by, assigned_crew, status, due_date, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?)`
  ).run(id, orgId, asset_id, type, priority, now, actorId, assigned_crew || null, due_date || null, notes || null);

  // Audit log
  db.prepare(
    `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details) 
     VALUES (?, ?, ?, 'CREATE', 'WORK_ORDER', ?, ?)`
  ).run(orgId, now, actorId, id, JSON.stringify({ asset_id, type, priority }));

  const created = db.prepare('SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?').get(id, orgId);
  res.status(201).json({ data: created, data_mode: 'DEMO' });
});

// PATCH update work order status
workOrdersRouter.patch('/:id', validateBody(patchWorkOrderSchema), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const actorId = getActorId(req);
  const { status, assigned_crew, notes, resolution } = req.body;
  const id = req.params.id;

  const existing = db.prepare('SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?').get(id, orgId);
  if (!existing) return res.status(404).json({ error: 'Work order not found' });

  if (assigned_crew) {
    const crew = db.prepare('SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?').get(assigned_crew, orgId);
    if (!crew) return res.status(404).json({ error: 'Crew not found in organisation' });
    db.prepare('UPDATE work_orders SET assigned_crew = ?, status = ? WHERE work_order_id = ? AND organisation_id = ?')
      .run(assigned_crew, 'ASSIGNED', id, orgId);
  }
  if (status) {
    db.prepare('UPDATE work_orders SET status = ? WHERE work_order_id = ? AND organisation_id = ?').run(status, id, orgId);
    if (status === 'COMPLETED') {
      db.prepare('UPDATE work_orders SET completed_at = ?, resolution = ? WHERE work_order_id = ? AND organisation_id = ?')
        .run(new Date().toISOString(), resolution || 'Completed', id, orgId);
    }
  }
  if (notes !== undefined && notes !== null) {
    db.prepare('UPDATE work_orders SET notes = ? WHERE work_order_id = ? AND organisation_id = ?').run(notes, id, orgId);
  }

  db.prepare(
    `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, 'UPDATE', 'WORK_ORDER', ?, ?)`
  ).run(orgId, new Date().toISOString(), actorId, id, JSON.stringify({ status, assigned_crew }));

  const updated = db.prepare('SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?').get(id, orgId);
  res.json({ data: updated, data_mode: 'DEMO' });
});
