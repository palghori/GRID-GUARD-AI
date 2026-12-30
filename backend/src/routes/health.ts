import { Router } from 'express';
import { getDatabaseDriver } from '../db/adapter';
import { execute, queryAll, queryOne, toCount } from '../db/query';
import {
  computeAssetBaselineAnomalies,
  computeAssetTrends,
  computeDataFreshness,
  getCrewFeedbackSummary,
  RULES_MODEL_VERSION,
} from '../services/intelligence';
import { getTenantId } from './auth';

export const healthRouter = Router();

/**
 * Transparent Condition Engine — deterministic threshold rules, trend slopes,
 * and per-transformer baseline z-score anomaly detection (NOT an unvalidated ML model).
 */
async function computeHealthScore(assetId: string, orgId?: string): Promise<any> {
  const asset = await queryOne<Record<string, any>>(
    orgId
      ? 'SELECT * FROM assets WHERE asset_id = ? AND organisation_id = ?'
      : 'SELECT * FROM assets WHERE asset_id = ?',
    orgId ? [assetId, orgId] : [assetId],
    orgId
  );
  if (!asset) return null;
  const resolvedOrgId = orgId || asset.organisation_id;
  const ninetyDaysAgo = new Date(Date.now() - 90 * 86400_000).toISOString();

  const [recentDesc, thresholds, incidentRow] = await Promise.all([
    queryAll<Record<string, any>>(
      'SELECT * FROM sensor_readings WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC LIMIT 48',
      [assetId, resolvedOrgId],
      resolvedOrgId
    ),
    queryAll<Record<string, any>>(
      'SELECT * FROM thresholds WHERE asset_type = ? AND organisation_id = ?',
      [asset.asset_type, resolvedOrgId],
      resolvedOrgId
    ),
    queryOne<{ count: number | string }>(
      'SELECT COUNT(*) as count FROM incidents WHERE asset_id = ? AND organisation_id = ? AND timestamp >= ?',
      [assetId, resolvedOrgId, ninetyDaysAgo],
      resolvedOrgId
    ),
  ]);

  const latest = recentDesc[0] || null;
  const readingsAsc = [...recentDesc].reverse();
  const freshness = computeDataFreshness(latest?.timestamp);

  const contributors: string[] = [];
  let sensorScore = 100;
  let maintenanceScore = 100;
  let historicalScore = 100;
  let ageScore = 100;

  if (latest && (latest.quality_flag || 'GOOD') !== 'BAD') {
    for (const threshold of thresholds) {
      const value = latest[threshold.sensor_field];
      if (value == null) continue;

      if (threshold.critical_high != null && value >= threshold.critical_high) {
        sensorScore -= 25;
        contributors.push(`${threshold.sensor_field}: CRITICAL (${value}${threshold.unit || ''})`);
      } else if (threshold.warning_high != null && value >= threshold.warning_high) {
        sensorScore -= 15;
        contributors.push(`${threshold.sensor_field}: WARNING (${value}${threshold.unit || ''})`);
      } else if (threshold.watch_high != null && value >= threshold.watch_high) {
        sensorScore -= 5;
        contributors.push(`${threshold.sensor_field}: WATCH (${value}${threshold.unit || ''})`);
      }

      if (threshold.critical_low != null && value <= threshold.critical_low) {
        sensorScore -= 25;
        contributors.push(`${threshold.sensor_field}: CRITICAL LOW (${value}${threshold.unit || ''})`);
      } else if (threshold.warning_low != null && value <= threshold.warning_low) {
        sensorScore -= 15;
        contributors.push(`${threshold.sensor_field}: WARNING LOW (${value}${threshold.unit || ''})`);
      }
    }
    sensorScore = Math.max(0, sensorScore);
  } else if (!latest) {
    contributors.push('Telemetry: NO_DATA (using maintenance/age priors only)');
  }

  // Per-transformer historical baseline anomaly detection & trend rules
  const anomalyReport = computeAssetBaselineAnomalies(readingsAsc);
  const trendReport = computeAssetTrends(readingsAsc);
  const anomalyScore = anomalyReport.anomaly_score;

  for (const r of anomalyReport.reasons) {
    if (anomalyReport.anomalies.length > 0) contributors.push(r);
  }
  for (const r of trendReport.reasons) {
    contributors.push(r);
  }

  if (asset.maintenance_status === 'OVERDUE') {
    maintenanceScore = 50;
    contributors.push('Maintenance: OVERDUE');
  } else if (asset.maintenance_status === 'DUE_SOON') {
    maintenanceScore = 75;
    contributors.push('Maintenance: DUE SOON');
  }

  const incidents = toCount(incidentRow?.count);
  if (incidents >= 3) {
    historicalScore = 50;
    contributors.push(`Historical: ${incidents} incidents in 90 days`);
  } else if (incidents >= 1) {
    historicalScore = 75;
    contributors.push(`Historical: ${incidents} incident(s) in 90 days`);
  }

  if (asset.installation_date) {
    const ageYears = (Date.now() - new Date(asset.installation_date).getTime()) / (365.25 * 86400_000);
    if (ageYears > 35) {
      ageScore = 50;
      contributors.push(`Age: ${ageYears.toFixed(0)} years (aging)`);
    } else if (ageYears > 25) {
      ageScore = 70;
      contributors.push(`Age: ${ageYears.toFixed(0)} years`);
    } else if (ageYears > 15) {
      ageScore = 85;
    }
  }

  const overall = Math.round(
    sensorScore * 0.35 +
      anomalyScore * 0.15 +
      maintenanceScore * 0.15 +
      historicalScore * 0.15 +
      ageScore * 0.2
  );

  let healthStatus = 'HEALTHY';
  if (overall < 40) healthStatus = 'CRITICAL';
  else if (overall < 60) healthStatus = 'WARNING';
  else if (overall < 75) healthStatus = 'WATCH';

  return {
    asset_id: assetId,
    timestamp: new Date().toISOString(),
    overall_score: overall,
    sensor_score: sensorScore,
    anomaly_score: anomalyScore,
    maintenance_score: maintenanceScore,
    historical_score: historicalScore,
    age_score: ageScore,
    contributors: JSON.stringify(contributors),
    reasons: contributors,
    anomaly_details: {
      status: anomalyReport.status,
      sample_count: anomalyReport.sample_count,
      anomalies: anomalyReport.anomalies,
    },
    trends: trendReport.trends,
    data_freshness: freshness,
    model_version: RULES_MODEL_VERSION,
    is_simulated: true,
    health_status: healthStatus,
  };
}

