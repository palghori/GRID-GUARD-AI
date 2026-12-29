import { Router } from 'express';
import { queryAll, queryOne, toCount } from '../db/query';
import { getTenantId } from './auth';

export const dashboardRouter = Router();

// GET dashboard KPIs and summary data
dashboardRouter.get('/kpis', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000).toISOString();

    const [
      totalAssetsRow,
      healthyRow,
      watchRow,
      warningRow,
      criticalRow,
      unknownRow,
      outageExposureRow,
      openWorkOrdersRow,
      crewsAvailableRow,
      totalCrewsRow,
      unreadAlertsRow,
      typeDistribution,
      regionDistribution,
      criticalityDistribution,
      recentIncidentsRow,
    ] = await Promise.all([
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM assets WHERE organisation_id = ?', [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM assets WHERE organisation_id = ? AND health_status = 'HEALTHY'", [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM assets WHERE organisation_id = ? AND health_status = 'WATCH'", [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM assets WHERE organisation_id = ? AND health_status = 'WARNING'", [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM assets WHERE organisation_id = ? AND health_status = 'CRITICAL'", [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM assets WHERE organisation_id = ? AND health_status = 'UNKNOWN'", [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COALESCE(SUM(customers_served), 0) as c FROM assets WHERE organisation_id = ? AND health_status IN ('WARNING', 'CRITICAL')", [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM work_orders WHERE organisation_id = ? AND status NOT IN ('COMPLETED', 'CANCELLED')", [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM crews WHERE organisation_id = ? AND availability = 'AVAILABLE'", [orgId], orgId),
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM crews WHERE organisation_id = ?', [orgId], orgId),
      queryOne<{ c: number | string }>("SELECT COUNT(*) as c FROM alerts WHERE organisation_id = ? AND status = 'UNREAD'", [orgId], orgId),
      queryAll('SELECT asset_type, COUNT(*) as count FROM assets WHERE organisation_id = ? GROUP BY asset_type', [orgId], orgId),
      queryAll('SELECT region, COUNT(*) as count, SUM(customers_served) as total_customers FROM assets WHERE organisation_id = ? GROUP BY region', [orgId], orgId),
      queryAll('SELECT criticality, COUNT(*) as count FROM assets WHERE organisation_id = ? GROUP BY criticality', [orgId], orgId),
      queryOne<{ c: number | string }>('SELECT COUNT(*) as c FROM incidents WHERE organisation_id = ? AND timestamp >= ?', [orgId, thirtyDaysAgo], orgId),
    ]);

    const healthy = toCount(healthyRow?.c);
    const watch = toCount(watchRow?.c);
    const warning = toCount(warningRow?.c);
    const critical = toCount(criticalRow?.c);
    const unknown = toCount(unknownRow?.c);

    res.json({
      kpis: {
        total_assets: toCount(totalAssetsRow?.c),
        healthy,
        at_risk: warning + critical,
        critical,
        outage_exposure: toCount(outageExposureRow?.c),
        open_work_orders: toCount(openWorkOrdersRow?.c),
        crews_available: toCount(crewsAvailableRow?.c),
        total_crews: toCount(totalCrewsRow?.c),
        unread_alerts: toCount(unreadAlertsRow?.c),
        recent_incidents: toCount(recentIncidentsRow?.c),
      },
      distributions: {
        health: { healthy, watch, warning, critical, unknown },
        asset_type: typeDistribution,
        region: regionDistribution,
        criticality: criticalityDistribution,
      },
      data_mode: 'DEMO',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// GET fleet risk ranking
dashboardRouter.get('/fleet-risk', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const assets = await queryAll(
      `SELECT a.*, 
              hs.overall_score as health_score,
              hs.contributors,
              p.failure_probability,
              p.risk_band,
              p.top_features,
              p.anomaly_score as pred_anomaly_score,
              p.anomaly_status
       FROM assets a
       LEFT JOIN (
         SELECT asset_id, overall_score, contributors, 
                ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY timestamp DESC) as rn
         FROM health_scores
         WHERE organisation_id = ?
       ) hs ON a.asset_id = hs.asset_id AND hs.rn = 1
       LEFT JOIN (
         SELECT asset_id, failure_probability, risk_band, top_features, anomaly_score, anomaly_status,
                ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY timestamp DESC) as rn
         FROM predictions
         WHERE organisation_id = ?
       ) p ON a.asset_id = p.asset_id AND p.rn = 1
       WHERE a.organisation_id = ?
       ORDER BY 
         CASE a.health_status 
           WHEN 'CRITICAL' THEN 1 
           WHEN 'WARNING' THEN 2 
           WHEN 'WATCH' THEN 3 
           ELSE 4 
         END,
         a.customers_served DESC`,
      [orgId, orgId, orgId],
      orgId
    );

    res.json({ data: assets, count: assets.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});
