import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { getDatabaseDriver } from '../db/adapter';
import { execute, queryAll, queryOne } from '../db/query';
import { validateBody } from '../middleware/validate';
import { getActorId, getTenantId, requireAuth, requireRole } from './auth';
import {
  ADVISOR_MODEL_VERSION,
  ATC_MODEL_VERSION,
  computeDataFreshness,
} from '../services/intelligence';

const surgicalApplySchema = z.object({
  action_title: z.string().trim().max(300).optional(),
  hours_gained: z.number().min(0).max(720).optional(),
});

const pilotRequestSchema = z.object({
  org_name: z.string().trim().min(2).max(200),
  segment: z.string().trim().max(120).optional(),
  email: z.string().trim().email(),
  dt_scale: z.string().trim().max(80).optional(),
});

export const indiaIntelligenceRouter = Router();

const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://localhost:8000';

async function fetchFromMlService(path: string): Promise<any | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${ML_SERVICE_URL}${path}`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function getLatestAssetRows(orgId: string) {
  return queryAll<Record<string, any>>(
    `SELECT
      a.asset_id,
      a.asset_name,
      a.asset_type,
      a.region,
      a.zone,
      a.substation_id,
      a.rated_power_mva,
      a.voltage_level,
      a.criticality,
      a.customers_served,
      a.health_status,
      sr.timestamp,
      sr.temperature,
      sr.winding_temperature,
      sr.hotspot_temperature,
      sr.oil_temperature,
      sr.load_percent,
      sr.current_a,
      sr.voltage_kv,
      sr.power_factor,
      sr.harmonic_distortion,
      sr.current_unbalance,
      sr.voltage_unbalance
    FROM assets a
    LEFT JOIN (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY timestamp DESC) as rn
      FROM sensor_readings
      WHERE organisation_id = ?
    ) sr ON sr.asset_id = a.asset_id AND sr.rn = 1
    WHERE a.organisation_id = ? AND a.asset_type IN ('Transformer', 'Feeder', 'Substation')
    ORDER BY a.criticality DESC, a.asset_id ASC`,
    [orgId, orgId],
    orgId
  );
}

async function computeAtcFallback(orgId: string) {
  const rows = await getLatestAssetRows(orgId);
  const hourExpr =
    getDatabaseDriver() === 'postgres'
      ? 'EXTRACT(HOUR FROM timestamp)'
      : "CAST(strftime('%H', timestamp) AS INTEGER)";

  const nightRows = await queryAll<Record<string, any>>(
    `SELECT
      asset_id,
      AVG(CASE WHEN ${hourExpr} IN (23, 0, 1, 2, 3, 4) THEN load_percent END) AS night_load,
      AVG(CASE WHEN ${hourExpr} BETWEEN 9 AND 19 THEN load_percent END) AS day_load
    FROM sensor_readings
    WHERE organisation_id = ?
    GROUP BY asset_id`,
    [orgId],
    orgId
  );

  const nightMap = new Map(nightRows.map((r) => [r.asset_id, r]));

  let suspectedTheftCount = 0;
  let technicalOverloadCount = 0;
  let totalLeakageLakhs = 0;

  const items = rows.map((a) => {
    const loadPct = Number(a.load_percent ?? 55);
    const pf = Number(a.power_factor ?? 0.94);
    const unbalance = Number(a.current_unbalance ?? 4);
    const thd = Number(a.harmonic_distortion ?? 2.5);
    const hotspot = Number(a.hotspot_temperature ?? 72);
    const ambient = Number(a.temperature ?? 34);
    const ratedMva = Number(a.rated_power_mva ?? 1.0);
    const nm = nightMap.get(a.asset_id);
    const nightLoad = Number(nm?.night_load ?? loadPct * 0.65);
    const dayLoad = Number(nm?.day_load ?? loadPct);

    const technicalLossPct = Number(
      (3.2 + Math.pow(loadPct / 100, 2) * 4.8 + Math.max(0, (ambient - 30) * 0.08)).toFixed(2)
    );
    const nightRatio = nightLoad / Math.max(dayLoad, 1);
    const commercialScore =
      Math.max(0, (nightRatio - 0.62) * 45) +
      Math.max(0, (0.92 - pf) * 80) +
      Math.max(0, (unbalance - 7) * 1.4) +
      Math.max(0, (thd - 4) * 1.8);

    const unexplainedDeltaPct = Number(Math.min(24, Math.max(0.4, commercialScore * 0.45)).toFixed(2));
    const atcLossPct = Number((technicalLossPct + unexplainedDeltaPct).toFixed(2));

    let classification = 'NORMAL_LOSS';
    let statusLabel = 'NORMAL';
    let evidence = `Losses within technical baseline (${technicalLossPct.toFixed(1)}%)`;
    const reasons: string[] = [evidence];

    if (unexplainedDeltaPct >= 6.5 && hotspot < 96) {
      classification = 'SUSPECTED_HOOKING_THEFT';
      statusLabel = 'NEEDS_INSPECTION';
      suspectedTheftCount += 1;
      evidence = `Needs inspection: off-peak load ratio ${nightRatio.toFixed(2)}x with PF ${pf.toFixed(2)} & ${unbalance.toFixed(
        1
      )}% phase unbalance while winding hotspot stays ${hotspot.toFixed(1)}°C (not proof of theft)`;
      reasons.length = 0;
      reasons.push(
        `Off-peak/day load ratio ${nightRatio.toFixed(2)}x (> 0.62 baseline)`,
        `Power factor ${pf.toFixed(2)}, current unbalance ${unbalance.toFixed(1)}%`,
        `Hotspot ${hotspot.toFixed(1)}°C below thermal overload range (< 96°C)`,
        'Statistical flag only — requires physical meter and feeder inspection.'
      );
    } else if (hotspot >= 92 || loadPct >= 88) {
      classification = 'TECHNICAL_OVERLOAD';
      statusLabel = 'THERMAL_OVERLOAD';
      technicalOverloadCount += 1;
      evidence = `Thermal stress (${hotspot.toFixed(1)}°C hotspot at ${loadPct.toFixed(1)}% load, ${ambient.toFixed(
        1
      )}°C ambient) indicates genuine copper/oil heating`;
      reasons.length = 0;
      reasons.push(
        `Hotspot ${hotspot.toFixed(1)}°C / Load ${loadPct.toFixed(1)}%`,
        `Ambient ${ambient.toFixed(1)}°C`
      );
    }

    const estMonthlyLeakageLakhs = Number(
      ((ratedMva * 1000 * (loadPct / 100) * (unexplainedDeltaPct / 100) * 720 * 6.5) / 100000).toFixed(2)
    );
    if (classification === 'SUSPECTED_HOOKING_THEFT') {
      totalLeakageLakhs += estMonthlyLeakageLakhs;
    }

    return {
      asset_id: a.asset_id,
      asset_name: a.asset_name,
      asset_type: a.asset_type,
      region: a.region,
      zone: a.zone || a.region,
      classification,
      status_label: statusLabel,
      disclaimer:
        'Statistical indicator only — flagged strictly as "needs inspection" and NEVER as proof of electricity theft.',
      technical_loss_pct: technicalLossPct,
      unexplained_delta_pct: unexplainedDeltaPct,
      atc_loss_pct: atcLossPct,
      est_monthly_leakage_lakhs: estMonthlyLeakageLakhs,
      power_factor: Number(pf.toFixed(2)),
      current_unbalance_pct: Number(unbalance.toFixed(1)),
      hotspot_temp_c: Number(hotspot.toFixed(1)),
      evidence,
      reasons,
      data_freshness: computeDataFreshness(a.timestamp),
      model_version: ATC_MODEL_VERSION,
      is_simulated: true,
    };
  });

  const order: Record<string, number> = {
    SUSPECTED_HOOKING_THEFT: 0,
    TECHNICAL_OVERLOAD: 1,
    NORMAL_LOSS: 2,
  };
  items.sort((a, b) => (order[a.classification] ?? 3) - (order[b.classification] ?? 3) || b.atc_loss_pct - a.atc_loss_pct);

  return {
    summary: {
      total_analyzed: items.length,
      suspected_theft_count: suspectedTheftCount,
      needs_inspection_count: suspectedTheftCount,
      technical_overload_count: technicalOverloadCount,
      est_monthly_leakage_lakhs: Number(totalLeakageLakhs.toFixed(2)),
    },
    model_version: ATC_MODEL_VERSION,
    is_simulated: true,
    disclaimer:
      'All AT&C theft flags are statistical "needs inspection" indicators only — never proof of theft.',
    items,
    timestamp: new Date().toISOString(),
  };
}

async function computeSurgicalAdvisorFallback(orgId: string) {
  const rows = await getLatestAssetRows(orgId);

  let stressedCount = 0;
  let totalCustomersProtected = 0;
  let totalHoursGained = 0;
  let unbalanceSum = 0;

  const recommendations = rows.map((a) => {
    const loadPct = Number(a.load_percent ?? 60);
    const unbalance = Number(a.current_unbalance ?? 5);
    const ambient = Number(a.temperature ?? 36);
    const hotspot = Number(a.hotspot_temperature ?? 75);
    const oilTemp = Number(a.oil_temperature ?? 68);
    const customers = Number(a.customers_served ?? 450);

    unbalanceSum += unbalance;

    const phaseR = Number(Math.min(138, loadPct + unbalance * 1.45).toFixed(1));
    const phaseY = Number(Math.max(25, loadPct - unbalance * 0.55).toFixed(1));
    const phaseB = Number(Math.max(20, loadPct - unbalance * 0.9).toFixed(1));

    const heatStress = ambient >= 39 || hotspot >= 86 || oilTemp >= 78;
    const phaseStress = unbalance >= 8 || phaseR >= 95;

    let urgency = 'STABLE';
    let hoursGained = 0;
    let actionTitle = 'Balanced thermal & phase profile — no intervention needed';
    let actionSteps = ['Continue standard 15-minute telemetry polling.'];

    if (heatStress && phaseStress) {
      urgency = 'CRITICAL';
      stressedCount += 1;
      const shiftPct = Number(Math.min(24, (phaseR - phaseB) * 0.42).toFixed(1));
      hoursGained = Math.round(18 + unbalance * 1.6 + Math.max(0, ambient - 36) * 1.4);
      actionTitle = `Shift ${shiftPct}% load from Phase R → Phase B & throttle EV/AC feeder`;
      actionSteps = [
        `Transfer ${shiftPct}% single-phase residential/commercial tap from Phase R (${phaseR}%) to Phase B (${phaseB}%).`,
        `Apply 15% smart-meter demand cap on non-essential EV/HVAC loads for next 3 peak hours (${ambient.toFixed(0)}°C ambient).`,
        `Avoid full-feeder blackout—keeps ${customers.toLocaleString('en-IN')} consumers online.`,
      ];
    } else if (heatStress || phaseStress) {
      urgency = 'HIGH';
      stressedCount += 1;
      const shiftPct = Number(Math.min(16, Math.max(5, (phaseR - phaseB) * 0.35)).toFixed(1));
      hoursGained = Math.round(12 + unbalance * 1.1);
      actionTitle = `Rebalance Phase R (${phaseR}%) & inspect cooling breather`;
      actionSteps = [
        `Rebalance ${shiftPct}% single-phase load onto Phase B (${phaseB}%).`,
        `Verify transformer radiator fans & silica gel breather (oil at ${oilTemp.toFixed(1)}°C).`,
      ];
    }

    if (urgency === 'CRITICAL' || urgency === 'HIGH') {
      totalCustomersProtected += customers;
      totalHoursGained += hoursGained;
    }

    return {
      asset_id: a.asset_id,
      asset_name: a.asset_name,
      asset_type: a.asset_type,
      region: a.region,
      urgency,
      ambient_temp_c: Number(ambient.toFixed(1)),
      hotspot_temp_c: Number(hotspot.toFixed(1)),
      oil_temp_c: Number(oilTemp.toFixed(1)),
      current_unbalance_pct: Number(unbalance.toFixed(1)),
      phases: { r: phaseR, y: phaseY, b: phaseB },
      customers_protected: customers,
      hours_to_failure_gained: hoursGained,
      action_title: actionTitle,
      action_steps: actionSteps,
      reasons: actionSteps,
      data_freshness: computeDataFreshness(a.timestamp),
      model_version: ADVISOR_MODEL_VERSION,
      is_simulated: true,
    };
  });

  const order: Record<string, number> = { CRITICAL: 0, HIGH: 1, STABLE: 2 };
  recommendations.sort((a, b) => (order[a.urgency] ?? 3) - (order[b.urgency] ?? 3) || b.phases.r - a.phases.r);

  return {
    summary: {
      total_assets: recommendations.length,
      stressed_assets: stressedCount,
      avg_phase_unbalance_pct: Number((unbalanceSum / Math.max(recommendations.length, 1)).toFixed(1)),
      customers_protected_from_blackout: totalCustomersProtected,
      total_hours_margin_gained: totalHoursGained,
    },
    model_version: ADVISOR_MODEL_VERSION,
    is_simulated: true,
    recommendations,
    timestamp: new Date().toISOString(),
  };
}

indiaIntelligenceRouter.get('/atc-theft', requireAuth, async (req, res, next) => {
  try {
    const mlData = await fetchFromMlService('/india/atc-theft');
    if (mlData) {
      return res.json({ ...mlData, source: 'ml-service' });
    }
    return res.json({ ...(await computeAtcFallback(getTenantId(req))), source: 'backend-fallback' });
  } catch (err) {
    next(err);
  }
});

indiaIntelligenceRouter.get('/surgical-advisor', requireAuth, async (req, res, next) => {
  try {
    const mlData = await fetchFromMlService('/india/surgical-advisor');
    if (mlData) {
      return res.json({ ...mlData, source: 'ml-service' });
    }
    return res.json({ ...(await computeSurgicalAdvisorFallback(getTenantId(req))), source: 'backend-fallback' });
  } catch (err) {
    next(err);
  }
});

indiaIntelligenceRouter.post('/surgical-advisor/:assetId/apply', requireRole(['ADMIN', 'OPERATOR']), validateBody(surgicalApplySchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { assetId } = req.params;
    const { action_title, hours_gained } = req.body;

    const asset = await queryOne<{ asset_id: string; asset_name: string }>(
      'SELECT asset_id, asset_name FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [assetId, orgId],
      orgId
    );
    if (!asset) {
      return res.status(404).json({ error: 'Asset not found' });
    }

    const workOrderId = `WO-${uuid().slice(0, 8).toUpperCase()}`;
    const notes = `[India Surgical Load Advisor] ${action_title || 'Phase balancing & thermal mitigation'} (+${
      hours_gained ?? 18
    }h margin gained)`;

    await execute(
      `INSERT INTO work_orders (work_order_id, organisation_id, asset_id, type, priority, created_at, recommended_by, status, notes)
       VALUES (?, ?, ?, 'PREVENTIVE', 'HIGH', ?, ?, 'NEW', ?)`,
      [workOrderId, orgId, assetId, new Date().toISOString(), actorId, notes],
      orgId
    );

    return res.status(201).json({
      work_order_id: workOrderId,
      asset_id: assetId,
      asset_name: asset.asset_name,
      status: 'DISPATCHED',
      notes,
    });
  } catch (err) {
    next(err);
  }
});

async function ensurePilotRequestsTableSqlite() {
  if (getDatabaseDriver() === 'sqlite') {
    await execute(`
      CREATE TABLE IF NOT EXISTS pilot_requests (
        id TEXT PRIMARY KEY,
        org_name TEXT NOT NULL,
        segment TEXT NOT NULL,
        email TEXT NOT NULL,
        dt_scale TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
  }
}

indiaIntelligenceRouter.post('/pilot-requests', validateBody(pilotRequestSchema), async (req, res, next) => {
  try {
    await ensurePilotRequestsTableSqlite();
    const { org_name, segment, email, dt_scale } = req.body;
    const id = `PILOT-${uuid().slice(0, 8).toUpperCase()}`;
    const createdAt = new Date().toISOString();

    await execute(
      `INSERT INTO pilot_requests (id, org_name, segment, email, dt_scale, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, String(org_name).trim(), String(segment || 'State DISCOM / Utility'), String(email).trim(), String(dt_scale || '100 - 500 DTs'), createdAt]
    );

    return res.status(201).json({ id, org_name, email, status: 'RECORDED', created_at: createdAt });
  } catch (err) {
    next(err);
  }
});

indiaIntelligenceRouter.get('/pilot-requests', requireRole(['ADMIN']), async (_req, res, next) => {
  try {
    await ensurePilotRequestsTableSqlite();
    const rows = await queryAll('SELECT * FROM pilot_requests ORDER BY created_at DESC LIMIT 50');
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    next(err);
  }
});
