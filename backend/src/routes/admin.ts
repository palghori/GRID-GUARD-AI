import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { getDatabaseDriver } from '../db/adapter';
import { execute, queryAll, queryOne, toCount } from '../db/query';
import { validateBody } from '../middleware/validate';
import { getActorId, getTenantId, requireRole } from './auth';

export const adminRouter = Router();

const onboardingSchema = z.object({
  organisation_id: z.string().trim().min(3).max(60).optional(),
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/),
  plan: z.enum(['PILOT', 'STANDARD', 'ENTERPRISE']).default('PILOT'),
  data_region: z.string().trim().default('ap-south-1'),
  site_name: z.string().trim().min(2).max(160).optional(),
  region: z.string().trim().default('West'),
  substation_name: z.string().trim().min(2).max(160).optional(),
});

const ASSET_TYPES = ['Transformer', 'Substation', 'Feeder', 'Breaker', 'Renewable'] as const;
const CRITICALITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

const DEFAULT_THRESHOLDS = [
  ['Transformer', 'load_percent', 85, 95, 110, '%'],
  ['Transformer', 'oil_temperature', 75, 85, 92, 'degC'],
  ['Transformer', 'hotspot_temperature', 95, 105, 112, 'degC'],
  ['Transformer', 'current_unbalance', 8, 12, 18, '%'],
  ['Transformer', 'voltage_unbalance', 3, 4, 5, '%'],
  ['Transformer', 'temperature', 42, 46, 52, 'degC'],
] as const;

function parseCsvObjects(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] ?? '';
    });
    return obj;
  });
}

