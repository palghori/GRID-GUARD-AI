import { v4 as uuid } from 'uuid';
import { execute, queryAll, queryOne, toCount } from '../db/query';
import { TelemetryEnvelope } from '../schemas/telemetry';
import { notifyAlertEvent } from './notifications';
import { dispatchOrgWebhooks } from './webhooks';

export type AlertSeverity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  INFO: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const DEFAULT_DEDUP_WINDOW_MIN = 60;

// Fallback transparent engineering thresholds when an org hasn't customized `thresholds` yet
const DEFAULT_FALLBACK_THRESHOLDS: Record<
  string,
  { watch_high?: number; warning_high?: number; critical_high?: number; unit: string; alert_type: string; label: string }
> = {
  oil_temperature: {
    watch_high: 75,
    warning_high: 85,
    critical_high: 92,
    unit: 'degC',
    alert_type: 'OIL_TEMP_HIGH',
    label: 'Oil Temperature',
  },
  hotspot_temperature: {
    watch_high: 95,
    warning_high: 105,
    critical_high: 112,
    unit: 'degC',
    alert_type: 'HOTSPOT_TEMP_HIGH',
    label: 'Hotspot Temperature',
  },
  load_percent: {
    watch_high: 85,
    warning_high: 95,
    critical_high: 110,
    unit: '%',
    alert_type: 'OVERLOAD',
    label: 'Transformer Load',
  },
  current_unbalance: {
    watch_high: 8,
    warning_high: 12,
    critical_high: 18,
    unit: '%',
    alert_type: 'PHASE_UNBALANCE',
    label: 'Current Unbalance',
  },
  voltage_unbalance: {
    watch_high: 3,
    warning_high: 4,
    critical_high: 5,
    unit: '%',
    alert_type: 'VOLTAGE_UNBALANCE',
    label: 'Voltage Unbalance',
  },
  temperature: {
    watch_high: 42,
    warning_high: 46,
    critical_high: 52,
    unit: 'degC',
    alert_type: 'THERMAL_HIGH',
    label: 'Ambient / Enclosure Temperature',
  },
};

export interface AlertEvaluationOutcome {
  created: string[];
  suppressed: string[];
  escalated: string[];
}

interface ThresholdRow {
  sensor_field: string;
  watch_high: number | null;
  warning_high: number | null;
  critical_high: number | null;
  unit: string | null;
}

function classifyHigh(
  value: number,
  rule: { watch_high?: number | null; warning_high?: number | null; critical_high?: number | null }
): AlertSeverity | null {
  if (rule.critical_high != null && value >= rule.critical_high) return 'CRITICAL';
  if (rule.warning_high != null && value >= rule.warning_high) return 'HIGH';
  if (rule.watch_high != null && value >= rule.watch_high) return 'LOW';
  return null;
}

function toAlertType(field: string): string {
  return DEFAULT_FALLBACK_THRESHOLDS[field]?.alert_type || `${field.toUpperCase()}_THRESHOLD`;
}

/**
 * Evaluates a validated, non-BAD telemetry envelope against tenant threshold rules.
 * - Suppresses duplicate open alerts inside `dedupWindowMinutes` by bumping `occurrence_count`.
 * - Escalates immediately when severity rises (e.g. HIGH -> CRITICAL).
 * - Logs every creation / escalation to `audit_log` and dispatches notifications.
 */
