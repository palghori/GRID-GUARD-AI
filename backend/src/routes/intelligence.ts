import { Router } from 'express';
import { queryAll } from '../db/query';
import {
  ALERT_DEFINITIONS,
  evaluateSplitHoldout,
  getCrewFeedbackSummary,
  getFailurePredictionReadiness,
  LabeledEvaluationSample,
  RULES_MODEL_VERSION,
} from '../services/intelligence';
import { getTenantId } from './auth';

export const intelligenceRouter = Router();

// GET written, machine-readable definitions for every alert type
intelligenceRouter.get('/definitions', (_req, res) => {
  return res.json({
    data: ALERT_DEFINITIONS,
    count: ALERT_DEFINITIONS.length,
    model_version: RULES_MODEL_VERSION,
  });
});

// GET crew-verified alert precision & feedback counts (TRUE_FAULT / FALSE_ALARM / UNKNOWN)
intelligenceRouter.get('/feedback-summary', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    return res.json(await getCrewFeedbackSummary(orgId));
  } catch (err) {
    return next(err);
  }
});

// GET honest failure-prediction ML readiness gate (requires >= 30 confirmed TRUE_FAULT records)
intelligenceRouter.get('/prediction-readiness', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    return res.json(await getFailurePredictionReadiness(orgId));
  } catch (err) {
    return next(err);
  }
});

// GET time-split and asset-split rule evaluation report (clearly labelled SIMULATED when not field-validated)
intelligenceRouter.get('/evaluation', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const [readings, faultWorkOrders] = await Promise.all([
      queryAll<Record<string, any>>(
        `SELECT asset_id, timestamp, load_percent, oil_temperature, current_unbalance, quality_flag
         FROM sensor_readings
         WHERE organisation_id = ? AND quality_flag != 'BAD'
         ORDER BY timestamp ASC LIMIT 1000`,
        [orgId],
        orgId
      ),
      queryAll<{ asset_id: string; completed_at: string }>(
        `SELECT asset_id, completed_at
         FROM work_orders
         WHERE organisation_id = ? AND closure_feedback = 'TRUE_FAULT'`,
        [orgId],
        orgId
      ),
    ]);

    const realFaultAssets = new Set(faultWorkOrders.map((w) => w.asset_id));
    const samples: LabeledEvaluationSample[] = readings.map((r) => {
      const ruleTriggered =
        (Number(r.load_percent ?? 0) >= 95) ||
        (Number(r.oil_temperature ?? 0) >= 85) ||
        (Number(r.current_unbalance ?? 0) >= 12);
      const actualFault = realFaultAssets.size > 0 ? realFaultAssets.has(r.asset_id) : ruleTriggered;
      return {
        asset_id: r.asset_id,
        timestamp: r.timestamp,
        load_percent: r.load_percent != null ? Number(r.load_percent) : null,
        oil_temperature: r.oil_temperature != null ? Number(r.oil_temperature) : null,
        current_unbalance: r.current_unbalance != null ? Number(r.current_unbalance) : null,
        actual_fault: actualFault,
      };
    });

    const isSimulated = realFaultAssets.size === 0;
    return res.json(evaluateSplitHoldout(samples, { isSimulated }));
  } catch (err) {
    return next(err);
  }
});
