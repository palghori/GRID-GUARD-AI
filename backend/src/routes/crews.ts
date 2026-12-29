import { Router } from 'express';
import { z } from 'zod';
import { execute, queryAll, queryOne, toCount } from '../db/query';
import { validateBody } from '../middleware/validate';
import { getTenantId } from './auth';

export const crewsRouter = Router();

const patchCrewSchema = z.object({
  availability: z.enum(['AVAILABLE', 'ASSIGNED', 'TRAVELING', 'ON_SITE', 'OFF_DUTY']).optional(),
  shift: z.string().max(64).optional(),
});

// GET all crews
crewsRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { availability, location } = req.query;

    let query = 'SELECT * FROM crews WHERE organisation_id = ?';
    const params: unknown[] = [orgId];

    if (availability) { query += ' AND availability = ?'; params.push(availability); }
    if (location) { query += ' AND base_location = ?'; params.push(location); }

    query += ' ORDER BY crew_name';

    const crews = await queryAll<Record<string, any>>(query, params, orgId);
    const enriched = await Promise.all(
      crews.map(async (crew) => {
        const woCount = await queryOne<{ count: number | string }>(
          "SELECT COUNT(*) as count FROM work_orders WHERE assigned_crew = ? AND organisation_id = ? AND status NOT IN ('COMPLETED','CANCELLED')",
          [crew.crew_id, orgId],
          orgId
        );
        return { ...crew, active_work_orders: toCount(woCount?.count) };
      })
    );

    res.json({ data: enriched, count: enriched.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET single crew
crewsRouter.get('/:id', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const crew = await queryOne<Record<string, any>>(
      'SELECT * FROM crews WHERE crew_id = ? AND organisation_id = ?',
      [req.params.id, orgId],
      orgId
    );
    if (!crew) return res.status(404).json({ error: 'Crew not found' });

    const workOrders = await queryAll(
      `SELECT wo.*, a.asset_name FROM work_orders wo 
       JOIN assets a ON wo.asset_id = a.asset_id AND a.organisation_id = wo.organisation_id
       WHERE wo.assigned_crew = ? AND wo.organisation_id = ? AND wo.status NOT IN ('COMPLETED','CANCELLED')
       ORDER BY wo.created_at DESC`,
      [req.params.id, orgId],
      orgId
    );

    res.json({ ...crew, assigned_work_orders: workOrders, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// PATCH update crew availability
crewsRouter.patch('/:id', validateBody(patchCrewSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { availability, shift } = req.body;
    const id = req.params.id;

    const existing = await queryOne(
      'SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?',
      [id, orgId],
      orgId
    );
    if (!existing) return res.status(404).json({ error: 'Crew not found' });

    if (availability) {
      await execute(
        'UPDATE crews SET availability = ? WHERE crew_id = ? AND organisation_id = ?',
        [availability, id, orgId],
        orgId
      );
    }
    if (shift) {
      await execute(
        'UPDATE crews SET shift = ? WHERE crew_id = ? AND organisation_id = ?',
        [shift, id, orgId],
        orgId
      );
    }

    const updated = await queryOne(
      'SELECT * FROM crews WHERE crew_id = ? AND organisation_id = ?',
      [id, orgId],
      orgId
    );
    res.json({ data: updated, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});