export async function evaluateTelemetryForAlerts(params: {
  organisationId: string;
  envelope: TelemetryEnvelope;
  effectiveQuality: string;
  dedupWindowMinutes?: number;
}): Promise<AlertEvaluationOutcome> {
  const outcome: AlertEvaluationOutcome = { created: [], suppressed: [], escalated: [] };
  if (params.effectiveQuality === 'BAD') {
    return outcome;
  }

  const orgId = params.organisationId;
  const dedupMin = params.dedupWindowMinutes ?? Number(process.env.ALERT_DEDUP_MINUTES || DEFAULT_DEDUP_WINDOW_MIN);
  const nowIso = new Date().toISOString();
  const dedupCutoffMs = new Date(params.envelope.timestamp).getTime() - dedupMin * 60_000;

  const asset = await queryOne<{ asset_id: string; asset_type: string; asset_name: string }>(
    'SELECT asset_id, asset_type, asset_name FROM assets WHERE asset_id = ? AND organisation_id = ?',
    [params.envelope.asset_id, orgId],
    orgId
  );
  if (!asset) return outcome;

  const customRows = await queryAll<ThresholdRow>(
    'SELECT sensor_field, watch_high, warning_high, critical_high, unit FROM thresholds WHERE organisation_id = ? AND asset_type = ?',
    [orgId, asset.asset_type],
    orgId
  );
  const customByField = new Map(customRows.map((r) => [r.sensor_field, r]));

  for (const [field, entry] of Object.entries(params.envelope.measurements)) {
    const custom = customByField.get(field);
    const fallback = DEFAULT_FALLBACK_THRESHOLDS[field];
    const rule = custom || fallback;
    if (!rule) continue;

    const severity = classifyHigh(entry.value, rule);
    if (!severity) continue;

    const alertType = toAlertType(field);
    const unit = rule.unit || entry.unit || '';
    const label = fallback?.label || field;
    const title = `${label} ${severity === 'CRITICAL' ? 'Critical' : severity === 'HIGH' ? 'Warning' : 'Watch'} on ${asset.asset_name}`;
    const message = `${field}=${entry.value}${unit ? ` ${unit}` : ''} exceeded ${severity} rule (device ${params.envelope.device_id}, seq ${params.envelope.sequence_number}).`;

    // Duplicate suppression: check latest open alert for same (org, asset, alert_type)
    const openAlert = await queryOne<Record<string, any>>(
      `SELECT * FROM alerts
       WHERE organisation_id = ? AND asset_id = ? AND alert_type = ? AND status IN ('UNREAD', 'ACKNOWLEDGED')
       ORDER BY timestamp DESC LIMIT 1`,
      [orgId, asset.asset_id, alertType],
      orgId
    );

    const openTsMs = openAlert
      ? new Date(openAlert.last_seen_at || openAlert.timestamp).getTime()
      : 0;

    if (openAlert && openTsMs >= dedupCutoffMs) {
      const currentRank = SEVERITY_RANK[(openAlert.severity as AlertSeverity) || 'LOW'] ?? 0;
      const newRank = SEVERITY_RANK[severity];
      const nextCount = toCount(openAlert.occurrence_count) + 1;

      if (newRank > currentRank) {
        const nextLevel = toCount(openAlert.escalation_level) + 1;
        await execute(
          `UPDATE alerts
           SET severity = ?, title = ?, message = ?, occurrence_count = ?, last_seen_at = ?,
               escalation_level = ?, escalated_at = ?, source_reading_ts = ?
           WHERE alert_id = ? AND organisation_id = ?`,
          [severity, title, message, nextCount, nowIso, nextLevel, nowIso, params.envelope.timestamp, openAlert.alert_id, orgId],
          orgId
        );
        await execute(
          `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
           VALUES (?, ?, 'SYSTEM', 'ALERT_ESCALATED', 'ALERT', ?, ?)`,
          [
            orgId,
            nowIso,
            openAlert.alert_id,
            JSON.stringify({ from: openAlert.severity, to: severity, escalation_level: nextLevel, occurrence_count: nextCount }),
          ],
          orgId
        );
        await notifyAlertEvent({
          organisationId: orgId,
          eventType: 'ALERT_ESCALATED',
          entityId: openAlert.alert_id,
          subject: `[ESCALATED ${severity}] ${title}`,
          body: message,
        });
        await dispatchOrgWebhooks(orgId, 'alert.escalated', {
          alert_id: openAlert.alert_id,
          asset_id: asset.asset_id,
          severity,
          escalation_level: nextLevel,
          title,
        }).catch(() => 0);
        outcome.escalated.push(openAlert.alert_id);
      } else {
        await execute(
          `UPDATE alerts
           SET occurrence_count = ?, last_seen_at = ?, message = ?, source_reading_ts = ?
           WHERE alert_id = ? AND organisation_id = ?`,
          [nextCount, nowIso, message, params.envelope.timestamp, openAlert.alert_id, orgId],
          orgId
        );
        outcome.suppressed.push(openAlert.alert_id);
      }
      continue;
    }

    const alertId = `ALT-${uuid().slice(0, 8).toUpperCase()}`;
    await execute(
      `INSERT INTO alerts (
         alert_id, organisation_id, asset_id, timestamp, alert_type, severity,
         title, message, status, occurrence_count, last_seen_at, escalation_level, source_reading_ts
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'UNREAD', 1, ?, 0, ?)`,
      [alertId, orgId, asset.asset_id, nowIso, alertType, severity, title, message, nowIso, params.envelope.timestamp],
      orgId
    );
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, 'SYSTEM', 'ALERT_CREATED', 'ALERT', ?, ?)`,
      [
        orgId,
        nowIso,
        alertId,
        JSON.stringify({ asset_id: asset.asset_id, alert_type: alertType, severity, field, value: entry.value }),
      ],
      orgId
    );

    if (severity === 'HIGH' || severity === 'CRITICAL') {
      await notifyAlertEvent({
        organisationId: orgId,
        eventType: 'ALERT_CREATED',
        entityId: alertId,
        subject: `[${severity}] ${title}`,
        body: message,
      });
      await dispatchOrgWebhooks(orgId, 'alert.created', {
        alert_id: alertId,
        asset_id: asset.asset_id,
        alert_type: alertType,
        severity,
        title,
      }).catch(() => 0);
    }
    outcome.created.push(alertId);
  }

  return outcome;
}

/**
 * SLA escalation sweep: escalates UNREAD HIGH/CRITICAL alerts that have not been
 * acknowledged within their SLA window (default: 15 min CRITICAL, 30 min HIGH).
 */
export async function escalateOverdueAlerts(options?: {
  organisationId?: string;
  criticalMinutes?: number;
  highMinutes?: number;
}): Promise<{ escalated: number; alert_ids: string[] }> {
  const critMin = options?.criticalMinutes ?? Number(process.env.ALERT_ESC_CRITICAL_MIN || 15);
  const highMin = options?.highMinutes ?? Number(process.env.ALERT_ESC_HIGH_MIN || 30);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const whereOrg = options?.organisationId ? 'AND organisation_id = ?' : '';
  const params = options?.organisationId ? [options.organisationId] : [];
  const candidates = await queryAll<Record<string, any>>(
    `SELECT * FROM alerts WHERE status = 'UNREAD' AND severity IN ('HIGH', 'CRITICAL') ${whereOrg}`,
    params,
    options?.organisationId
  );

  const escalatedIds: string[] = [];
  for (const al of candidates) {
    const refTs = new Date(al.escalated_at || al.timestamp).getTime();
    const waitMin = (nowMs - refTs) / 60_000;
    const threshold = al.severity === 'CRITICAL' ? critMin : highMin;
    if (waitMin < threshold) continue;

    const nextLevel = toCount(al.escalation_level) + 1;
    const nextSeverity: AlertSeverity = al.severity === 'HIGH' ? 'CRITICAL' : 'CRITICAL';
    await execute(
      `UPDATE alerts SET severity = ?, escalation_level = ?, escalated_at = ?
       WHERE alert_id = ? AND organisation_id = ?`,
      [nextSeverity, nextLevel, nowIso, al.alert_id, al.organisation_id],
      al.organisation_id
    );
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, 'SYSTEM', 'ALERT_SLA_ESCALATED', 'ALERT', ?, ?)`,
      [
        al.organisation_id,
        nowIso,
        al.alert_id,
        JSON.stringify({ wait_minutes: Math.round(waitMin), escalation_level: nextLevel }),
      ],
      al.organisation_id
    );
    await notifyAlertEvent({
      organisationId: al.organisation_id,
      eventType: 'ALERT_SLA_ESCALATED',
      entityId: al.alert_id,
      subject: `[SLA ESCALATION L${nextLevel}] ${al.title}`,
      body: `Alert ${al.alert_id} remained unacknowledged for ${Math.round(waitMin)} min. ${al.message || ''}`,
    });
    await dispatchOrgWebhooks(al.organisation_id, 'alert.escalated', {
      alert_id: al.alert_id,
      asset_id: al.asset_id,
      severity: nextSeverity,
      escalation_level: nextLevel,
      wait_minutes: Math.round(waitMin),
    }).catch(() => 0);
    escalatedIds.push(al.alert_id);
  }

  return { escalated: escalatedIds.length, alert_ids: escalatedIds };
}
