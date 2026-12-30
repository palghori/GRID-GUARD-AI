import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { getDatabaseDriver } from '../db/adapter';
import { execute, queryAll, queryOne } from '../db/query';
import { validateBody } from '../middleware/validate';
import { buildPdfReport } from '../services/incidentReport';
import { notifyAlertEvent } from '../services/notifications';
import { dispatchOrgWebhooks } from '../services/webhooks';
import { getActorId, getTenantId } from './auth';

export const workOrdersRouter = Router();

const FEEDBACK_VALUES = ['TRUE_FAULT', 'FALSE_ALARM', 'UNKNOWN'] as const;

const createWorkOrderSchema = z.object({
  asset_id: z.string().trim().min(1),
  alert_id: z.string().trim().optional().nullable(),
  type: z.string().trim().min(1),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  notes: z.string().max(2000).optional().nullable(),
  assigned_crew: z.string().trim().optional().nullable(),
  due_date: z.string().trim().optional().nullable(),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
});

const patchWorkOrderSchema = z.object({
  status: z.enum(['NEW', 'ASSIGNED', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED']).optional(),
  assigned_crew: z.string().trim().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  resolution: z.string().max(2000).optional().nullable(),
  closure_feedback: z.enum(FEEDBACK_VALUES).optional().nullable(),
  client_updated_at: z.string().datetime({ offset: true }).optional().nullable(),
});

const patchChecklistSchema = z.object({
  items: z
    .array(
      z.object({
        item_id: z.string().trim().min(1),
        completed: z.boolean(),
        note: z.string().max(500).optional().nullable(),
      })
    )
    .min(1),
});

const attachmentSchema = z.object({
  file_name: z.string().trim().min(1).max(200),
  storage_key: z.string().trim().min(1).max(500),
  mime_type: z.string().trim().min(1).max(120).default('image/jpeg'),
  size_bytes: z.number().int().min(0).max(50_000_000).default(0),
  sha256: z.string().trim().max(128).optional().nullable(),
  caption: z.string().max(500).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  captured_at: z.string().datetime({ offset: true }).optional().nullable(),
});

const syncPayloadSchema = z.object({
  updates: z
    .array(
      z.object({
        work_order_id: z.string().trim().min(1),
        client_updated_at: z.string().datetime({ offset: true }).optional().nullable(),
        status: z.enum(['NEW', 'ASSIGNED', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED']).optional(),
        notes: z.string().max(2000).optional().nullable(),
        resolution: z.string().max(2000).optional().nullable(),
        closure_feedback: z.enum(FEEDBACK_VALUES).optional().nullable(),
        checklist: z
          .array(
            z.object({
              item_id: z.string().trim().min(1),
              completed: z.boolean(),
              note: z.string().max(500).optional().nullable(),
            })
          )
          .optional(),
        attachments: z.array(attachmentSchema).optional(),
      })
    )
    .min(1)
    .max(50),
});

const DEFAULT_CHECKLIST_TEMPLATES = [
  {
    sort_order: 1,
    label_en: 'Verify isolation, LOTO & PPE safety clearance',
    label_hi: 'आइसोलेशन, LOTO और PPE सुरक्षा जांच सत्यापित करें',
    label_gu: 'આઇસોલેશન, LOTO અને PPE સુરક્ષા તપાસ ચકાસો',
  },
  {
    sort_order: 2,
    label_en: 'Inspect transformer oil level, silica gel & bushings',
    label_hi: 'ट्रांसफार्मर ऑयल स्तर, सिलिका जेल और बुशिंग की जांच करें',
    label_gu: 'ટ્રાન્સફોર્મર ઓઇલ સ્તર, સિલિકા જેલ અને બુશિંગ તપાસો',
  },
  {
    sort_order: 3,
    label_en: 'Measure R/Y/B phase currents, voltage & neutral load',
    label_hi: 'R/Y/B फेज़ करंट, वोल्टेज और न्यूट्रल लोड मापें',
    label_gu: 'R/Y/B ફેઝ કરંટ, વોલ્ટેજ અને ન્યૂટ્રલ લોડ માપો',
  },
  {
    sort_order: 4,
    label_en: 'Capture before/after photo proof & record root cause',
    label_hi: 'पहले/बाद का फोटो प्रमाण लें और मूल कारण दर्ज करें',
    label_gu: 'પહેલાં/પછીનો ફોટો પુરાવો લો અને મૂળ કારણ નોંધો',
  },
];

function toDbBool(value: boolean): boolean | number {
  return getDatabaseDriver() === 'postgres' ? value : value ? 1 : 0;
}

export async function createWorkOrderWithChecklist(params: {
  orgId: string;
  actorId: string;
  asset_id: string;
  alert_id?: string | null;
  type: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  notes?: string | null;
  assigned_crew?: string | null;
  due_date?: string | null;
  idempotency_key?: string | null;
}): Promise<{ id: string; created: Record<string, any> | null; duplicate?: boolean }> {
  if (params.idempotency_key) {
    const existing = await queryOne<Record<string, any>>(
      'SELECT * FROM work_orders WHERE organisation_id = ? AND idempotency_key = ? LIMIT 1',
      [params.orgId, params.idempotency_key],
      params.orgId
    );
    if (existing) {
      return { id: existing.work_order_id, created: existing, duplicate: true };
    }
  }

  const id = `WO-${uuid().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const initialStatus = params.assigned_crew ? 'ASSIGNED' : 'NEW';

  await execute(
    `INSERT INTO work_orders (
       work_order_id, organisation_id, asset_id, alert_id, type, priority,
       created_at, recommended_by, assigned_crew, status, due_date, notes, idempotency_key
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.orgId,
      params.asset_id,
      params.alert_id || null,
      params.type,
      params.priority,
      now,
      params.actorId,
      params.assigned_crew || null,
      initialStatus,
      params.due_date || null,
      params.notes || null,
      params.idempotency_key || null,
    ],
    params.orgId
  );

  for (const tpl of DEFAULT_CHECKLIST_TEMPLATES) {
    await execute(
      `INSERT INTO work_order_checklists (
         item_id, work_order_id, organisation_id, sort_order, label_en, label_hi, label_gu, completed
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [`CHK-${uuid().slice(0, 8).toUpperCase()}`, id, params.orgId, tpl.sort_order, tpl.label_en, tpl.label_hi, tpl.label_gu, toDbBool(false)],
      params.orgId
    );
  }

  await execute(
    `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, 'CREATE', 'WORK_ORDER', ?, ?)`,
    [
      params.orgId,
      now,
      params.actorId,
      id,
      JSON.stringify({ asset_id: params.asset_id, alert_id: params.alert_id || null, type: params.type, priority: params.priority }),
    ],
    params.orgId
  );

  const created = await queryOne<Record<string, any>>(
    'SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
    [id, params.orgId],
    params.orgId
  );
  await dispatchOrgWebhooks(params.orgId, 'work_order.created', {
    work_order_id: id,
    asset_id: params.asset_id,
    alert_id: params.alert_id || null,
    type: params.type,
    priority: params.priority,
    status: initialStatus,
  }).catch(() => 0);
  return { id, created };
}

async function applyWorkOrderClosure(params: {
  orgId: string;
  actorId: string;
  workOrder: Record<string, any>;
  resolution?: string | null;
  closureFeedback?: string | null;
}): Promise<void> {
  const now = new Date().toISOString();
  await execute(
    `UPDATE work_orders
     SET status = 'COMPLETED', completed_at = ?, resolution = ?, closure_feedback = ?
     WHERE work_order_id = ? AND organisation_id = ?`,
    [
      now,
      params.resolution || 'Completed',
      params.closureFeedback || 'UNKNOWN',
      params.workOrder.work_order_id,
      params.orgId,
    ],
    params.orgId
  );

  // Close the alert loop automatically when linked work order finishes
  if (params.workOrder.alert_id) {
    await execute(
      "UPDATE alerts SET status = 'RESOLVED', resolved_at = ? WHERE alert_id = ? AND organisation_id = ? AND status != 'RESOLVED'",
      [now, params.workOrder.alert_id, params.orgId],
      params.orgId
    );
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'ALERT_RESOLVED_BY_WO', 'ALERT', ?, ?)`,
      [
        params.orgId,
        now,
        params.actorId,
        params.workOrder.alert_id,
        JSON.stringify({ work_order_id: params.workOrder.work_order_id, feedback: params.closureFeedback || 'UNKNOWN' }),
      ],
      params.orgId
    );
  }

  await notifyAlertEvent({
    organisationId: params.orgId,
    eventType: 'WORK_ORDER_COMPLETED',
    entityId: params.workOrder.work_order_id,
    subject: `[CLOSED] Work Order ${params.workOrder.work_order_id}`,
    body: `Work order ${params.workOrder.work_order_id} completed by ${params.actorId}. Resolution: ${params.resolution || 'Completed'}. Feedback: ${params.closureFeedback || 'UNKNOWN'}.`,
  });
  await dispatchOrgWebhooks(params.orgId, 'work_order.completed', {
    work_order_id: params.workOrder.work_order_id,
    asset_id: params.workOrder.asset_id,
    alert_id: params.workOrder.alert_id || null,
    closure_feedback: params.closureFeedback || 'UNKNOWN',
    completed_by: params.actorId,
  }).catch(() => 0);
}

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

// POST offline field-app batch sync (placed before /:id so Express routes correctly)
workOrdersRouter.post('/sync', validateBody(syncPayloadSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const now = new Date().toISOString();
    const results: Array<{ work_order_id: string; status: string; error?: string }> = [];

    for (const upd of req.body.updates) {
      const existing = await queryOne<Record<string, any>>(
        'SELECT * FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
        [upd.work_order_id, orgId],
        orgId
      );
      if (!existing) {
        results.push({ work_order_id: upd.work_order_id, status: 'not_found', error: 'Work order not found.' });
        continue;
      }

      if (upd.checklist?.length) {
        for (const item of upd.checklist) {
          await execute(
            `UPDATE work_order_checklists
             SET completed = ?, completed_by = ?, completed_at = ?, note = COALESCE(?, note)
             WHERE item_id = ? AND work_order_id = ? AND organisation_id = ?`,
            [
              toDbBool(item.completed),
              item.completed ? actorId : null,
              item.completed ? now : null,
              item.note ?? null,
              item.item_id,
              upd.work_order_id,
              orgId,
            ],
            orgId
          );
        }
      }

      if (upd.attachments?.length) {
        for (const att of upd.attachments) {
          await execute(
            `INSERT INTO work_order_attachments (
               attachment_id, work_order_id, organisation_id, file_name, storage_key,
               mime_type, size_bytes, sha256, caption, latitude, longitude, captured_at, uploaded_by, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `ATT-${uuid().slice(0, 8).toUpperCase()}`,
              upd.work_order_id,
              orgId,
              att.file_name,
              att.storage_key,
              att.mime_type,
              att.size_bytes,
              att.sha256 || null,
              att.caption || null,
              att.latitude ?? null,
              att.longitude ?? null,
              att.captured_at || null,
              actorId,
              now,
            ],
            orgId
          );
        }
      }

      if (upd.notes !== undefined && upd.notes !== null) {
        await execute(
          'UPDATE work_orders SET notes = ?, client_updated_at = ? WHERE work_order_id = ? AND organisation_id = ?',
          [upd.notes, upd.client_updated_at || now, upd.work_order_id, orgId],
          orgId
        );
      }

      if (upd.status === 'COMPLETED') {
        await applyWorkOrderClosure({
          orgId,
          actorId,
          workOrder: existing,
          resolution: upd.resolution,
          closureFeedback: upd.closure_feedback,
        });
      } else if (upd.status) {
        await execute(
          'UPDATE work_orders SET status = ?, client_updated_at = ? WHERE work_order_id = ? AND organisation_id = ?',
          [upd.status, upd.client_updated_at || now, upd.work_order_id, orgId],
          orgId
        );
      }

      await execute(
        `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
         VALUES (?, ?, ?, 'OFFLINE_SYNC', 'WORK_ORDER', ?, ?)`,
        [
          orgId,
          now,
          actorId,
          upd.work_order_id,
          JSON.stringify({
            status: upd.status || null,
            checklist_count: upd.checklist?.length || 0,
            attachment_count: upd.attachments?.length || 0,
          }),
        ],
        orgId
      );

      results.push({ work_order_id: upd.work_order_id, status: 'synced' });
    }

    return res.json({ synced: results.filter((r) => r.status === 'synced').length, results });
  } catch (err) {
    return next(err);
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

// GET multilingual field checklist for a work order
workOrdersRouter.get('/:id/checklist', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const exists = await queryOne(
      'SELECT work_order_id FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
      [req.params.id, orgId],
      orgId
    );
    if (!exists) return res.status(404).json({ error: 'Work order not found' });

    const items = await queryAll(
      `SELECT * FROM work_order_checklists
       WHERE work_order_id = ? AND organisation_id = ?
       ORDER BY sort_order ASC`,
      [req.params.id, orgId],
      orgId
    );
    return res.json({ data: items, count: items.length });
  } catch (err) {
    return next(err);
  }
});

// PATCH update field checklist items
workOrdersRouter.patch('/:id/checklist', validateBody(patchChecklistSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const woId = req.params.id;
    const now = new Date().toISOString();

    const exists = await queryOne(
      'SELECT work_order_id FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
      [woId, orgId],
      orgId
    );
    if (!exists) return res.status(404).json({ error: 'Work order not found' });

    for (const item of req.body.items) {
      await execute(
        `UPDATE work_order_checklists
         SET completed = ?, completed_by = ?, completed_at = ?, note = COALESCE(?, note)
         WHERE item_id = ? AND work_order_id = ? AND organisation_id = ?`,
        [
          toDbBool(item.completed),
          item.completed ? actorId : null,
          item.completed ? now : null,
          item.note ?? null,
          item.item_id,
          woId,
          orgId,
        ],
        orgId
      );
    }

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'CHECKLIST_UPDATED', 'WORK_ORDER', ?, ?)`,
      [orgId, now, actorId, woId, JSON.stringify({ updated_items: req.body.items.length })],
      orgId
    );

    const items = await queryAll(
      `SELECT * FROM work_order_checklists
       WHERE work_order_id = ? AND organisation_id = ?
       ORDER BY sort_order ASC`,
      [woId, orgId],
      orgId
    );
    return res.json({ data: items, count: items.length });
  } catch (err) {
    return next(err);
  }
});

// GET photo-proof attachments metadata
workOrdersRouter.get('/:id/attachments', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const exists = await queryOne(
      'SELECT work_order_id FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
      [req.params.id, orgId],
      orgId
    );
    if (!exists) return res.status(404).json({ error: 'Work order not found' });

    const rows = await queryAll(
      `SELECT * FROM work_order_attachments
       WHERE work_order_id = ? AND organisation_id = ?
       ORDER BY created_at DESC`,
      [req.params.id, orgId],
      orgId
    );
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    return next(err);
  }
});

// POST attach photo-proof metadata (checksum + GPS + timestamp)
workOrdersRouter.post('/:id/attachments', validateBody(attachmentSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const woId = req.params.id;
    const now = new Date().toISOString();

    const exists = await queryOne(
      'SELECT work_order_id FROM work_orders WHERE work_order_id = ? AND organisation_id = ?',
      [woId, orgId],
      orgId
    );
    if (!exists) return res.status(404).json({ error: 'Work order not found' });

    const attId = `ATT-${uuid().slice(0, 8).toUpperCase()}`;
    const b = req.body;
    await execute(
      `INSERT INTO work_order_attachments (
         attachment_id, work_order_id, organisation_id, file_name, storage_key,
         mime_type, size_bytes, sha256, caption, latitude, longitude, captured_at, uploaded_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        attId,
        woId,
        orgId,
        b.file_name,
        b.storage_key,
        b.mime_type,
        b.size_bytes,
        b.sha256 || null,
        b.caption || null,
        b.latitude ?? null,
        b.longitude ?? null,
        b.captured_at || null,
        actorId,
        now,
      ],
      orgId
    );

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'ATTACHMENT_ADDED', 'WORK_ORDER', ?, ?)`,
      [orgId, now, actorId, woId, JSON.stringify({ attachment_id: attId, file_name: b.file_name, mime_type: b.mime_type })],
      orgId
    );

    const created = await queryOne(
      'SELECT * FROM work_order_attachments WHERE attachment_id = ? AND organisation_id = ?',
      [attId, orgId],
      orgId
    );
    return res.status(201).json({ data: created });
  } catch (err) {
    return next(err);
  }
});

// GET downloadable PDF report for a work order
workOrdersRouter.get('/:id/report.pdf', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const woId = req.params.id;
    const wo = await queryOne<Record<string, any>>(
      `SELECT wo.*, a.asset_name, a.asset_type, a.region, c.crew_name
       FROM work_orders wo
       JOIN assets a ON wo.asset_id = a.asset_id AND a.organisation_id = wo.organisation_id
       LEFT JOIN crews c ON wo.assigned_crew = c.crew_id AND c.organisation_id = wo.organisation_id
       WHERE wo.work_order_id = ? AND wo.organisation_id = ?`,
      [woId, orgId],
      orgId
    );
    if (!wo) return res.status(404).json({ error: 'Work order not found' });

    const [checklist, attachments, audits] = await Promise.all([
      queryAll<Record<string, any>>(
        'SELECT * FROM work_order_checklists WHERE work_order_id = ? AND organisation_id = ? ORDER BY sort_order ASC',
        [woId, orgId],
        orgId
      ),
      queryAll<Record<string, any>>(
        'SELECT * FROM work_order_attachments WHERE work_order_id = ? AND organisation_id = ? ORDER BY created_at ASC',
        [woId, orgId],
        orgId
      ),
      queryAll<Record<string, any>>(
        `SELECT * FROM audit_log WHERE organisation_id = ? AND (entity_id = ? OR entity_id = ?) ORDER BY timestamp ASC LIMIT 40`,
        [orgId, woId, wo.alert_id || '__none__'],
        orgId
      ),
    ]);

    const pdf = buildPdfReport({
      title: `Work Order Report: ${wo.work_order_id}`,
      subtitle: `${wo.asset_name} (${wo.asset_id})  |  Region: ${wo.region}  |  Priority: ${wo.priority}  |  Status: ${wo.status}`,
      sections: [
        {
          heading: 'Summary',
          lines: [
            `Type: ${wo.type}`,
            `Linked Alert: ${wo.alert_id || 'None'}`,
            `Assigned Crew: ${wo.crew_name || wo.assigned_crew || 'Unassigned'}`,
            `Created At: ${wo.created_at}`,
            `Completed At: ${wo.completed_at || 'Pending'}`,
            `Closure Feedback: ${wo.closure_feedback || 'N/A'}`,
            `Resolution: ${wo.resolution || 'Pending'}`,
            `Notes: ${wo.notes || 'None'}`,
          ],
        },
        {
          heading: 'Field Checklist',
          lines:
            checklist.length > 0
              ? checklist.map(
                  (c) =>
                    `[${c.completed ? 'X' : ' '}] ${c.sort_order}. ${c.label_en}${c.completed_by ? ` (by ${c.completed_by})` : ''}${c.note ? ` - ${c.note}` : ''}`
                )
              : ['No checklist items recorded.'],
        },
        {
          heading: 'Photo Proof & Attachments',
          lines:
            attachments.length > 0
              ? attachments.map(
                  (a) =>
                    `${a.file_name} (${a.mime_type}, ${a.size_bytes} bytes) uploaded by ${a.uploaded_by} | key: ${a.storage_key}`
                )
              : ['No attachments recorded.'],
        },
        {
          heading: 'Audit Trail (Who Did What)',
          lines:
            audits.length > 0
              ? audits.map((au) => `${au.timestamp} | ${au.user_id || 'SYSTEM'} | ${au.action} | ${au.entity_type} ${au.entity_id}`)
              : ['No audit entries recorded.'],
        },
      ],
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${wo.work_order_id}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
});

// POST create work order
workOrdersRouter.post('/', validateBody(createWorkOrderSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { asset_id, alert_id, type, priority, notes, assigned_crew, due_date, idempotency_key } = req.body;

    const asset = await queryOne(
      'SELECT asset_id FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [asset_id, orgId],
      orgId
    );
    if (!asset) return res.status(404).json({ error: 'Asset not found in organisation' });

    if (alert_id) {
      const alert = await queryOne(
        'SELECT alert_id FROM alerts WHERE alert_id = ? AND organisation_id = ?',
        [alert_id, orgId],
        orgId
      );
      if (!alert) return res.status(404).json({ error: 'Alert not found in organisation' });
    }
    if (assigned_crew) {
      const crew = await queryOne(
        'SELECT crew_id FROM crews WHERE crew_id = ? AND organisation_id = ?',
        [assigned_crew, orgId],
        orgId
      );
      if (!crew) return res.status(404).json({ error: 'Crew not found in organisation' });
    }

    const result = await createWorkOrderWithChecklist({
      orgId,
      actorId,
      asset_id,
      alert_id,
      type,
      priority,
      notes,
      assigned_crew,
      due_date,
      idempotency_key,
    });
    res.status(result.duplicate ? 200 : 201).json({ data: result.created, duplicate: Boolean(result.duplicate), data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// PATCH update work order status, assignment, notes, or closure feedback
workOrdersRouter.patch('/:id', validateBody(patchWorkOrderSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { status, assigned_crew, notes, resolution, closure_feedback, client_updated_at } = req.body;
    const id = req.params.id;

    const existing = await queryOne<Record<string, any>>(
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
    if (status === 'COMPLETED') {
      await applyWorkOrderClosure({
        orgId,
        actorId,
        workOrder: existing,
        resolution,
        closureFeedback: closure_feedback,
      });
    } else if (status) {
      await execute(
        'UPDATE work_orders SET status = ? WHERE work_order_id = ? AND organisation_id = ?',
        [status, id, orgId],
        orgId
      );
    }
    if (notes !== undefined && notes !== null) {
      await execute(
        'UPDATE work_orders SET notes = ? WHERE work_order_id = ? AND organisation_id = ?',
        [notes, id, orgId],
        orgId
      );
    }
    if (client_updated_at) {
      await execute(
        'UPDATE work_orders SET client_updated_at = ? WHERE work_order_id = ? AND organisation_id = ?',
        [client_updated_at, id, orgId],
        orgId
      );
    }

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'UPDATE', 'WORK_ORDER', ?, ?)`,
      [orgId, new Date().toISOString(), actorId, id, JSON.stringify({ status, assigned_crew, closure_feedback })],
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
