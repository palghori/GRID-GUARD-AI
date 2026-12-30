import { Router } from 'express';
import { queryAll, queryOne } from '../db/query';
import { buildPdfReport } from '../services/incidentReport';
import { getTenantId } from './auth';

export const incidentsRouter = Router();

// GET all incidents with filters
incidentsRouter.get('/', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const { asset_id, severity, type, limit: lim } = req.query;

    let query =
      'SELECT i.*, a.asset_name, a.asset_type, a.region FROM incidents i JOIN assets a ON i.asset_id = a.asset_id AND a.organisation_id = i.organisation_id WHERE i.organisation_id = ?';
    const params: unknown[] = [orgId];

    if (asset_id) { query += ' AND i.asset_id = ?'; params.push(asset_id); }
    if (severity) { query += ' AND i.severity = ?'; params.push(severity); }
    if (type) { query += ' AND i.incident_type = ?'; params.push(type); }

    query += ' ORDER BY i.timestamp DESC';
    if (lim) { query += ' LIMIT ?'; params.push(Number(lim)); }

    const incidents = await queryAll(query, params, orgId);
    res.json({ data: incidents, count: incidents.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});

// GET downloadable PDF report for an incident
incidentsRouter.get('/:id/report.pdf', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const incident = await queryOne<Record<string, any>>(
      `SELECT i.*, a.asset_name, a.asset_type, a.region
       FROM incidents i
       JOIN assets a ON i.asset_id = a.asset_id AND a.organisation_id = i.organisation_id
       WHERE i.incident_id = ? AND i.organisation_id = ?`,
      [req.params.id, orgId],
      orgId
    );
    if (!incident) return res.status(404).json({ error: 'Incident not found' });

    const [relatedAlerts, relatedOrders, audits] = await Promise.all([
      queryAll<Record<string, any>>(
        'SELECT * FROM alerts WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC LIMIT 10',
        [incident.asset_id, orgId],
        orgId
      ),
      queryAll<Record<string, any>>(
        'SELECT * FROM work_orders WHERE asset_id = ? AND organisation_id = ? ORDER BY created_at DESC LIMIT 10',
        [incident.asset_id, orgId],
        orgId
      ),
      queryAll<Record<string, any>>(
        'SELECT * FROM audit_log WHERE organisation_id = ? AND entity_id = ? ORDER BY timestamp ASC LIMIT 20',
        [orgId, incident.incident_id],
        orgId
      ),
    ]);

    const pdf = buildPdfReport({
      title: `Incident Report: ${incident.incident_id}`,
      subtitle: `${incident.asset_name} (${incident.asset_id})  |  Region: ${incident.region}  |  Severity: ${incident.severity}`,
      sections: [
        {
          heading: 'Incident Summary',
          lines: [
            `Type: ${incident.incident_type}`,
            `Timestamp: ${incident.timestamp}`,
            `Duration: ${incident.duration_hours ?? 'N/A'} hrs | Downtime: ${incident.downtime_hours ?? 'N/A'} hrs`,
            `Customers Affected: ${incident.customers_affected ?? 0}`,
            `Root Cause: ${incident.root_cause || 'Under investigation'}`,
            `Weather Condition: ${incident.weather_condition || 'Unknown'}`,
            `Load Condition: ${incident.load_condition || 'Unknown'}`,
            `Resolution: ${incident.resolution || 'Pending'}`,
          ],
        },
        {
          heading: 'Recent Alerts on Asset',
          lines:
            relatedAlerts.length > 0
              ? relatedAlerts.map((a) => `${a.timestamp} | ${a.severity} | ${a.status} | ${a.title}`)
              : ['No alerts recorded for this asset.'],
        },
        {
          heading: 'Work Orders on Asset',
          lines:
            relatedOrders.length > 0
              ? relatedOrders.map((w) => `${w.work_order_id} | ${w.priority} | ${w.status} | ${w.type}`)
              : ['No work orders recorded for this asset.'],
        },
        {
          heading: 'Audit Trail',
          lines:
            audits.length > 0
              ? audits.map((au) => `${au.timestamp} | ${au.user_id || 'SYSTEM'} | ${au.action}`)
              : ['No audit entries linked directly to this incident.'],
        },
      ],
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${incident.incident_id}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
});

// GET incident timeline for a specific asset
incidentsRouter.get('/timeline/:assetId', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const incidents = await queryAll(
      'SELECT * FROM incidents WHERE asset_id = ? AND organisation_id = ? ORDER BY timestamp DESC',
      [req.params.assetId, orgId],
      orgId
    );
    res.json({ data: incidents, count: incidents.length, data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});
