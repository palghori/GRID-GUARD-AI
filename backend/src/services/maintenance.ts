import { getDatabaseDriver } from '../db/adapter';
import { execute } from '../db/query';
import { DEFAULT_RAW_RETENTION_DAYS } from '../schemas/telemetry';
import { escalateOverdueAlerts } from './alertEngine';

export interface MaintenanceSummary {
  offline_marked: number;
  alerts_escalated: number;
  raw_deleted: number;
  offline_cutoff: string;
  retention_cutoff: string;
  driver: 'sqlite' | 'postgres';
  ran_at: string;
}

/**
 * Marks active devices as OFFLINE when no heartbeat/reading arrived within `staleMinutes`.
 * Runs cleanly against both SQLite and PostgreSQL/Supabase.
 */
export async function markOfflineDevices(staleMinutes = 15): Promise<{ marked: number; cutoff: string }> {
  const cutoff = new Date(Date.now() - Math.max(1, staleMinutes) * 60_000).toISOString();
  const result = await execute(
    `UPDATE devices
     SET status = 'OFFLINE'
     WHERE status = 'ACTIVE' AND last_seen_at IS NOT NULL AND last_seen_at < ?`,
    [cutoff]
  );
  return { marked: result.changes, cutoff };
}

/**
 * Enforces raw telemetry retention policy by purging raw readings older than `retentionDays`.
 * Only deletes rows when an hourly rollup already exists in `sensor_rollups_hourly` so historical
 * trends are never lost.
 */
export async function enforceRawRetention(retentionDays = DEFAULT_RAW_RETENTION_DAYS): Promise<{
  deleted: number;
  cutoff: string;
}> {
  const cutoff = new Date(Date.now() - Math.max(1, retentionDays) * 86_400_000).toISOString();
  const bucketExpr =
    getDatabaseDriver() === 'postgres'
      ? "date_trunc('hour', sensor_readings.timestamp)"
      : "strftime('%Y-%m-%dT%H:00:00.000Z', sensor_readings.timestamp)";

  const result = await execute(
    `DELETE FROM sensor_readings
     WHERE timestamp < ?
       AND EXISTS (
         SELECT 1 FROM sensor_rollups_hourly r
         WHERE r.organisation_id = sensor_readings.organisation_id
           AND r.asset_id = sensor_readings.asset_id
           AND r.bucket_hour = ${bucketExpr}
       )`,
    [cutoff]
  );
  return { deleted: result.changes, cutoff };
}

export async function runMaintenancePass(options?: {
  staleMinutes?: number;
  retentionDays?: number;
}): Promise<MaintenanceSummary> {
  const staleMinutes = options?.staleMinutes ?? Number(process.env.DEVICE_OFFLINE_MINUTES || 15);
  const retentionDays = options?.retentionDays ?? Number(process.env.RAW_RETENTION_DAYS || DEFAULT_RAW_RETENTION_DAYS);

  const offline = await markOfflineDevices(staleMinutes);
  const esc = await escalateOverdueAlerts();
  const retention = await enforceRawRetention(retentionDays);
  return {
    offline_marked: offline.marked,
    alerts_escalated: esc.escalated,
    raw_deleted: retention.deleted,
    offline_cutoff: offline.cutoff,
    retention_cutoff: retention.cutoff,
    driver: getDatabaseDriver(),
    ran_at: new Date().toISOString(),
  };
}

let offlineTimer: NodeJS.Timeout | null = null;
let retentionTimer: NodeJS.Timeout | null = null;

export function startMaintenanceSchedulers(): void {
  if (process.env.MAINTENANCE_ENABLED === 'false') {
    return;
  }
  const staleMinutes = Number(process.env.DEVICE_OFFLINE_MINUTES || 15);
  const retentionDays = Number(process.env.RAW_RETENTION_DAYS || DEFAULT_RAW_RETENTION_DAYS);

  if (!offlineTimer) {
    offlineTimer = setInterval(() => {
      void markOfflineDevices(staleMinutes)
        .then((res) => {
          if (res.marked > 0) {
            console.log(`[MAINTENANCE] Marked ${res.marked} stale device(s) OFFLINE`);
          }
        })
        .catch((err) => console.error('[MAINTENANCE] Offline sweep failed:', err));
      void escalateOverdueAlerts()
        .then((res) => {
          if (res.escalated > 0) {
            console.log(`[MAINTENANCE] Escalated ${res.escalated} overdue alert(s)`);
          }
        })
        .catch((err) => console.error('[MAINTENANCE] Alert escalation sweep failed:', err));
    }, 5 * 60_000);
    offlineTimer.unref();
  }

  if (!retentionTimer) {
    retentionTimer = setInterval(() => {
      void enforceRawRetention(retentionDays)
        .then((res) => {
          if (res.deleted > 0) {
            console.log(`[MAINTENANCE] Purged ${res.deleted} raw reading(s) older than ${retentionDays}d`);
          }
        })
        .catch((err) => console.error('[MAINTENANCE] Retention sweep failed:', err));
    }, 24 * 3600_000);
    retentionTimer.unref();
  }
}

export function stopMaintenanceSchedulers(): void {
  if (offlineTimer) {
    clearInterval(offlineTimer);
    offlineTimer = null;
  }
  if (retentionTimer) {
    clearInterval(retentionTimer);
    retentionTimer = null;
  }
}

if (require.main === module) {
  const { initializeDatabase, closeDb } = require('../database');
  const { closePostgresPool } = require('../db/postgres');
  if (getDatabaseDriver() === 'sqlite') {
    initializeDatabase();
  }
  void runMaintenancePass()
    .then((summary) => {
      console.log('[MAINTENANCE] Pass complete:', summary);
    })
    .finally(async () => {
      closeDb();
      await closePostgresPool();
    });
}
