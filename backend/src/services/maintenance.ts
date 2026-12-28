import { getDb } from '../database';
import { DEFAULT_RAW_RETENTION_DAYS } from '../schemas/telemetry';

export interface MaintenanceSummary {
  offline_marked: number;
  raw_deleted: number;
  offline_cutoff: string;
  retention_cutoff: string;
  ran_at: string;
}

/**
 * Marks active devices as OFFLINE when no heartbeat/reading arrived within `staleMinutes`.
 */
export function markOfflineDevices(staleMinutes = 15): { marked: number; cutoff: string } {
  const db = getDb();
  const cutoff = new Date(Date.now() - Math.max(1, staleMinutes) * 60_000).toISOString();
  const result = db
    .prepare(
      `UPDATE devices
       SET status = 'OFFLINE'
       WHERE status = 'ACTIVE' AND last_seen_at IS NOT NULL AND last_seen_at < ?`
    )
    .run(cutoff);
  return { marked: result.changes, cutoff };
}

/**
 * Enforces raw telemetry retention policy by purging raw readings older than `retentionDays`.
 * Only deletes rows when an hourly rollup already exists in `sensor_rollups_hourly` so historical
 * trends are never lost.
 */
export function enforceRawRetention(retentionDays = DEFAULT_RAW_RETENTION_DAYS): {
  deleted: number;
  cutoff: string;
} {
  const db = getDb();
  const cutoff = new Date(Date.now() - Math.max(1, retentionDays) * 86_400_000).toISOString();
  const result = db
    .prepare(
      `DELETE FROM sensor_readings
       WHERE timestamp < ?
         AND EXISTS (
           SELECT 1 FROM sensor_rollups_hourly r
           WHERE r.organisation_id = sensor_readings.organisation_id
             AND r.asset_id = sensor_readings.asset_id
             AND r.bucket_hour = strftime('%Y-%m-%dT%H:00:00.000Z', sensor_readings.timestamp)
         )`
    )
    .run(cutoff);
  return { deleted: result.changes, cutoff };
}

export function runMaintenancePass(options?: {
  staleMinutes?: number;
  retentionDays?: number;
}): MaintenanceSummary {
  const staleMinutes = options?.staleMinutes ?? Number(process.env.DEVICE_OFFLINE_MINUTES || 15);
  const retentionDays = options?.retentionDays ?? Number(process.env.RAW_RETENTION_DAYS || DEFAULT_RAW_RETENTION_DAYS);

  const offline = markOfflineDevices(staleMinutes);
  const retention = enforceRawRetention(retentionDays);
  const summary: MaintenanceSummary = {
    offline_marked: offline.marked,
    raw_deleted: retention.deleted,
    offline_cutoff: offline.cutoff,
    retention_cutoff: retention.cutoff,
    ran_at: new Date().toISOString(),
  };
  return summary;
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
      try {
        const res = markOfflineDevices(staleMinutes);
        if (res.marked > 0) {
          console.log(`[MAINTENANCE] Marked ${res.marked} stale device(s) OFFLINE`);
        }
      } catch (err) {
        console.error('[MAINTENANCE] Offline sweep failed:', err);
      }
    }, 5 * 60_000);
    offlineTimer.unref();
  }

  if (!retentionTimer) {
    retentionTimer = setInterval(() => {
      try {
        const res = enforceRawRetention(retentionDays);
        if (res.deleted > 0) {
          console.log(`[MAINTENANCE] Purged ${res.deleted} raw reading(s) older than ${retentionDays}d`);
        }
      } catch (err) {
        console.error('[MAINTENANCE] Retention sweep failed:', err);
      }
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
  initializeDatabase();
  const summary = runMaintenancePass();
  console.log('[MAINTENANCE] Pass complete:', summary);
  closeDb();
}
