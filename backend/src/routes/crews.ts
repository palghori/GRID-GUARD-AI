import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../database';
import { validateBody } from '../middleware/validate';
import { getTenantId } from './auth';

export const crewsRouter = Router();

const patchCrewSchema = z.object({
  availability: z.enum(['AVAILABLE', 'ASSIGNED', 'TRAVELING', 'ON_SITE', 'OFF_DUTY']).optional(),
  shift: z.string().max(64).optional(),
});

// GET all crews
crewsRouter.get('/', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { availability, location } = req.query;

  let query = 'SELECT * FROM crews WHERE organisation_id = ?';
  const params: any[] = [orgId];

  if (availability) { query += ' AND availability = ?'; params.push(availability); }
  if (location) { query += ' AND base_location = ?'; params.push(location); }

  query += ' ORDER BY crew_name';

  const crews = db.prepare(query).all(...params);

  // Enrich with active work order count
  const enriched = crews.map((crew: any) => {
    const woCount = db.prepare(
      "SELECT COUNT(*) as count FROM work_orders WHERE assigned_crew = ? AND organisation_id = ? AND status NOT IN ('COMPLETED','CANCELLED')"
    ).get(crew.crew_id, orgId) as any;
    return { ...crew, active_work_orders: woCount?.count || 0 };
  });

  res.json({ data: enriched, count: enriched.length, data_mode: 'DEMO' });
});

// GET single crew
crewsRouter.get('/:id', (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const crew = db.prepare('SELECT * FROM crews WHERE crew_id = ? AND organisation_id = ?').get(req.params.id, orgId);
  if (!crew) return res.status(404).json({ error: 'Crew not found' });

  const workOrders = db.prepare(
    `SELECT wo.*, a.asset_name FROM work_orders wo 
     JOIN assets a ON wo.asset_id = a.asset_id AND a.organisation_id = wo.organisation_id
     WHERE wo.assigned_crew = ? AND wo.organisation_id = ? AND wo.status NOT IN ('COMPLETED','CANCELLED')
     ORDER BY wo.created_at DESC`
  ).all(req.params.id, orgId);

  res.json({ ...crew as any, assigned_work_orders: workOrders, data_mode: 'DEMO' });
});

// PATCH update crew availability
crewsRouter.patch('/:id', validateBody(patchCrewSchema), (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const { availability, shift } = req.body;
  const id = req.params.id;

  const existing = db.prepare('SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?').get(id, orgId);
  if (!existing) return res.status(404).json({ error: 'Crew not found' });

  if (availability) {
    db.prepare('UPDATE crews SET availability = ? WHERE crew_id = ? AND organisation_id = ?').run(availability, id, orgId);
  }
  if (shift) {
    db.prepare('UPDATE crews SET shift = ? WHERE crew_id = ? AND organisation_id = ?').run(shift, id, orgId);
  }

  const updated = db.prepare('SELECT * FROM crews WHERE crew_id = ? AND organisation_id = ?').get(id, orgId);
  res.json({ data: updated, data_mode: 'DEMO' });
});