// POST one-call customer onboarding (new org + optional site/substation + default thresholds)
adminRouter.post('/onboarding', requireRole(['ADMIN']), validateBody(onboardingSchema), async (req, res, next) => {
  try {
    const actorId = getActorId(req);
    const b = req.body;
    const orgId = b.organisation_id || `ORG-${b.slug.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)}-${uuid().slice(0, 4).toUpperCase()}`;
    const now = new Date().toISOString();

    const exists = await queryOne(
      'SELECT organisation_id FROM organisations WHERE organisation_id = ? OR slug = ?',
      [orgId, b.slug]
    );
    if (exists) {
      return res.status(409).json({ error: 'Organisation ID or slug already exists.' });
    }

    await execute(
      `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [orgId, b.name, b.slug, b.plan, b.data_region, now]
    );

    let siteId: string | null = null;
    if (b.site_name) {
      siteId = `SITE-${uuid().slice(0, 8).toUpperCase()}`;
      await execute(
        `INSERT INTO sites (site_id, organisation_id, name, region, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [siteId, orgId, b.site_name, b.region, now],
        orgId
      );
    }

    let substationId: string | null = null;
    if (b.substation_name) {
      substationId = `SS-${uuid().slice(0, 8).toUpperCase()}`;
      await execute(
        `INSERT INTO substations (substation_id, organisation_id, name, latitude, longitude, region, voltage_level, importance, connected_feeders, redundancy)
         VALUES (?, ?, ?, 23.0225, 72.5714, ?, '33/11kV', 'STANDARD', 4, 'N-1')`,
        [substationId, orgId, b.substation_name, b.region],
        orgId
      );
    }

    // Seed default thresholds (SQLite has UNIQUE(asset_type, sensor_field), Postgres has UNIQUE(organisation_id, asset_type, sensor_field))
    const conflictTarget =
      getDatabaseDriver() === 'postgres' ? '(organisation_id, asset_type, sensor_field)' : '(asset_type, sensor_field)';
    let thresholdsSeeded = 0;
    for (const [assetType, field, watchH, warnH, critH, unit] of DEFAULT_THRESHOLDS) {
      await execute(
        `INSERT INTO thresholds (organisation_id, asset_type, sensor_field, watch_high, warning_high, critical_high, unit)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT${conflictTarget} DO NOTHING`,
        [orgId, assetType, field, watchH, warnH, critH, unit],
        orgId
      );
      thresholdsSeeded += 1;
    }

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'ORG_ONBOARDED', 'ORGANISATION', ?, ?)`,
      [orgId, now, actorId, orgId, JSON.stringify({ name: b.name, slug: b.slug, plan: b.plan, data_region: b.data_region })],
      orgId
    );

    return res.status(201).json({
      organisation_id: orgId,
      name: b.name,
      slug: b.slug,
      plan: b.plan,
      data_region: b.data_region,
      site_id: siteId,
      substation_id: substationId,
      thresholds_seeded: thresholdsSeeded,
      next_steps: [
        'Invite org ADMIN/OPERATOR/FIELD_ENGINEER via POST /api/v1/auth/invitations',
        'Bulk import assets via POST /api/v1/admin/assets/import',
        'Register edge devices via POST /api/v1/devices',
        'Configure webhook endpoint via POST /api/v1/integrations/webhooks',
      ],
    });
  } catch (err) {
    return next(err);
  }
});

// POST bulk asset import (JSON array or CSV string)
adminRouter.post('/assets/import', requireRole(['ADMIN', 'OPERATOR']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { assets, csv } = req.body || {};

    let rows: Array<Record<string, any>> = [];
    if (Array.isArray(assets)) rows = assets;
    else if (typeof csv === 'string' && csv.trim()) rows = parseCsvObjects(csv);
    else return res.status(400).json({ error: 'Provide either an "assets" JSON array or a "csv" string.' });

    if (rows.length === 0) return res.status(400).json({ error: 'No asset rows found.' });

    let imported = 0;
    let duplicates = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const assetId = String(r.asset_id || '').trim();
      const assetName = String(r.asset_name || '').trim();
      const assetType = String(r.asset_type || 'Transformer').trim();
      const lat = Number(r.latitude);
      const lng = Number(r.longitude);
      const region = String(r.region || 'West').trim();
      const criticality = String(r.criticality || 'MEDIUM').trim().toUpperCase();

      if (!assetId || !assetName || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        skipped += 1;
        errors.push(`Row ${i + 1}: asset_id, asset_name, latitude, and longitude are required.`);
        continue;
      }
      if (!ASSET_TYPES.includes(assetType as any)) {
        skipped += 1;
        errors.push(`Row ${i + 1}: invalid asset_type (${assetType}).`);
        continue;
      }

      const existing = await queryOne('SELECT asset_id FROM assets WHERE asset_id = ?', [assetId]);
      if (existing) {
        duplicates += 1;
        continue;
      }

      await execute(
        `INSERT INTO assets (
           asset_id, organisation_id, asset_name, asset_type, latitude, longitude,
           region, zone, rated_power_mva, voltage_level, criticality, customers_served, health_status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'HEALTHY')`,
        [
          assetId,
          orgId,
          assetName,
          assetType,
          lat,
          lng,
          region,
          r.zone || region,
          r.rated_power_mva ? Number(r.rated_power_mva) : null,
          r.voltage_level || '11kV',
          CRITICALITIES.includes(criticality as any) ? criticality : 'MEDIUM',
          r.customers_served ? Number(r.customers_served) : 0,
        ],
        orgId
      );
      imported += 1;
    }

    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, 'ASSETS_BULK_IMPORTED', 'ASSET', ?, ?)`,
      [orgId, new Date().toISOString(), actorId, orgId, JSON.stringify({ imported, duplicates, skipped })],
      orgId
    );

    return res.status(201).json({ status: 'ok', imported, duplicates, skipped, errors: errors.slice(0, 10) });
  } catch (err) {
    return next(err);
  }
});

// GET onboarding readiness checklist for current organisation
adminRouter.get('/onboarding/status', requireRole(['ADMIN', 'OPERATOR']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const [sites, substations, assets, devices, users, webhooks] = await Promise.all([
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM sites WHERE organisation_id = ?', [orgId], orgId),
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM substations WHERE organisation_id = ?', [orgId], orgId),
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM assets WHERE organisation_id = ?', [orgId], orgId),
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM devices WHERE organisation_id = ?', [orgId], orgId),
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM users WHERE organisation_id = ?', [orgId], orgId),
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM webhooks WHERE organisation_id = ?', [orgId], orgId),
    ]);

    const counts = {
      sites: toCount(sites?.c),
      substations: toCount(substations?.c),
      assets: toCount(assets?.c),
      devices: toCount(devices?.c),
      users: toCount(users?.c),
      webhooks: toCount(webhooks?.c),
    };
    const readyForLive = counts.assets > 0 && counts.devices > 0 && counts.users > 0;
    return res.json({ organisation_id: orgId, counts, ready_for_live: readyForLive });
  } catch (err) {
    return next(err);
  }
});
