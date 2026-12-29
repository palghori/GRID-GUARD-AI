import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { execute, queryAll, queryOne } from '../db/query';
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
workOrdersRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { status, priority, asset_id } = req.query;

    let query = `SELECT wo.*, a.asset_name, a.asset_type, a.region, c.crew_name 
                 FROM work_orders wo 
                 JOIN assets a ON wo.asset_id = a.asset_id AND a.organisation_id = wo.organisation_id
                 LEFT JOIN crews c ON wo.assigned_crew = c.crew_id AND c.organisation_id = wo.organisation_id
                 WHERE wo.organisation_id = ?`;
    const params: unknown[] = [orgId];

    if (status) { query += ' AND wo.status = ?'; params.push(status); }
    if (priority) { query += ' AND wo.priority = ?'; params.push(priority); }
    if (asset_id) { query += ' AND wo.asset_id = ?'; params.push(asset_id); }

    query += ' ORDER BY wo.created_at DESC';

    const orders = await queryAll(query, params, orgId);
    res.json({ data: orders, count: orders.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET single work order
workOrdersRouter.get('/:id', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const wo = await queryOne(
      `SELECT wo.*, a.asset_name, a.asset_type, a.region, c.crew_name 
       FROM work_orders wo 
       JOIN assets a ON wo.asset_id = a.asset_id AND a.organisation_id = wo.organisation_id
       LEFT JOIN crews c ON wo.assigned_crew = c.crew_id AND c.organisation_id = wo.organisation_id
       WHERE wo.work_order_id = ? AND wo.organisation_id = ?`,
      [req.params.id, orgId],
      orgId
    );

    if (!wo) return res.status(404).json({ error: 'Work order not found' });
    res.json({ data: wo, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// POST create work order
workOrdersRouter.post('/', validateBody(createWorkOrderSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { asset_id, type, priority, notes, assigned_crew, due_date } = req.body;

    const asset = await queryOne(
      'SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [asset_id, orgId],
      orgId
    );
    if (!asset) {
      return res.status(404).json({ error: 'Asset not found in organisation' });
    }
    if (assigned_crew) {
      const crew = await queryOne(
        'SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?',
        [assigned_crew, orgId],
        orgId
      );
      if (!crew) {
        return res.status(404).json({ error: 'Crew not found in organisation' });
      }
    }

    const id = `WO-${uuid().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    await execute(
      `INSERT INTO work_orders (work_order_id, organisation_id, asset_id, type, priority, created_at, recommended_by, assigned_crew, status, due_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?)`,
      [id, orgId, asset_id, type, priority, now, actorId, assigned_crew || null, due_date || null, notes || null],
      orgId
    );

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details) 
       VALUES (?, ?, ?, 'CREATE', 'WORK_ORDER', ?, ?)`,
      [orgId, now, actorId, id, JSON.stringify({ asset_id, type, priority })],
      orgId
    );

    const created = await queryOne(
      'SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
      [id, orgId],
      orgId
    );
    res.status(201).json({ data: created, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// PATCH update work order status
workOrdersRouter.patch('/:id', validateBody(patchWorkOrderSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { status, assigned_crew, notes, resolution } = req.body;
    const id = req.params.id;

    const existing = await queryOne(
      'SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
      [id, orgId],
      orgId
    );
    if (!existing) return res.status(404).json({ error: 'Work order not found' });

    if (assigned_crew) {
      const crew = await queryOne(
        'SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?',
        [assigned_crew, orgId],
        orgId
      );
      if (!crew) return res.status(404).json({ error: 'Crew not found in organisation' });
      await execute(
        'UPDATE work_orders SET assigned_crew = ?, status = ? WHERE work_order_id = ? AND organisation_id = ?',
        [assigned_crew, 'ASSIGNED', id, orgId],
        orgId
      );
    }
    if (status) {
      await execute(
        'UPDATE work_orders SET status = ? WHERE work_order_id = ? AND organisation_id = ?',
        [status, id, orgId],
        orgId
      );
      if (status === 'COMPLETED') {
        await execute(
          'UPDATE work_orders SET completed_at = ?, resolution = ? WHERE work_order_id = ? AND organisation_id = ?',
          [new Date().toISOString(), resolution || 'Completed', id, orgId],
          orgId
        );
      }
    }
    if (notes !== undefined && notes !== null) {
      await execute(
        'UPDATE work_orders SET notes = ? WHERE work_order_id = ? AND organisation_id = ?',
        [notes, id, orgId],
        orgId
      );
    }

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'UPDATE', 'WORK_ORDER', ?, ?)`,
      [orgId, new Date().toISOString(), actorId, id, JSON.stringify({ status, assigned_crew })],
      orgId
    );

    const updated = await queryOne(
      'SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
      [id, orgId],
      orgId
    );
    res.json({ data: updated, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});