async function persistHealthScore(orgId: string, score: any): Promise<void> {
  const conflictTarget =
    getDatabaseDriver() === 'postgres' ? '(organisation_id, asset_id, timestamp)' : '(asset_id, timestamp)';
  await execute(
    `INSERT INTO health_scores (organisation_id, asset_id, timestamp, overall_score, sensor_score, anomaly_score, maintenance_score, historical_score, age_score, contributors)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT${conflictTarget} DO UPDATE SET
       overall_score = excluded.overall_score,
       sensor_score = excluded.sensor_score,
       anomaly_score = excluded.anomaly_score,
       maintenance_score = excluded.maintenance_score,
       historical_score = excluded.historical_score,
       age_score = excluded.age_score,
       contributors = excluded.contributors`,
    [orgId, score.asset_id, score.timestamp, score.overall_score, score.sensor_score, score.anomaly_score, score.maintenance_score, score.historical_score, score.age_score, score.contributors],
    orgId
  );
  await execute(
    'UPDATE assets SET health_status = ? WHERE asset_id = ? AND organisation_id = ?',
    [score.health_status, score.asset_id, orgId],
    orgId
  );
}

// GET crew feedback summary (placed before /:assetId)
healthRouter.get('/feedback-summary', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    return res.json(await getCrewFeedbackSummary(orgId));
  } catch (err) {
    return next(err);
  }
});

// GET health score for a specific asset (compute on demand)
healthRouter.get('/:assetId', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const result = await computeHealthScore(req.params.assetId, orgId);
    if (!result) return res.status(404).json({ error: 'Asset not found' });

    await persistHealthScore(orgId, result);
    res.json({ data: result, model_version: RULES_MODEL_VERSION, data_mode: 'SIMULATED' });
  } catch (err) {
    next(err);
  }
});

// POST compute health scores for all assets
healthRouter.post('/compute-all', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const assets = await queryAll<{ asset_id: string }>(
      'SELECT asset_id FROM assets WHERE organisation_id = ?',
      [orgId],
      orgId
    );
    const results: any[] = [];

    for (const asset of assets) {
      const score = await computeHealthScore(asset.asset_id, orgId);
      if (score) {
        await persistHealthScore(orgId, score);
        results.push(score);
      }
    }

    res.json({ data: results, count: results.length, model_version: RULES_MODEL_VERSION, data_mode: 'SIMULATED' });
  } catch (err) {
    next(err);
  }
});

export { computeHealthScore };
